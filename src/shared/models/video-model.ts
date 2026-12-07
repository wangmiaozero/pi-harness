import {
  VIDEO_PARAMETER_FORMATS,
  type VideoCapabilities,
  type VideoParameterFormat,
  type VideoProtocolId
} from '../video/types'

/**
 * Model ids that are documented video generators. The capability checkbox on a
 * model always wins; this pattern only decides the default for models imported
 * from a provider catalog before anyone toggled the capability.
 */
const VIDEO_MODEL_ID =
  /(?:^|[^a-z0-9])(sora|veo[0-9]?|kling|seedance|wanx?[0-9.]*|hailuo|vidu|pixverse|runway|gen-[0-9]|luma|ray-[0-9]|pika|cogvideo|hunyuan-?video|mochi|ltx-?video|dream-?machine|t2v|i2v)(?:[^a-z0-9]|$)/i

export function isVideoModelId(modelId: string): boolean {
  return VIDEO_MODEL_ID.test(modelId)
}

type VideoAwareModel =
  | {
      modelId: string
      capabilities?: { text?: boolean; video?: { t2v?: boolean; i2v?: boolean } } | null
    }
  | null
  | undefined

/**
 * Capability resolution order: explicit metadata (capability checkbox) first,
 * catalog name second, otherwise "not a video model".
 */
export function resolveVideoCapabilities(model: VideoAwareModel): VideoCapabilities {
  if (!model) return { t2v: false, i2v: false }
  const declared = model.capabilities?.video
  if (declared && (declared.t2v || declared.i2v)) {
    return { t2v: declared.t2v === true, i2v: declared.i2v === true }
  }
  if (isVideoModelId(model.modelId)) return { t2v: true, i2v: true }
  return { t2v: false, i2v: false }
}

/** Models offered on the Media > Video tab. */
export function isVideoStudioModel(model: VideoAwareModel): boolean {
  const capabilities = resolveVideoCapabilities(model)
  return capabilities.t2v || capabilities.i2v
}

/**
 * The wire protocol is independent of the chat protocol. An explicit model
 * setting wins; otherwise infer from the endpoint the provider already stores,
 * and fall back to the OpenAI-compatible `/videos` shape used by most relays.
 */
export function inferVideoProtocol(baseUrl: string | null | undefined): VideoProtocolId {
  const url = (baseUrl ?? '').toLowerCase()
  if (url.includes('dashscope') || url.includes('aliyuncs.com')) return 'dashscope'
  if (url.includes('volces.com') || url.includes('volcengine') || url.includes('ark.cn-'))
    return 'volcengine'
  if (url.includes('generativelanguage.googleapis.com') || url.includes('aiplatform.googleapis.com'))
    return 'google'
  if (url.includes('siliconflow')) return 'siliconflow'
  if (url.includes('minimax')) return 'minimax'
  return 'openai-videos'
}

/** Tighter request shapes that some vendors require for the same protocol. */
export function inferVideoParameterFormat(
  protocol: VideoProtocolId,
  modelId: string
): VideoParameterFormat {
  const id = modelId.toLowerCase()
  if (protocol === 'dashscope' && /(?:^|[^a-z])wan/.test(id)) return 'wan'
  if (protocol === 'volcengine' && id.includes('seedance')) return 'seedance'
  return 'standard'
}

export function isVideoProtocolId(value: unknown): value is VideoProtocolId {
  return typeof value === 'string' && VIDEO_PROTOCOL_IDS_SET.has(value)
}

export function isVideoParameterFormat(value: unknown): value is VideoParameterFormat {
  return (
    typeof value === 'string' && (VIDEO_PARAMETER_FORMATS as readonly string[]).includes(value)
  )
}

const VIDEO_PROTOCOL_IDS_SET = new Set<string>([
  'openai-videos',
  'dashscope',
  'volcengine',
  'google',
  'siliconflow',
  'minimax',
  'custom-json'
])

/**
 * Video-only models must not be offered as chat targets.
 * Requires an explicit `text: false`; an undeclared flag means "unknown".
 */
export function isVideoOnlyModel(model: VideoAwareModel): boolean {
  if (!model) return false
  const declared = model.capabilities?.video
  const videoDeclared = declared?.t2v === true || declared?.i2v === true
  if (!videoDeclared) return false
  return model.capabilities?.text === false
}
