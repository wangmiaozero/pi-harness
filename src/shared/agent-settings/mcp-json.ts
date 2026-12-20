import { stripComments, visit } from 'jsonc-parser'
import { mcpDefinition, type McpDefinition, type McpEntry } from './schema'

export class McpJsonError extends Error {
  constructor(
    readonly kind: 'invalid' | 'duplicate' | 'unsupported' | 'fields',
    readonly field = ''
  ) {
    super(kind)
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new McpJsonError('invalid')
  return value as Record<string, unknown>
}

// JSON.parse alone silently keeps the last occurrence of a duplicate key.
export function parseMcpObject(text: string, allowComments = false) {
  if (text.length > 1024 * 1024) throw new McpJsonError('invalid')
  const keys: Set<string>[] = []
  try {
    visit(text, {
      onObjectBegin: () => {
        keys.push(new Set())
      },
      onObjectProperty: (key) => {
        if (key === '__proto__') throw new McpJsonError('unsupported')
        if (keys.at(-1)?.has(key)) throw new McpJsonError('duplicate')
        keys.at(-1)?.add(key)
      },
      onObjectEnd: () => {
        keys.pop()
      },
      onError: () => {
        throw new McpJsonError('invalid')
      }
    })
    return record(JSON.parse(allowComments ? stripComments(text, ' ') : text))
  } catch (e) {
    if (e instanceof McpJsonError) throw e
    throw new McpJsonError('invalid')
  }
}

const fieldName = (key: string) => (/^[A-Za-z_][\w-]{0,48}$/.test(key) ? key : '')
export function normalizeMcp(id: string, value: unknown): McpDefinition {
  const raw = { ...record(value) }
  if ('id' in raw) throw new McpJsonError('unsupported', 'id')
  function alias(from: string, to: string) {
    if (!(from in raw)) return
    if (to in raw) throw new McpJsonError('duplicate')
    raw[to] = raw[from]
    delete raw[from]
  }
  alias('environment', 'env')
  alias('http_headers', 'headers')
  if (Array.isArray(raw.command)) {
    if ('args' in raw) throw new McpJsonError('duplicate')
    const [command, ...args] = raw.command
    Object.assign(raw, { command, args })
  }
  if (raw.type === undefined) raw.type = raw.url !== undefined ? 'http' : 'stdio'
  if (raw.type === 'local') raw.type = 'stdio'
  if (raw.type === 'remote' || raw.type === 'streamable-http') raw.type = 'http'
  if (raw.exposure === undefined || raw.exposure === 'codemode-deferred') raw.exposure = 'codemode'
  if (raw.toolExposure !== undefined)
    raw.toolExposure = Object.fromEntries(
      Object.entries(record(raw.toolExposure)).map(([tool, mode]) => [
        tool,
        mode === 'codemode-deferred' ? 'codemode' : mode
      ])
    )
  if (raw.enabled === undefined) raw.enabled = false
  for (const field of ['env', 'headers']) {
    if (raw[field] !== undefined)
      raw[field] = Object.fromEntries(
        Object.entries(record(raw[field])).map(([k, v]) => [
          k,
          typeof v === 'string'
            ? v.replace(/\{env:([A-Za-z_]\w*)\}/g, (_, name) => '${' + name + '}')
            : v
        ])
      )
  }
  if ('bearer_token_env_var' in raw) {
    const name = raw.bearer_token_env_var
    const headers = record(raw.headers ?? {})
    if (
      typeof name !== 'string' ||
      !/^\w+$/.test(name) ||
      Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')
    )
      throw new McpJsonError('fields', 'headers')
    raw.headers = { ...headers, Authorization: 'Bearer ${' + name + '}' }
    delete raw.bearer_token_env_var
  }
  const result = mcpDefinition.safeParse({ ...raw, id })
  if (!result.success) {
    const issue = result.error.issues[0]
    if (issue.code === 'unrecognized_keys')
      throw new McpJsonError('unsupported', fieldName(issue.keys[0]))
    throw new McpJsonError('fields', fieldName(String(issue.path[0] ?? '')))
  }
  return result.data
}

export function parseMcpJson(text: string): McpDefinition[] {
  const root = parseMcpObject(text, true)
  const key = ['mcpServers', 'servers', 'mcp_servers', 'mcp'].find((k) => Object.hasOwn(root, k))
  if (key) {
    const extra = Object.keys(root).find((k) => k !== key && k !== '$schema')
    if (extra) throw new McpJsonError('unsupported', fieldName(extra))
  }
  const entries = Object.entries(key ? record(root[key]) : root)
  if (!entries.length || entries.length > 100) throw new McpJsonError('invalid')
  return entries.map(([id, raw]) => normalizeMcp(id, raw))
}

export const namespace = (id: string) => id.replaceAll('-', '_')
export function mcpJson(servers: McpDefinition[]) {
  if (new Set(servers.map((s) => s.id)).size !== servers.length) throw new McpJsonError('duplicate')
  return JSON.stringify(
    { mcpServers: Object.fromEntries(servers.map(({ id, ...rest }) => [id, rest])) },
    null,
    2
  )
}

// Explicit allowlist so inventory, metadata and protected fields never enter a copy.
export function editableMcp(entry: McpEntry): McpDefinition {
  const {
    id,
    type,
    enabled,
    description,
    exposure,
    command,
    args,
    env,
    cwd,
    url,
    headers,
    auth,
    oauth,
    protocol,
    timeout,
    toolExposure
  } = entry
  return {
    id,
    type,
    enabled,
    description,
    exposure,
    protocol,
    timeout,
    toolExposure,
    ...(type === 'stdio' ? { command, args, env, cwd } : { url, headers, auth, oauth })
  }
}
export function exportMcp(entry: McpEntry) {
  const server = editableMcp(entry)
  server.enabled = false
  delete server.auth
  delete server.oauth
  if (server.args?.some((arg) => arg.includes('••••') || arg.includes('[redacted]')))
    delete server.args
  if (server.headers)
    server.headers = Object.fromEntries(
      Object.entries(server.headers).filter(
        ([key]) => !/(authorization|cookie|api[-_]?key|secret|token)/i.test(key)
      )
    )
  return mcpJson([server])
}
