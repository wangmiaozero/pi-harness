import { VIDEO_PROTOCOL_IDS, type VideoCapabilities, type VideoProtocolId } from '../video/types'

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

/** Model ids whose own API is the `/v1/videos` shape this app speaks. */
const OPENAI_VIDEOS_MODEL_ID = /(?:^|[^a-z0-9])sora(?:[^a-z0-9]|$)/i

/**
 * True for the models that natively serve `openai-videos`.
 *
 * A relay can expose Kling, Vidu or Seedance on the same `/v1/videos` path, but
 * that path is then only a relay convention: the vendor-shaped reference image
 * field the relay accepts (or drops) is not Sora's multipart upload.
 */
export function isOpenAiVideosModel(modelId: string): boolean {
  return OPENAI_VIDEOS_MODEL_ID.test(modelId)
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
  if (url.includes('minimax')) return 'minimax'
  if (url.includes('vidu')) return 'vidu'
  if (url.includes('runwayml')) return 'runway'
  if (url.includes('lumalabs') || url.includes('luma.ai')) return 'luma'
  if (url.includes('bigmodel.cn')) return 'zhipu'
  if (url.includes('siliconflow')) return 'siliconflow'
  if (url.includes('stability.ai')) return 'stability'
  return 'openai-videos'
}

export function isVideoProtocolId(value: unknown): value is VideoProtocolId {
  return typeof value === 'string' && VIDEO_PROTOCOL_IDS_SET.has(value)
}

const VIDEO_PROTOCOL_IDS_SET = new Set<string>(VIDEO_PROTOCOL_IDS)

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
