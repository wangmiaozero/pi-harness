import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type {
  AiPreferences,
  InstructionDocument,
  McpInput,
  McpImport,
  McpSource,
  McpInventory,
  SettingsScope
} from '@shared/agent-settings/schema'
import { aiPreferencesSchema, mcpSourceSchema } from '@shared/agent-settings/schema'
import type { PiConfigService } from '../pi/config-service'
import type { FileAccessService } from '../files/file-access-service'
import { atomicWriteText, type JsonStore } from '../services/storage'
import { ConfigConflictError, ConfigError, PathDeniedError } from '../services/errors'
import { namespace, parseMcpObject } from '@shared/agent-settings/mcp-json'
import {
  object,
  referenceFields,
  safeArgs,
  safeText,
  safeUrl,
  extraFields,
  editedServer,
  validateServer
} from './mcp-config'
import { withFileLease } from '../services/file-lease'

export type McpOrigins = Record<string, { fingerprint: string; source: McpSource }>

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
/** Pi owns the file formats. This service only edits their supported fields. */
export class AgentPreferencesService {
  private queues = new Map<string, Promise<unknown>>()
  constructor(
    private config: PiConfigService,
    private access: FileAccessService,
    private origins?: JsonStore<McpOrigins>
  ) {}

  async ai(): Promise<AiPreferences> {
    const s = await this.config.readSettingsParsed()
    const compaction = object(s.compaction),
      retry = object(s.retry)
    return aiPreferencesSchema.parse({
      defaultThinkingLevel: s.defaultThinkingLevel ?? 'medium',
      compactionEnabled: compaction.enabled ?? true,
      reserveTokens: compaction.reserveTokens ?? 16384,
      keepRecentTokens: compaction.keepRecentTokens ?? 20000,
      retryEnabled: retry.enabled ?? true,
      maxRetries: retry.maxRetries ?? 3
    })
  }
  async saveAi(input: AiPreferences): Promise<AiPreferences> {
    await this.config.patchSettings(
      (s) => ({
        ...s,
        defaultThinkingLevel: input.defaultThinkingLevel,
        compaction: {
          ...object(s.compaction),
          enabled: input.compactionEnabled,
          reserveTokens: input.reserveTokens,
          keepRecentTokens: input.keepRecentTokens
        },
        retry: { ...object(s.retry), enabled: input.retryEnabled, maxRetries: input.maxRetries }
      }),
      { reason: 'AI preferences' }
    )
    return this.ai()
  }

  private async file(
    scope: SettingsScope,
    kind: 'instructions' | 'mcp',
    write = false
  ): Promise<string> {
    const global = path.dirname(this.config.settingsPath())
    if (!scope.root) {
      await fs.mkdir(global, { recursive: true })
      const root = await fs.realpath(global)
      return this.safeTarget(root, kind === 'mcp' ? 'mcp.json' : 'AGENTS.md')
    }
    const root = write
      ? await this.access.assertWritableForProjectSettings(scope.root, { mustExist: true })
      : await this.access.assertAllowed(scope.root, { mustExist: true })
    if (!(await fs.stat(root)).isDirectory()) throw new PathDeniedError('Choose a project folder.')
    if (kind === 'instructions') return this.safeTarget(root, 'AGENTS.md')
    const dir = path.join(root, '.pi')
    await this.rejectSymlink(dir)
    if (write) await fs.mkdir(dir, { recursive: true })
    return this.safeTarget(dir, 'mcp.json')
  }
  private async rejectSymlink(file: string): Promise<void> {
    const st = await fs.lstat(file).catch((e) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (st?.isSymbolicLink())
      throw new PathDeniedError('Linked configuration files cannot be edited here.')
  }
  private async safeTarget(root: string, name: string): Promise<string> {
    const file = path.join(root, name)
    await this.rejectSymlink(file)
    return file
  }
  private async read(file: string): Promise<string> {
    const st = await fs.lstat(file).catch((e) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (!st) return ''
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1024 * 1024)
      throw new ConfigError('Configuration file cannot be read.')
    return fs.readFile(file, 'utf8')
  }
  private async mutate<T>(
    file: string,
    revision: string,
    update: (text: string) => string,
    result: () => Promise<T>
  ): Promise<T> {
    const previous = this.queues.get(file) ?? Promise.resolve()
    const work = previous
      .catch(() => undefined)
      .then(async () => {
        const commit = async () => {
          const original = await this.read(file)
          if (digest(original) !== revision)
            throw new ConfigConflictError('This file changed. Reload before saving.')
          const next = update(original)
          // Keep a private recovery copy next to the native resource.
          if (original) {
            await atomicWriteText(`${file}.harness-backup`, original)
            await fs.chmod(`${file}.harness-backup`, 0o600)
          }
          if (digest(await this.read(file)) !== revision)
            throw new ConfigConflictError('This file changed. Reload before saving.')
          await atomicWriteText(file, next)
          await fs.chmod(file, 0o600)
          return result()
        }
        return path.basename(file) === 'mcp.json' ? withFileLease(file, commit) : commit()
      })
    this.queues.set(file, work)
    try {
      return await work
    } finally {
      if (this.queues.get(file) === work) this.queues.delete(file)
    }
  }
  async instructions(scope: SettingsScope): Promise<InstructionDocument> {
    const file = await this.file(scope, 'instructions')
    const content = await this.read(file)
    return { path: file, content, revision: digest(content) }
  }
  async saveInstructions(
    input: SettingsScope & { content: string; revision: string }
  ): Promise<InstructionDocument> {
    const file = await this.file(input, 'instructions', true)
    return this.mutate(
      file,
      input.revision,
      () => input.content,
      () => this.instructions(input)
    )
  }
  private parseMcp(text: string): Record<string, unknown> {
    try {
      const value = text ? parseMcpObject(text.replace(/^\uFEFF/, '')) : {}
      const servers = value.mcpServers
      if (
        servers !== undefined &&
        (!servers || typeof servers !== 'object' || Array.isArray(servers))
      )
        throw new Error()
      return value
    } catch {
      throw new ConfigError('mcp.json is invalid. Correct it before editing servers.')
    }
  }
  async mcp(scope: SettingsScope): Promise<McpInventory> {
    const file = await this.file(scope, 'mcp')
    const text = await this.read(file)
    const json = this.parseMcp(text)
    const origins = await this.origins?.read()
    return {
      path: file,
      revision: digest(text),
      entries: Object.entries(object(json.mcpServers)).map(([id, raw]) => {
        const s = object(raw),
          args = safeArgs(s.args),
          env = referenceFields(s.env),
          headers = referenceFields(s.headers, true)
        const url = safeUrl(s.url)
        const origin = origins?.[digest(file + '\0' + id)]
        const source =
          origin?.fingerprint === digest(JSON.stringify(raw))
            ? mcpSourceSchema.safeParse(origin.source).data
            : undefined
        const extras = extraFields(s)
        return {
          ...extras,
          source: source ?? 'unknown',
          override: Boolean(scope.root && !s.command && !s.url && !s.type),
          capability: {
            id: `mcp-${scope.root ? digest(scope.root).slice(0, 12) : 'global'}-${id}`,
            type: 'mcp',
            name: id,
            source: 'local',
            integration: 'native-pi',
            installed: true,
            enabled: s.enabled !== false,
            health: 'unknown',
            ownership: {
              managedBy: 'pi-harness',
              scope: scope.root ? 'project' : 'global',
              readOnly: false
            },
            installPath: file,
            installedVersion: null,
            lastModified: null,
            updateAvailable: false,
            status: s.enabled === false ? 'disabled' : 'installed'
          },
          id,
          type: s.url ? 'http' : 'stdio',
          command: safeText(s.command),
          args,
          url,
          description: safeText(s.description),
          enabled: s.enabled !== false,
          exposure: ['direct', 'deferred', 'hidden'].includes(String(s.exposure))
            ? (s.exposure as 'direct' | 'deferred' | 'hidden')
            : 'codemode',
          env,
          headers,
          protectedFields:
            JSON.stringify(args) !== JSON.stringify(s.args ?? []) ||
            Object.keys(env).length !== Object.keys(object(s.env)).length ||
            Object.keys(headers).length !== Object.keys(object(s.headers)).length ||
            Boolean(
              (s.type !== undefined &&
                !(s.url ? ['http', 'streamable-http'] : ['stdio']).includes(String(s.type))) ||
              (s.cwd && !extras.cwd) ||
              (s.oauth && !extras.oauth) ||
              (s.auth && !extras.auth) ||
              (s.command && safeText(s.command) !== s.command) ||
              (s.url && safeUrl(s.url) !== s.url && safeUrl(s.url) !== s.url + '/')
            )
        }
      })
    }
  }
  private async writeMcp(
    input: SettingsScope & { revision: string },
    update: (servers: Record<string, unknown>) => Map<string, McpSource | undefined>
  ) {
    const file = await this.file(input, 'mcp', true)
    const changes = new Map<string, { previous: string; fingerprint: string; source?: McpSource }>()
    return this.mutate(
      file,
      input.revision,
      (text) => {
        const json = this.parseMcp(text)
        const original = object(json.mcpServers)
        const servers = { ...original }
        const sources = update(servers)
        for (const [id, source] of sources) {
          changes.set(digest(file + '\0' + id), {
            previous: digest(JSON.stringify(original[id] ?? null)),
            fingerprint: digest(JSON.stringify(servers[id] ?? null)),
            source
          })
        }
        const next = JSON.stringify({ ...json, mcpServers: servers }, null, 2) + '\n'
        if (Buffer.byteLength(next) > 1024 * 1024)
          throw new ConfigError('MCP configuration exceeds 1 MiB.')
        return next
      },
      async () => {
        // Pi is authoritative. A missing or stale attribution never changes its configuration.
        let sourceWarning = false
        try {
          await this.origins?.mutate({
            apply: (current) => {
              const next = { ...current }
              for (const [key, { previous, fingerprint, source }] of changes) {
                const origin =
                  source ??
                  (current[key]?.fingerprint === previous ? current[key]?.source : undefined)
                if (origin && origin !== 'unknown') next[key] = { fingerprint, source: origin }
                else delete next[key]
              }
              return next
            }
          })
        } catch {
          sourceWarning = true
        }
        const result = await this.mcp(input)
        if (sourceWarning) result.sourceWarning = true
        return result
      }
    )
  }
  async changeMcp(
    input: SettingsScope & { id: string; revision: string },
    change: (s: Record<string, unknown> | undefined) => Record<string, unknown> | undefined
  ): Promise<McpInventory> {
    return this.writeMcp(input, (servers) => {
      const next = change(Object.hasOwn(servers, input.id) ? object(servers[input.id]) : undefined)
      if (next) servers[input.id] = next
      else delete servers[input.id]
      return new Map([[input.id, next ? undefined : 'unknown']])
    })
  }

  private async checkNamespaces(input: SettingsScope, ids: string[]) {
    const global = input.root ? (await this.mcp({})).entries : []
    for (const id of ids) {
      if (global.some((other) => other.id !== id && namespace(other.id) === namespace(id)))
        throw new ConfigError('Server name conflicts with a global MCP namespace.')
    }
  }
  async saveMcp(input: McpInput, origin: McpSource = 'custom'): Promise<McpInventory> {
    const { root, revision, scanKey, edit, ...server } = input
    if (root && server.auth) throw new ConfigError('Provider authentication requires global scope.')
    await this.checkNamespaces(input, [server.id])
    return this.writeMcp({ root, revision }, (servers) => {
      const exists = Object.hasOwn(servers, server.id)
      if (
        exists !== Boolean(edit) ||
        Object.keys(servers).some((k) => k !== server.id && namespace(k) === namespace(server.id))
      )
        throw new ConfigError('Server name conflict. Reload or choose a different name.')
      servers[server.id] = exists
        ? editedServer(server, object(servers[server.id]))
        : validateServer(server)
      return new Map([[server.id, exists ? undefined : scanKey ? 'external' : origin]])
    })
  }

  async importMcp(input: McpImport): Promise<McpInventory> {
    await this.checkNamespaces(
      input,
      input.entries.map((e) => e.server.id)
    )
    return this.writeMcp(input, (servers) => {
      const sources = new Map<string, McpSource>()
      const names = new Map(Object.keys(servers).map((id) => [namespace(id), id]))
      for (const { server, replace } of input.entries) {
        const { id } = server
        const existing = names.get(namespace(id))
        if (sources.has(id) || (replace ? existing !== id : existing !== undefined))
          throw new ConfigError('Server name conflict. Review the import.')
        if (server.enabled || (server.auth && input.root))
          throw new ConfigError('Invalid import settings.')
        servers[id] = validateServer(server)
        names.set(namespace(id), id)
        sources.set(id, 'external')
      }
      return sources
    })
  }
}
