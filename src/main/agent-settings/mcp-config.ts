import { validateMcpServerConfig } from '@earendil-works/pi-mcp'
import {
  mcpDefinition,
  mcpHeaderReference,
  mcpReference,
  type McpDefinition
} from '@shared/agent-settings/schema'
import { ConfigError } from '../services/errors'
import { redactSecretText } from '../services/logger'

export const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

export function referenceFields(value: unknown, header = false) {
  return Object.fromEntries(
    Object.entries(object(value)).filter(
      ([, v]) => (header ? mcpHeaderReference : mcpReference).safeParse(v).success
    )
  ) as Record<string, string>
}

export function safeUrl(value: unknown): string {
  try {
    const url = new URL(String(value))
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return redactSecretText(url.toString())
  } catch {
    return ''
  }
}

export function safeArgs(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  let secretNext = false
  return value.map((v) => {
    const s = typeof v === 'string' ? v : '••••••••'
    const secret = secretNext
    secretNext =
      /^--?(?:.*[-_])?(?:key|token|password|secret|authorization|cookie|apikey|bearer)$/i.test(s)
    return secret ||
      /(?:api[-_]?key|--?key|token|password|secret|authorization|cookie|bearer)[=: ]/i.test(s) ||
      /:\/\/[^/]+@/.test(s)
      ? '••••••••'
      : redactSecretText(s)
  })
}

export function safeText(v: unknown) {
  return typeof v === 'string' ? redactSecretText(v) : ''
}
export function extraFields(server: Record<string, unknown>) {
  const result: Partial<McpDefinition> = {}
  for (const key of ['cwd', 'auth', 'oauth', 'protocol', 'timeout', 'toolExposure'] as const) {
    const raw = server[key]
    const field = mcpDefinition.shape[key].safeParse(raw)
    if (
      field.success &&
      raw !== undefined &&
      redactSecretText(JSON.stringify(raw)) === JSON.stringify(raw)
    )
      Object.assign(result, { [key]: field.data })
  }
  return result
}

export function validateServer(server: McpDefinition) {
  const { id, ...fields } = server
  const checked = validateMcpServerConfig(id, fields, {
    checkMetadataDocumentCallback(callback) {
      if (
        callback &&
        (new URL(callback).hostname === '[::1]' || new URL(callback).pathname !== '/callback')
      )
        return 'Invalid callback'
      return undefined
    }
  })
  if (
    checked.kind === 'invalid' ||
    JSON.stringify(safeArgs(fields.args)) !== JSON.stringify(fields.args ?? []) ||
    [fields.command, fields.description, fields.url, fields.cwd].some(
      (v) => v !== undefined && safeText(v) !== v
    ) ||
    JSON.stringify(fields).includes('[redacted]') ||
    JSON.stringify(fields).includes('••••')
  )
    throw new ConfigError('Invalid MCP configuration. Use environment references for credentials.')
  return fields
}

/** Only the original endpoint or executable can keep opaque credentials. */
export function editedServer(server: McpDefinition, old: Record<string, unknown>) {
  const masked = safeArgs(old.args)
  const hasHiddenArgs = JSON.stringify(masked) !== JSON.stringify(old.args ?? [])
  if (
    hasHiddenArgs &&
    (server.type !== 'stdio' || JSON.stringify(server.args) !== JSON.stringify(masked))
  )
    throw new ConfigError('Replace sensitive arguments in the native configuration first.')
  const fields = validateServer(hasHiddenArgs ? { ...server, args: [] } : server)
  if (hasHiddenArgs) fields.args = old.args as string[]
  const next: Record<string, unknown> = { ...old, ...fields }
  const oldType = old.url ? 'http' : 'stdio'
  const hidden = Object.fromEntries(
    Object.entries(object(old[oldType === 'http' ? 'headers' : 'env'])).filter(
      ([, v]) => !(oldType === 'http' ? mcpHeaderReference : mcpReference).safeParse(v).success
    )
  )
  const protectedEndpoint =
    Object.keys(hidden).length ||
    old.auth ||
    old.oauth ||
    (old.url && safeUrl(old.url) !== old.url && safeUrl(old.url) !== old.url + '/')
  const changed =
    oldType !== server.type ||
    (oldType === 'http'
      ? safeUrl(old.url) !== fields.url
      : old.command !== fields.command ||
        old.cwd !== fields.cwd ||
        JSON.stringify(old.args ?? []) !== JSON.stringify(fields.args ?? []))
  if (changed && protectedEndpoint)
    throw new ConfigError('Create a separate server before changing a protected destination.')
  if (hasHiddenArgs && changed) throw new ConfigError('Cannot transfer protected arguments.')
  if (server.description === safeText(old.description) && typeof old.description === 'string')
    next.description = old.description
  const extras = extraFields(old)
  for (const key of ['cwd', 'auth', 'oauth', 'protocol', 'timeout', 'toolExposure'] as const) {
    if (fields[key] === undefined && extras[key] !== undefined) delete next[key]
    if (old[key] !== undefined && extras[key] === undefined && fields[key] !== undefined)
      throw new ConfigError('Cannot replace protected settings.')
  }
  if (server.type === 'stdio') {
    next.env = { ...hidden, ...fields.env }
    for (const key of ['url', 'headers', 'auth', 'oauth']) delete next[key]
  } else {
    if (!changed) next.url = old.url
    next.headers = { ...hidden, ...fields.headers }
    for (const key of ['command', 'args', 'env', 'cwd']) delete next[key]
  }
  return next
}
