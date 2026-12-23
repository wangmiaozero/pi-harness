import { channel } from 'node:diagnostics_channel'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  McpClient,
  McpHttpError,
  McpTimeoutError,
  StdioTransport,
  StreamableHttpTransport,
  type McpTransport
} from '@earendil-works/pi-mcp'
import {
  mcpDefinition,
  type McpDefinition,
  type McpProbe,
  type McpProbeFailure,
  type McpProbeResult
} from '@shared/agent-settings/schema'
import { editableMcp } from '@shared/agent-settings/mcp-json'
import { ConfigConflictError, ConfigError } from '../services/errors'
import { getRuntimeProvider } from '../runtime/active'
import { inspectMcpCompatibility } from '../runtime/mcp-compatibility'
import { assertNodeExecution } from '../runtime/node-execution-guard'
import { validateServer } from './mcp-config'
import type { AgentPreferencesService } from './preferences-service'

export function probeFailure(error: unknown): McpProbeFailure {
  if (error instanceof McpHttpError) {
    if (error.status === 401 || error.status === 403) return 'auth'
    if (error.status === 407) return 'proxy'
    if (error.status === 408 || error.status === 504) return 'timeout'
    return error.status >= 500 ? 'server' : 'protocol'
  }
  const e = error as NodeJS.ErrnoException | undefined
  const cause = e?.cause as NodeJS.ErrnoException | undefined
  const code = [e?.code, cause?.code, e?.message, cause?.message].join(' ')
  if (/ENOENT/.test(code)) return 'command'
  if (/proxy|tunnel/i.test(code)) return 'proxy'
  if (/cert|tls|ssl|self.signed|issuer/i.test(code)) return 'tls'
  if (error instanceof McpTimeoutError || /timeout|timed out|ETIMEDOUT/i.test(code))
    return 'timeout'
  if (/EACCES|EPERM|NODE_VERSION|environment/i.test(code)) return 'environment'
  if (/ECONN|ENOTFOUND|EHOST|ENET|EAI_|fetch failed|socket/i.test(code)) return 'network'
  if (/protocol|initialize|json|invalid|discover|expected/i.test(code)) return 'protocol'
  return 'server'
}

function resolveReferences(map: Record<string, string> | undefined, credentials: string[]) {
  return Object.fromEntries(
    Object.entries(map ?? {}).map(([key, value]) => [
      key,
      value.replace(/\$\{(\w+)\}/g, (_, name: string) => {
        const secret = process.env[name]
        if (!secret || /[\r\n\0]/.test(secret)) throw new Error('environment')
        credentials.push(secret)
        return secret
      })
    ])
  )
}
const expandHome = (value: string) =>
  value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value

// pi-mcp spawns stdio servers through cross-spawn, which wraps any Windows command it cannot
// resolve in cmd.exe; the launch then fails as a bare connection-closed error, so probeFailure
// never sees the ENOENT. Report a missing command only where neither the spawn nor cmd.exe can
// find it; every doubt is left to the original launch path.
async function resolvableOnWindows(command: string, env: Record<string, string>, cwd: string) {
  if (process.platform !== 'win32') return true
  const keys = Object.keys(env)
  // The keys cross-spawn reads: the last PATH spelling (path-key), the first PATHEXT spelling.
  const extKey = keys.find((k) => k.toUpperCase() === 'PATHEXT')
  const pathKey = keys.reverse().find((k) => k.toUpperCase() === 'PATH')
  const exts = ((extKey && env[extKey]) ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  // Windows file names cannot contain double quotes; cross-spawn removes them before resolving.
  const name = command.replace(/"/g, '')
  const dirs = /[\\/]/.test(name)
    ? [cwd]
    : ((pathKey && env[pathKey]) ?? '')
        .split(';')
        .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean)
  for (const dir of dirs) {
    const base = path.resolve(dir, name)
    for (const candidate of [base, ...exts.map((ext) => base + ext)])
      try {
        if ((await fs.stat(candidate)).isFile()) return true
      } catch (e) {
        // Only a missing entry counts as absent. A stat refused with another code (an app
        // execution alias, an unreachable directory) may still start through cmd.exe.
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return true
      }
  }
  return false
}

async function localTransport(server: McpDefinition, dir: string, credentials: string[]) {
  const runtime = getRuntimeProvider()
  const base = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, v]) =>
        v !== undefined &&
        /^(PATH|PATHEXT|HOME|USERPROFILE|SystemRoot|ComSpec|TEMP|TMP|TMPDIR|LANG|APPDATA|LOCALAPPDATA)$/i.test(
          key
        )
    )
  ) as Record<string, string>
  if (runtime) {
    const node = await runtime.resolve('node')
    const [requirement] = inspectMcpCompatibility(
      { mcpServers: { [server.id]: { ...server, enabled: true } } },
      node
    )
    if (requirement.status !== 'external') {
      assertNodeExecution(node)
      if (requirement.status === 'unavailable') throw new Error('environment')
    }
    const env = await runtime.environment('mcp', base)
    if (env.PATH) base.PATH = env.PATH
  }
  const transportEnv = { ...base, ...resolveReferences(server.env, credentials) }
  if (!(await resolvableOnWindows(server.command!, transportEnv, dir)))
    throw Object.assign(new Error(`Command not found: ${server.command}`), { code: 'ENOENT' })
  return new StdioTransport({
    command: server.command!,
    args: server.args,
    cwd: dir,
    inheritEnv: false,
    env: transportEnv,
    maxMessageBytes: 1024 * 1024,
    maxStderrBytes: 1024
  })
}

// Node fetch converts HTTP 407 to a generic network error. Observe only its
// status for this origin/path while the single test request is outstanding.
async function probeFetch(url: string | URL, init: RequestInit | undefined, signal: AbortSignal) {
  const target = new URL(url)
  const responses = channel('undici:request:headers')
  let proxy = false
  const status = (message: unknown) => {
    const { request, response } = message as {
      request: { origin: string; path: string }
      response: { statusCode: number }
    }
    if (
      response?.statusCode === 407 &&
      request?.origin === target.origin &&
      request.path === target.pathname
    )
      proxy = true
  }
  responses.subscribe(status)
  try {
    return await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])])
    })
  } catch (e) {
    if (proxy) throw new McpHttpError(407, 'Proxy authentication required')
    throw e
  } finally {
    responses.unsubscribe(status)
  }
}

type Confirm = (input: McpProbe, server: McpDefinition) => Promise<boolean>
export class McpProbeService {
  private active?: { id: string; controller: AbortController }
  constructor(
    private preferences: Pick<AgentPreferencesService, 'mcp'>,
    private confirm: Confirm
  ) {}
  cancel(id: string) {
    if (this.active?.id === id) this.active.controller.abort()
  }
  dispose() {
    this.active?.controller.abort()
  }

  async probe(input: McpProbe): Promise<McpProbeResult> {
    if (this.active) throw new ConfigError('An MCP test is already running.')
    const controller = new AbortController()
    this.active = { id: input.requestId, controller }
    try {
      const inventory = await this.preferences.mcp(input)
      const entry = inventory.entries.find((e) => e.id === input.id)
      if (!entry || inventory.revision !== input.revision)
        throw new ConfigConflictError('Reload before testing.')
      const parsed = mcpDefinition.safeParse(editableMcp(entry))
      // Never run command-valued secrets, replay saved provider tokens or use a project as test cwd.
      if (entry.protectedFields || entry.override || !parsed.success || entry.cwd || entry.auth)
        return { ok: false, reason: 'protected', elapsedMs: 0 }
      // Confirm the same command and argument array that will be passed to Pi.
      const server = parsed.data
      if (server.type === 'stdio') {
        server.command = expandHome(server.command!)
        server.args = server.args?.map(expandHome)
      }
      validateServer(server)
      if (
        controller.signal.aborted ||
        !(await this.confirm(input, server)) ||
        controller.signal.aborted
      )
        return { ok: false, reason: 'cancelled', elapsedMs: 0 }
      if ((await this.preferences.mcp(input)).revision !== input.revision)
        throw new ConfigConflictError('Reload before testing.')
      return await this.connect(server, controller.signal)
    } finally {
      this.active = undefined
    }
  }

  private async connect(server: McpDefinition, cancel: AbortSignal): Promise<McpProbeResult> {
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    const limit = Math.max(1, Math.min(15000, (server.timeout ?? 15) * 1000))
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(limit)])
    const client = new McpClient({
      name: 'pi-harness',
      version: '1',
      protocol: server.protocol,
      requestTimeoutMs: limit
    })
    const credentials: string[] = []
    let dir: string | undefined
    let close: Promise<void> | undefined
    const stop = () => {
      close ??= client.close().catch(() => undefined)
    }
    try {
      let transport: McpTransport
      if (server.type === 'stdio') {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-mcp-test-'))
        transport = await localTransport(server, dir, credentials)
      } else {
        transport = new StreamableHttpTransport({
          url: server.url!,
          headers: resolveReferences(server.headers, credentials),
          openGetStream: false,
          maxMessageBytes: 1024 * 1024,
          reconnect: { maxRetries: 0 },
          fetch: (url, init) => probeFetch(url, init, signal)
        })
      }
      signal.throwIfAborted()
      signal.addEventListener('abort', stop, { once: true })
      const info = await client.connect(transport)
      const tools = info.capabilities.tools ? await client.listTools({ signal }) : []
      signal.throwIfAborted()
      return {
        ok: true,
        elapsedMs: elapsed(),
        protocol: info.protocolVersion,
        // Even a valid tool name could echo a supplied secret.
        tools: tools
          .slice(0, 500)
          .map((t) =>
            /^[\w.-]{1,128}$/.test(t.name) && !credentials.some((value) => t.name.includes(value))
              ? t.name
              : '…'
          ),
        count: tools.length,
        authenticated: Object.keys(server.headers ?? {}).some(
          (k) => k.toLowerCase() === 'authorization'
        )
      }
    } catch (e) {
      return {
        ok: false,
        reason: cancel.aborted ? 'cancelled' : signal.aborted ? 'timeout' : probeFailure(e),
        elapsedMs: elapsed()
      }
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
      await close
      if (dir) await fs.rm(dir, { recursive: true, force: true })
    }
  }
}
