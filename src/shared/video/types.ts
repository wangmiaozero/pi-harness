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
 * A model's configuration is stored as the `video` block on its own models.json
 * entry (`VideoModelConfig`), so a model that a provider never lists is
 * configured exactly like an imported one. Pi ignores that block: it only reads
 * `api` / `baseUrl` / `models[].id`, so its agent loop cannot be pointed at a
 * video endpoint. Older builds kept the same block in Pi-Harness metadata and
 * that copy is still read as a fallback.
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

/**
 * How an `openai-videos` create request carries the reference image.
 *
 * `multipart` is Sora's own shape: `/v1/videos` takes `input_reference` as an
 * uploaded file part. Relays that proxy Kling/Vidu/Seedance behind the same
 * path often reject or drop that field, so the image may instead be sent as a
 * JSON `input_reference` string in the same body.
 */
export const OPENAI_VIDEO_REFERENCE_FORMS = ['multipart', 'json'] as const
export type OpenAiVideoReferenceForm = (typeof OPENAI_VIDEO_REFERENCE_FORMS)[number]

/** What a create request actually carried: field names only, never values. */
export interface VideoSubmitShape {
  form: 'json' | 'multipart'
  fields: string[]
}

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
  /**
   * Same-origin relative path holding the finished artifact, must contain
   * `{taskId}`. Used when a completed status carries no result URL — an
   * OpenAI-style relay that only serves the bytes back from its own endpoint.
   */
  contentPath?: string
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

/**
 * What a model accepts for one parameter, as declared in its own config.
 *
 * The app has no opinion of its own: a vendor that only takes 30 seconds, or
 * only 16:9 and 9:16, says so here. An absent block keeps the shared default.
 */
export interface VideoNumberConstraint {
  /** Exact accepted values; when present, `min`/`max` are only documentation. */
  values?: number[]
  min?: number
  max?: number
}

export interface VideoStringConstraint {
  /** Exact accepted values, compared case-insensitively. */
  values?: string[]
}

export interface VideoParameterConstraints {
  duration?: VideoNumberConstraint
  aspectRatio?: VideoStringConstraint
  resolution?: VideoStringConstraint
  size?: VideoStringConstraint
}

/** Defaults used only when a model's config declares no constraint at all. */
export const DEFAULT_VIDEO_DURATION_MIN = 1
export const DEFAULT_VIDEO_DURATION_MAX = 60

/**
 * Model-scoped media routing/parameters, stored in models.json under the
 * model's `video` key and mirrored in Pi-Harness metadata for older builds.
 */
export interface VideoModelMedia {
  protocol?: VideoProtocolId
  /** Paid request timeout in ms, shared by image and video models. */
  timeoutMs?: number
  /** Vendor prompt ceiling for this video model; absent uses the shared default. */
  maxPromptLength?: number
  generationDefaults?: VideoParameterDefaults
  overrides?: VideoParameterOverrides
  customJson?: VideoCustomJsonConfig
  /** How `openai-videos` carries the reference image; absent means `multipart`. */
  openaiReference?: OpenAiVideoReferenceForm
  /** Accepted values for the parameters this model routes. */
  constraints?: VideoParameterConstraints
}

/**
 * The model's complete video configuration: its capabilities plus everything
 * needed to send one request, written to models.json as `models[].video`.
 */
export interface VideoModelConfig extends VideoModelMedia {
  t2v?: boolean
  i2v?: boolean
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
  /** Field names the create request carried; null before one was built. */
  submit: VideoSubmitShape | null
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
