/**
 * Video generation domain (Pi-Harness side).
 *
 * A provider record supplies the endpoint + credential; a model record supplies
 * the model id and its declared media capabilities. The wire protocol is a
 * separate, explicit choice (`VideoProtocolId`) because one provider can host
 * chat models and video models that speak different async task APIs.
 *
 * The protocol alone decides the request shape: there is no second "request
 * format" setting to keep in sync with it. Only `custom-json` needs extra
 * configuration, because the user describes that mapping themselves.
 *
 * These types never reach Pi's models.json: video routing is Pi-Harness-only
 * metadata, so Pi's agent loop cannot be pointed at a video endpoint.
 */

export const VIDEO_PROTOCOL_IDS = [
  'openai-videos',
  'dashscope',
  'volcengine',
  'google',
  'minimax',
  'vidu',
  'runway',
  'luma',
  'zhipu',
  'siliconflow',
  'stability',
  'custom-json'
] as const

export type VideoProtocolId = (typeof VIDEO_PROTOCOL_IDS)[number]

export const VIDEO_MODES = ['t2v', 'i2v'] as const
export type VideoMode = (typeof VIDEO_MODES)[number]

export interface VideoCapabilities {
  t2v: boolean
  i2v: boolean
}

/** Parameter names the router understands. `size` is the legacy dimension form. */
export const VIDEO_PARAMETER_NAMES = [
  'size',
  'resolution',
  'aspectRatio',
  'duration',
  'generateAudio',
  'seed'
] as const

export type VideoParameterName = (typeof VIDEO_PARAMETER_NAMES)[number]
export type VideoParameterValue = string | number | boolean

export type VideoParameterMode = 'inherit' | 'override' | 'omit'

export interface VideoParameterOverride {
  mode: VideoParameterMode
  value?: VideoParameterValue
}

export type VideoParameterOverrides = Partial<Record<VideoParameterName, VideoParameterOverride>>
export type VideoParameterDefaults = Partial<Record<VideoParameterName, VideoParameterValue>>

export const VIDEO_FIELD_NAMES = [
  'model',
  'prompt',
  'duration',
  'resolution',
  'aspectRatio',
  'generateAudio',
  'seed',
  'size',
  'sourceImage'
] as const

export type VideoFieldName = (typeof VIDEO_FIELD_NAMES)[number]

/**
 * Declarative mapping for vendors whose async task API is not one of the four
 * named protocols. It only describes paths and literal values — no JS, no
 * templating language, no credential in the body.
 */
export interface VideoCustomJsonConfig {
  /** Same-origin relative path, must start with `/`. */
  createPath: string
  /** Same-origin relative path, must contain `{taskId}`. */
  queryPath: string
  auth?: 'bearer' | 'header' | 'query'
  /** Header or query parameter name carrying the credential. Defaults per auth. */
  authName?: string
  fixedHeaders?: Record<string, string>
  /** Literal body fields merged under the mapped parameters. */
  fixedBody?: Record<string, unknown>
  /** JSON path (dot notation) where each parameter is written. */
  fields?: Partial<Record<VideoFieldName, string>>
  response: {
    /** JSON path holding the upstream task id. Required. */
    taskId: string
    status?: string
    progress?: string
    resultUrl?: string
    error?: string
  }
  states?: {
    queued?: string[]
    running?: string[]
    completed?: string[]
    failed?: string[]
    cancelled?: string[]
  }
}

/** Model-scoped media routing/parameters. Pi-Harness metadata only. */
export interface VideoModelMedia {
  protocol?: VideoProtocolId
  generationDefaults?: VideoParameterDefaults
  overrides?: VideoParameterOverrides
  customJson?: VideoCustomJsonConfig
}

export type VideoUpstreamStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown'

/** Internal task state: upstream state plus the recovery states the router owns. */
export type VideoTaskStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'submission_unknown'
  | 'download_pending'

export type VideoNextAction = 'none' | 'query_video_task' | 'check_usage_logs' | 'retry_download'

export type VideoFailedStage = 'submit' | 'poll' | 'download'

export interface VideoTaskView {
  operationId: string
  fingerprint: string
  /** Media session that owns this task; null for records written before sessions existed. */
  sessionId: string | null
  providerKey: string
  modelId: string
  mode: VideoMode
  prompt: string
  protocol: VideoProtocolId
  status: VideoTaskStatus
  lastKnownStatus: VideoUpstreamStatus
  progress: number | null
  taskId: string | null
  failedStage: VideoFailedStage | null
  message: string | null
  error: string | null
  nextAction: VideoNextAction
  /** `pi-media://video/<operationId>` once saved and served by Main. */
  mediaUrl: string | null
  savedTo: string | null
  bytes: number | null
  createdAt: number
  updatedAt: number
}

export interface VideoSourceImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  base64: string
  fileName: string
}

export interface VideoGenerationRequest {
  providerKey: string
  modelId: string
  mode: VideoMode
  /** Media session the result belongs to; never part of the paid-call fingerprint. */
  sessionId?: string
  prompt: string
  sourceImage?: VideoSourceImage
  size?: string
  resolution?: string
  aspectRatio?: string
  duration?: number
  generateAudio?: boolean
  seed?: number
  /** Only when the user explicitly asked to pay for another generation. */
  resubmit?: boolean
  /**
   * Where the finished file lands. `session` is the default folder, `project`
   * is the project folder the user picked on the media page.
   */
  target?: VideoOutputTarget
}

export type VideoOutputScope = 'session' | 'project'

/**
 * A renderer-chosen destination. The path is matched against the project
 * folders Main already knows, so it can never widen write access.
 */
export interface VideoOutputTarget {
  scope: VideoOutputScope
  /** Project root the user picked in the media panel; unused for `session`. */
  projectRoot?: string
}

export interface VideoGenerationResult {
  task: VideoTaskView
  /** Every parameter the router actually sent, with its source. */
  resolved: {
    protocol: VideoProtocolId
    values: Record<string, VideoParameterValue | undefined>
    sources: Record<string, 'default' | 'model' | 'call'>
    omitted: string[]
  }
}

export const VIDEO_TASK_STATUSES: readonly VideoTaskStatus[] = [
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
  'submission_unknown',
  'download_pending'
]
