import type { CapabilityDescriptor } from '../capabilities/types'
import { z } from 'zod'

const text = z
  .string()
  .max(4096)
  .refine((v) => !/[\0\r\n]/.test(v))
export const resourceId = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/)
  .refine((value) => !['constructor', 'prototype', '__proto__'].includes(value))
export const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
export const scopeSchema = z.strictObject({ root: text.min(1).optional() })
export type SettingsScope = z.infer<typeof scopeSchema>
export const aiPreferencesSchema = z.strictObject({
  defaultThinkingLevel: z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh']),
  compactionEnabled: z.boolean(),
  reserveTokens: z.number().int().min(1024).max(131072),
  keepRecentTokens: z.number().int().min(1024).max(131072),
  retryEnabled: z.boolean(),
  maxRetries: z.number().int().min(0).max(10)
})
export type AiPreferences = z.infer<typeof aiPreferencesSchema>
export interface InstructionDocument {
  path: string
  content: string
  revision: string
}
export const instructionSaveSchema = scopeSchema.extend({
  content: z.string().max(256 * 1024),
  revision: revisionSchema
})
export const mcpReference = z
  .string()
  .max(2048)
  .regex(/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/)
export const mcpHeaderReference = z
  .string()
  .max(2048)
  .regex(/^(?:Bearer )?\$\{[A-Za-z_][A-Za-z0-9_]*\}$/i)
const safeKey = (key: string) => !['__proto__', 'prototype', 'constructor'].includes(key)
const references = z
  .record(
    z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .refine(safeKey),
    mcpReference
  )
  .refine(
    (v) =>
      Object.keys(v).length <= 100 &&
      !Object.keys(v).some((k) => k.toUpperCase() === 'NODE_TLS_REJECT_UNAUTHORIZED')
  )
const headers = z
  .record(
    z
      .string()
      .regex(/^[A-Za-z0-9-]{1,100}$/)
      .refine(safeKey),
    mcpHeaderReference
  )
  .refine(
    (v) =>
      Object.keys(v).length <= 100 &&
      new Set(Object.keys(v).map((key) => key.toLowerCase())).size === Object.keys(v).length
  )
function loopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
}
function lan(url: URL) {
  const host = url.hostname
  return (
    (/^\d+\.\d+\.\d+\.\d+$/.test(host) &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(host)) ||
    /^\[f(?:[cd][\da-f]{2}|e[89ab][\da-f]):/i.test(host) ||
    /\.(?:lan|local|internal|home\.arpa)$/.test(host) ||
    /^[a-z][a-z0-9-]*$/i.test(host)
  )
}
const mcpEndpoint = text
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return (
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && (loopback(url) || lan(url))))
    )
  })
// Voice, registry entries and provider credentials stay restricted to HTTPS or loopback.
export const httpEndpoint = mcpEndpoint.refine(
  (v) => URL.canParse(v) && (v.startsWith('https:') || loopback(new URL(v)))
)
export const mcpOAuth = z.strictObject({
  clientId: text.optional(),
  clientSecret: mcpReference.optional(),
  clientName: text.trim().min(1).optional(),
  scope: text.optional(),
  clientRegistration: z.enum(['auto', 'dcr', 'cimd']).optional(),
  callbackPort: z.number().int().min(1).max(65535).optional(),
  callbackUrl: httpEndpoint
    .refine((v) => URL.canParse(v) && v.startsWith('http:') && loopback(new URL(v)))
    .optional(),
  authServerMetadataUrl: httpEndpoint.optional()
})
const exposure = z.enum(['codemode', 'deferred', 'direct', 'hidden'])
export const mcpId = z
  .string()
  .regex(/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,127}$/)
  .refine(safeKey)
export const mcpSourceSchema = z.enum(['official', 'market', 'custom', 'external', 'unknown'])
export type McpSource = z.infer<typeof mcpSourceSchema>
export const mcpDefinition = z
  .strictObject({
    id: mcpId,
    type: z.enum(['stdio', 'http']),
    enabled: z.boolean(),
    exposure,
    command: text.max(1024).optional(),
    args: z.array(text).max(100).optional(),
    cwd: text.min(1).optional(),
    env: references.optional(),
    url: mcpEndpoint.optional(),
    headers: headers.optional(),
    auth: z.strictObject({ provider: text.min(1).max(128) }).optional(),
    oauth: mcpOAuth.optional(),
    description: z.string().max(2000).optional(),
    protocol: z.enum(['auto', '2026-07-28']).optional(),
    timeout: z.number().positive().optional(),
    toolExposure: z
      .record(text.min(1).refine(safeKey), exposure)
      .refine((v) => Object.keys(v).length <= 200)
      .optional()
  })
  .refine((v) => {
    if (v.type === 'stdio')
      return Boolean(v.command?.trim()) && !v.url && !v.headers && !v.oauth && !v.auth
    if (!v.url || v.command !== undefined || v.args || v.env || v.cwd) return false
    if (v.auth && (!httpEndpoint.safeParse(v.url).success || v.oauth)) return false
    return !(
      (v.oauth || v.auth) &&
      Object.keys(v.headers ?? {}).some((k) => k.toLowerCase() === 'authorization')
    )
  })
export type McpDefinition = z.infer<typeof mcpDefinition>
export const mcpSaveSchema = mcpDefinition
  .safeExtend({
    ...scopeSchema.shape,
    revision: revisionSchema,
    edit: z.literal(true).optional(),
    scanKey: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional()
  })
  .refine((v) => !(v.root && v.auth) && !(v.scanKey && (v.edit || v.enabled)))
export type McpInput = z.infer<typeof mcpSaveSchema>
export const mcpImportSchema = scopeSchema
  .extend({
    revision: revisionSchema,
    entries: z
      .array(z.strictObject({ server: mcpDefinition, replace: z.boolean() }))
      .min(1)
      .max(100)
  })
  .refine(
    (v) =>
      v.entries.every(({ server }) => !server.enabled && !(v.root && server.auth)) &&
      JSON.stringify(v).length <= 1024 * 1024
  )
export type McpImport = z.infer<typeof mcpImportSchema>
export interface McpEntry extends McpDefinition {
  source: McpSource
  override: boolean
  capability: CapabilityDescriptor
  command: string
  args: string[]
  url: string
  description: string
  env: Record<string, string>
  headers: Record<string, string>
  protectedFields: boolean
}
export interface McpInventory {
  sourceWarning?: boolean
  path: string
  revision: string
  entries: McpEntry[]
}
// Dotted IDs were accepted in older versions. Keep their toggle and removal actions available.
export const mcpTargetSchema = scopeSchema.extend({
  id: mcpId.or(resourceId),
  revision: revisionSchema
})
export const mcpToggleSchema = mcpTargetSchema.extend({ enabled: z.boolean() })

export const mcpCancelSchema = z.strictObject({ requestId: z.uuid() })
export const mcpProbeSchema = mcpTargetSchema.extend({
  ...mcpCancelSchema.shape,
  locale: z.enum(['en-US', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'ru-RU', 'fr-FR', 'de-DE'])
})
export type McpProbe = z.infer<typeof mcpProbeSchema>
export type McpProbeFailure =
  | 'cancelled'
  | 'timeout'
  | 'network'
  | 'auth'
  | 'proxy'
  | 'tls'
  | 'command'
  | 'protocol'
  | 'server'
  | 'environment'
  | 'protected'
export type McpProbeResult = { elapsedMs: number } & (
  | { ok: true; protocol: string; tools: string[]; count: number; authenticated: boolean }
  | { ok: false; reason: McpProbeFailure }
)

export const SHORTCUT_DEFAULTS = {
  'command-palette': ['meta+k', 'ctrl+k'],
  settings: ['meta+,', 'ctrl+,'],
  'workspace-new-session': ['meta+n', 'ctrl+n'],
  'workspace-close-tab': ['meta+w', 'ctrl+w']
} as const
export type ShortcutId = keyof typeof SHORTCUT_DEFAULTS
export const shortcutChord = z
  .string()
  .max(80)
  .regex(
    /^(?:(?:meta|ctrl|alt|shift)\+)+(?:[a-z0-9,./;[\]\\'`=-]|escape|enter|backspace|delete|arrowup|arrowdown|arrowleft|arrowright|f[1-9]|f1[0-2])$/
  )
export const shortcutOverridesSchema = z
  .object(
    Object.fromEntries(
      Object.keys(SHORTCUT_DEFAULTS).map((id) => [id, z.array(shortcutChord).max(2).optional()])
    )
  )
  .strict()
  .refine((value) => {
    const used = new Set<string>()
    for (const [id, defaults] of Object.entries(SHORTCUT_DEFAULTS)) {
      for (const chord of (value[id] as string[] | undefined) ?? defaults) {
        if (used.has(chord)) return false
        used.add(chord)
      }
    }
    return true
  }, 'Shortcut is already assigned.')

// The voice profile is an OpenAI-Realtime-only protocol switch: required for OpenAI, rejected for Doubao.
const voiceSettingsBase = z.strictObject({
  enabled: z.boolean(),
  adapter: z.enum(['openai-realtime', 'gemini-live', 'codex-live', 'doubao-realtime']).optional(),
  providerKey: resourceId.optional(),
  endpoint: httpEndpoint,
  model: text.min(1).max(128),
  voice: text.min(1).max(100),
  profile: z.enum(['realtime-ga', 'realtime-compat-v1']).optional()
})
const voiceProfileRefine = (value: z.infer<typeof voiceSettingsBase>, ctx: z.RefinementCtx) => {
  if (value.adapter === 'doubao-realtime' && value.profile !== undefined)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['profile'],
      message: 'The protocol field applies to OpenAI Realtime only.'
    })
  if ((!value.adapter || value.adapter === 'openai-realtime') && !value.profile)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['profile'],
      message: 'Choose a protocol for OpenAI Realtime.'
    })
}
export const voiceSettingsSchema = voiceSettingsBase.superRefine(voiceProfileRefine)
export type VoiceSettings = z.infer<typeof voiceSettingsSchema>
export interface VoicePublicSettings extends VoiceSettings {
  hasCredential: boolean
}
export const voicePrepareSchema = z.strictObject({
  sessionId: z.string().min(1).max(256).optional(),
  shareContext: z.boolean().default(false)
})
export type VoicePreparation = z.input<typeof voicePrepareSchema>
export interface VoiceWorkOperation {
  id: string
  sessionId: string
  instruction: string
  status: 'review' | 'sending' | 'sent' | 'rejected' | 'failed'
}
// Provider codes the renderer turns into localized guidance; unknown codes fall back to the message.
export const voiceErrorCodes = {
  noInput: '45000003',
  keyRejected: 'DOUBAO_KEY_REJECTED',
  serviceNotGranted: 'DOUBAO_SERVICE_NOT_GRANTED'
} as const
export type VoiceEvent =
  | { callId: string; kind: 'ready' | 'ended' | 'interrupted' }
  | { callId: string; kind: 'audio'; data: string }
  | { callId: string; kind: 'transcript'; role: 'user' | 'assistant'; text: string }
  | { callId: string; kind: 'error'; message: string; code?: string }
  | { callId: string; kind: 'activity'; userSpeaking?: boolean; assistantSpeaking?: boolean }
  | { callId: string; kind: 'work'; operation: VoiceWorkOperation }
  | { callId: string; kind: 'signal'; message: string }
export const voiceSaveSchema = voiceSettingsBase
  .extend({ apiKey: z.string().min(1).max(8192).optional() })
  .superRefine(voiceProfileRefine)
export const callIdSchema = z.strictObject({ callId: z.string().uuid() })
export const voiceStartSchema = callIdSchema.extend({
  offerSdp: z.string().min(1).max(262144).optional()
})
export const voiceSignalSchema = callIdSchema.extend({ message: z.string().min(1).max(65536) })
export const voiceReviewSchema = callIdSchema.extend({
  operationId: z.string().uuid(),
  accept: z.boolean()
})
export const voiceAudioSchema = callIdSchema.extend({
  data: z
    .string()
    .min(4)
    .max(32768)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/)
})
export const voiceMuteSchema = callIdSchema.extend({ muted: z.boolean() })

export const remoteEndpoint = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const url = new URL(value)
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/v1/racp/ws' &&
      (url.protocol === 'wss:' ||
        (url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    )
  }, 'Use wss://host/v1/racp/ws, or ws://localhost/v1/racp/ws.')
export const remotePairSchema = z.strictObject({
  label: z.string().trim().min(1).max(100),
  url: remoteEndpoint,
  token: z
    .string()
    .min(6)
    .max(4096)
    .regex(/^(ppt1|pdt1)\.[A-Za-z0-9_.-]+$/)
})
export interface RemoteHost {
  id: string
  label: string
  url: string
  hostId: string
  version: string
  status: 'connected' | 'disconnected'
  lastConnectedAt: string | null
}
export interface RemoteSession {
  id: string
  title: string
  cwd: string
}
export interface RemoteProject {
  id: string
  name: string
  path: string
}
export interface RemoteMessage {
  role: string
  text: string
}
export const remoteApprovalSchema = z.object({
  id: z.string().min(1).max(256),
  sessionId: z.string().min(1).max(256),
  kind: z.enum(['tool', 'plan', 'goal']),
  summary: z.string().max(20000),
  expiresAt: z.string().max(100),
  revision: z.number().int().min(0),
  allowedDecisions: z
    .array(z.enum(['allow-once', 'allow-session', 'deny', 'approve', 'reject']))
    .min(1)
    .max(5),
  allowedPermissionModes: z
    .array(z.enum(['ask', 'accept-edits', 'auto']))
    .max(3)
    .optional()
})
export type RemoteApproval = z.infer<typeof remoteApprovalSchema>
export interface RemoteConversation {
  messages: RemoteMessage[]
  approvals: RemoteApproval[]
}
export const remoteApprovalResponseSchema = z.strictObject({
  id: z.string().uuid(),
  sessionId: z.string().min(1).max(256),
  approvalId: z.string().min(1).max(256),
  decision: z.enum(['allow-once', 'allow-session', 'deny', 'approve', 'reject']),
  permissionMode: z.enum(['ask', 'accept-edits', 'auto']).optional()
})
export interface AgentSettingsAPI {
  ai: { get(): Promise<AiPreferences>; set(input: AiPreferences): Promise<AiPreferences> }
  instructions: {
    read(scope: SettingsScope): Promise<InstructionDocument>
    save(input: z.infer<typeof instructionSaveSchema>): Promise<InstructionDocument>
  }
  mcp: {
    list(scope: SettingsScope): Promise<McpInventory>
    scan(scope: SettingsScope): Promise<McpScanReport>
    market(input: z.input<typeof mcpMarketQuerySchema>): Promise<McpMarketResult>
    install(input: z.infer<typeof mcpCatalogInstallSchema>): Promise<McpInventory>
    import(input: McpImport): Promise<McpInventory>
    probe(input: McpProbe): Promise<McpProbeResult>
    cancel(input: z.infer<typeof mcpCancelSchema>): Promise<void>
    save(input: McpInput): Promise<McpInventory>
    toggle(input: z.infer<typeof mcpToggleSchema>): Promise<McpInventory>
    remove(input: z.infer<typeof mcpTargetSchema>): Promise<McpInventory>
  }
  voice: {
    get(): Promise<VoicePublicSettings>
    save(input: z.infer<typeof voiceSaveSchema>): Promise<VoicePublicSettings>
    reset(): Promise<VoicePublicSettings>
    prepare(input?: VoicePreparation): Promise<string>
    start(callId: string, offerSdp?: string): Promise<{ answerSdp: string } | void>
    signal(callId: string, message: string): Promise<void>
    review(callId: string, operationId: string, accept: boolean): Promise<void>
    stop(callId: string): Promise<void>
    audio(callId: string, data: string): Promise<void>
    mute(callId: string, muted: boolean): Promise<void>
    onEvent(listener: (event: VoiceEvent) => void): () => void
  }
  remote: {
    list(): Promise<RemoteHost[]>
    pair(input: z.infer<typeof remotePairSchema>): Promise<RemoteHost>
    connect(id: string): Promise<RemoteHost>
    disconnect(id: string): Promise<void>
    remove(id: string): Promise<void>
    projects(id: string): Promise<RemoteProject[]>
    sessions(id: string): Promise<RemoteSession[]>
    history(id: string, sessionId: string): Promise<RemoteConversation>
    approve(input: z.infer<typeof remoteApprovalResponseSchema>): Promise<void>
    prompt(id: string, sessionId: string, text: string): Promise<void>
    stop(id: string, sessionId: string): Promise<void>
    create(id: string, projectId: string): Promise<RemoteSession>
  }
}

export interface McpScanCandidate {
  key: string
  source: string
  template: import('../capabilities/mcp-catalog').McpTemplate
  warnings: string[]
  blocked: boolean
}
export interface McpScanReport {
  candidates: McpScanCandidate[]
  sources: Array<{
    name: string
    path: string
    status: 'missing' | 'read' | 'error'
    count: number
  }>
}
export interface McpMarketResult {
  entries: import('../capabilities/mcp-catalog').McpCatalogEntry[]
  nextCursor?: string
  offline: boolean
}
export const mcpMarketQuerySchema = z.strictObject({
  query: z.string().trim().max(200).default(''),
  cursor: z.string().max(1024).optional()
})
export const mcpCatalogInstallSchema = scopeSchema.extend({
  catalogId: resourceId,
  revision: revisionSchema,
  folder: text.min(1).optional()
})
