import type { ModelDefinition } from '../types/domain'
import type { ProtocolId } from '../constants/protocols'
import { imageApiBaseUrl } from '../utils/base-url'

export const DEFAULT_COMPATIBLE_IMAGE_SIZE = '1024x1024'
export const IMAGE_MODEL_SIZES = [
  DEFAULT_COMPATIBLE_IMAGE_SIZE,
  '1536x1024',
  '1024x1536',
  '1360x768',
  '768x1360',
  '1184x896',
  '896x1184',
  '1536x864',
  '864x1536',
  '2048x2048',
  '2560x1440',
  '1440x2560',
  '3840x2160',
  '2160x3840'
] as const

export type ImageModelSize = (typeof IMAGE_MODEL_SIZES)[number]
export const IMAGE_QUALITIES = ['auto', 'low', 'medium', 'high'] as const
export type ImageQuality = (typeof IMAGE_QUALITIES)[number]

export function isGptImageModel(modelId: string): boolean {
  return /^(gpt-image-[\w.-]+|chatgpt-image-latest)$/i.test(modelId)
}

export function imageProviderApi(baseUrl: string, protocol: ProtocolId) {
  let host = ''
  try {
    host = new URL(baseUrl).hostname
  } catch {
    // The request handler reports an invalid Base URL.
  }
  if (host === 'openrouter.ai') return 'openrouter'
  if (/^ark\.[a-z\d-]+\.(?:volces\.com|bytepluses\.com)$/.test(host)) return 'ark'
  if (host === 'api.x.ai' || host === 'api.grok.com') return 'grok'
  if (/^dashscope(?:-[a-z]+)?\.aliyuncs\.com$/.test(host) || host.endsWith('.maas.aliyuncs.com'))
    return 'dashscope'
  if (protocol === 'google-generative-ai' || host === 'generativelanguage.googleapis.com')
    return 'gemini'
  return 'compatible'
}

/** These chat models write SVG markup on explicit request. They do not output pixels. */
export const CHAT_IMAGE_MODEL_IDS = ['step-5-preview', 'step-3.7-flash'] as const

/**
 * Mainline models documented to call the image generation tool.
 * Dated snapshots of the same model are included. Subscription sharing cannot use the tool.
 */
export const IMAGE_TOOL_MODEL_IDS = [
  'chat-latest',
  'gpt-5.2',
  'gpt-5.2-pro',
  'gpt-5.4',
  'gpt-5.4-mini',
  'gpt-5.4-pro',
  'gpt-5.5',
  'gpt-5.5-pro',
  'gpt-5.6-cyber',
  'gpt-5.6-luna',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-6-astra',
  'gpt-6-cyber',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.3-astra'
] as const

const DEDICATED_IMAGE_MODEL_ID =
  /image|dall|flux|sdxl|midjourney|seedream|cogview|ideogram|recraft|kolors|stable-diffusion|step-1x|step-2x|nano-banana|riverflow|wan\d[\w.-]*-t2i/i

export type ImageApi = ReturnType<typeof imageProviderApi>
export type ImageRoute = 'native' | 'tool' | 'svg' | 'custom'
export interface ImageCapabilities {
  route: ImageRoute
  edit: 'supported' | 'unsupported' | 'unknown'
  sizes: readonly ImageModelSize[]
  quality: boolean
  mask: boolean
}

const standard: ImageModelSize[] = ['1024x1024', '1536x1024', '1024x1536']
const wide: ImageModelSize[] = ['1536x864', '864x1536']
const large: ImageModelSize[] = ['2048x2048', '2560x1440', '1440x2560', '3840x2160', '2160x3840']

/** UI controls and request routing must agree. Visibility alone does not imply edit support. */
export function imageCapabilities(
  modelId: string,
  api: ImageApi,
  explicitImage = false
): ImageCapabilities {
  const id = modelId.toLowerCase().replace(/^models\//, '')
  const gpt = api === 'compatible' && isGptImageModel(id)
  const tool = api === 'compatible' && isImageToolModel(id)
  const svg = isChatImageModel(id)
  const dedicated = explicitImage || DEDICATED_IMAGE_MODEL_ID.test(id)
  const route = svg ? 'svg' : tool ? 'tool' : dedicated ? 'native' : 'custom'
  const seedream = api === 'ark' && /seedream[-.]?[45]/.test(id)
  const gemini = api === 'gemini' && /^gemini-3[.\d-].*image/.test(id)
  let sizes: ImageModelSize[] = []
  if (svg) sizes = [...standard, ...wide, ...large]
  else if (seedream || gemini) sizes = large
  else if (gpt && /^gpt-image-2(?:$|-|\.[56]-(?:sunburst|flare))/.test(id))
    sizes = [...standard, ...wide, ...large]
  else if (gpt || tool) sizes = standard
  const generationOnly = /^(?:dall-e-3|step-1x|doubao-seedream-3)|-t2i(?:-|$)/.test(id)
  const editable =
    gpt ||
    tool ||
    seedream ||
    /gemini-.*image|step-image-edit|grok-imagine-image|qwen-image-edit|^dall-e-2/.test(id)
  return {
    route,
    edit: generationOnly ? 'unsupported' : editable ? 'supported' : 'unknown',
    sizes,
    quality: gpt || tool,
    mask: gpt
  }
}

export function canOptimizeImagePrompt(
  modelId: string,
  protocol: ProtocolId,
  baseUrl = ''
): boolean {
  // The domestic Step Plan offers both protocols on the same account.
  const compatible =
    protocol === 'openai-completions' ||
    (isChatImageModel(modelId) &&
      imageApiBaseUrl(baseUrl) === 'https://api.stepfun.com/step_plan/v1')
  return (
    compatible &&
    !DEDICATED_IMAGE_MODEL_ID.test(modelId) &&
    !/audio|embedding|rerank|(?:^|-)tts|(?:^|-)asr|realtime|moderation|video/i.test(modelId)
  )
}

export function isChatImageModel(modelId: string): boolean {
  const id = modelId.toLowerCase()
  return CHAT_IMAGE_MODEL_IDS.some((candidate) => candidate === id)
}

export function isImageToolModel(modelId: string): boolean {
  const id = modelId.toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, '')
  return IMAGE_TOOL_MODEL_IDS.some((candidate) => candidate === id)
}

/** Dedicated Images API models must not be sent through Pi's chat agent loop. */
export function isImageGenerationModel(
  model: Pick<ModelDefinition, 'modelId' | 'capabilities'> | null | undefined
): boolean {
  if (!model) return false
  return model.capabilities.image === true || DEDICATED_IMAGE_MODEL_ID.test(model.modelId)
}

/** Models offered on the image page. Chat models that can also generate stay available in chat. */
export function isImageStudioModel(
  model: Pick<ModelDefinition, 'modelId' | 'capabilities' | 'showInImages'> | null | undefined
): boolean {
  if (!model) return false
  return (
    model.showInImages ??
    (isImageGenerationModel(model) ||
      isChatImageModel(model.modelId) ||
      isImageToolModel(model.modelId))
  )
}
