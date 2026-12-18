/**
 * Image model client — single entry point for image generation and editing.
 * The host supplies two ports per call: target resolution and the ChatGPT
 * account-token callback. Nothing here references ProviderService.
 */

import type { ImageModelRequest, ImageModelResult } from '@shared/ipc/api-types'
import type { ProviderAdvancedSettings } from '@shared/providers/advanced-settings'
import type { ProviderProfile } from '@shared/types/domain'
import type { PiModelConfig, PiProviderConfig } from '@shared/types/pi'
import type { ProtocolId } from '@shared/constants/protocols'
import {
  canOptimizeImagePrompt,
  DEFAULT_COMPATIBLE_IMAGE_SIZE,
  imageCapabilities,
  imageProviderApi,
  isChatImageModel,
  isGptImageModel
} from '@shared/models/image-model'
import { imageModelRequestSchema } from '@shared/schemas/domain'
import { IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'
import { imageApiBaseUrl } from '@shared/utils/base-url'
import { NetworkError, NotFoundError, ValidationError } from '../services/errors'
import { log, redactSecretText } from '../services/logger'
import {
  asRecord,
  resolveCredentialForTest,
  setHeaderIfMissing,
  summarizeErrorBody
} from './provider-helpers'
import { fetchProvider } from './provider-network'
import { nativeImageRequest } from './image-provider-api'
import {
  extractChatCompletionText,
  sanitizeGeneratedSvg,
  svgFallbackPrompt
} from './svg-image-fallback'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const IMAGE_REQUEST_MAX_ATTEMPTS = 4
const IMAGE_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const
const MAX_IMAGE_RETRY_AFTER_MS = 15_000

function createImageEditBody(
  input: {
    modelId: string
    prompt: string
    size?: string
    quality?: string
    sourceImage?: { mimeType: string; fileName: string }
  },
  bytes: Uint8Array<ArrayBuffer>,
  gptImage: boolean,
  stepPlan: boolean,
  maskBytes: Uint8Array<ArrayBuffer> | null = null
): FormData {
  const form = new FormData()
  form.set('model', input.modelId)
  form.set('prompt', input.prompt)
  form.set(
    'image',
    new Blob([bytes], { type: input.sourceImage!.mimeType }),
    input.sourceImage!.fileName
  )
  if (maskBytes) form.set('mask', new Blob([maskBytes], { type: 'image/png' }), 'mask.png')
  if (gptImage) {
    if (input.size) form.set('size', input.size)
    if (input.quality) form.set('quality', input.quality)
  } else if (stepPlan) {
    form.set('response_format', 'b64_json')
  }
  if (stepPlan) {
    for (const [key, value] of Object.entries(stepPlanImageDefaults())) {
      form.set(key, String(value))
    }
  }
  return form
}

function isStepPlanImageApi(root: string): boolean {
  try {
    const url = new URL(root)
    return (
      url.hostname.toLowerCase() === 'api.stepfun.com' &&
      url.pathname.replace(/\/+$/, '') === '/step_plan/v1'
    )
  } catch {
    return false
  }
}

function stepPlanImageDefaults(): {
  cfg_scale: number
  steps: number
  seed: number
  text_mode: boolean
} {
  return {
    cfg_scale: 1,
    steps: 8,
    seed: 1,
    text_mode: false
  }
}

function removeHeader(headers: Record<string, string>, name: string): void {
  const key = Object.keys(headers).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase()
  )
  if (key) delete headers[key]
}

function responsesImageBody(input: ImageModelRequest): Record<string, unknown> {
  const tool = {
    model: input.modelId,
    tools: [
      {
        type: 'image_generation',
        ...(input.size ? { size: input.size } : {}),
        ...(input.quality ? { quality: input.quality } : {})
      }
    ],
    tool_choice: { type: 'image_generation' }
  }
  if (!input.sourceImage) return { ...tool, input: input.prompt }
  return {
    ...tool,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: input.prompt },
          {
            type: 'input_image',
            image_url: `data:${input.sourceImage.mimeType};base64,${input.sourceImage.base64}`
          }
        ]
      }
    ]
  }
}

function isRetryableImageFailure(status: number, body: string): boolean {
  if (![429, 500, 502, 503, 504].includes(status)) return false
  if (status !== 429) return true
  return !/(AccountQuotaExceeded|insufficient_quota|quota\s+exceeded|余额不足|配额.*(?:耗尽|超出))/i.test(
    body
  )
}

function imageRetryDelayMs(retryAfter: string | null, attempt: number): number {
  if (retryAfter) {
    const seconds = Number(retryAfter)
    const parsed = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(retryAfter) - Date.now()
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(parsed, MAX_IMAGE_RETRY_AFTER_MS)
    }
  }
  return IMAGE_RETRY_DELAYS_MS[attempt - 1] ?? IMAGE_RETRY_DELAYS_MS.at(-1)!
}

async function waitForImageRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(done, delayMs)
    signal.addEventListener('abort', aborted, { once: true })

    function done(): void {
      signal.removeEventListener('abort', aborted)
      resolve()
    }

    function aborted(): void {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
  })
}

function decodeImageBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new ValidationError('Invalid image data')
  const buffer = Buffer.from(value, 'base64')
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new ValidationError('Image must be between 1 byte and 20 MB')
  }
  return Uint8Array.from(buffer)
}

function imageToolResultItem(payload: unknown): {
  base64: string | null
  url: string | null
  revisedPrompt: string | null
} {
  const output = asRecord(payload)?.output
  if (!Array.isArray(output)) return { base64: null, url: null, revisedPrompt: null }
  for (const entry of output) {
    const item = asRecord(entry)
    if (item?.type !== 'image_generation_call' || typeof item.result !== 'string' || !item.result) {
      continue
    }
    return {
      base64: item.result,
      url: null,
      revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : null
    }
  }
  return { base64: null, url: null, revisedPrompt: null }
}

function imageCancelled(): ValidationError {
  return new ValidationError('Image generation cancelled', { cancelled: true })
}

function bindImageCancellation(controller: AbortController, cancellation?: AbortSignal): () => void {
  if (!cancellation) return () => {}
  const abort = () => controller.abort()
  if (cancellation.aborted) {
    abort()
    return () => {}
  }
  cancellation.addEventListener('abort', abort, { once: true })
  return () => cancellation.removeEventListener('abort', abort)
}

function imageResultItem(payload: unknown): {
  base64: string | null
  url: string | null
  revisedPrompt: string | null
} {
  const first = Array.isArray((payload as { data?: unknown })?.data)
    ? (payload as { data: unknown[] }).data[0]
    : null
  if (!first || typeof first !== 'object') {
    return { base64: null, url: null, revisedPrompt: null }
  }
  const item = first as Record<string, unknown>
  return {
    base64: typeof item.b64_json === 'string' ? item.b64_json : null,
    url: typeof item.url === 'string' ? item.url : null,
    revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : null
  }
}

function detectImageMimeType(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return 'image/png'
}

async function fetchImageResult(
  rawUrl: string,
  signal: AbortSignal,
  proxy: ProviderAdvancedSettings['proxy']
): Promise<{ mimeType: string; base64: string }> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new ValidationError('Image endpoint returned an invalid image URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new ValidationError('Image endpoint returned an unsupported image URL')
  }
  const response = await fetchProvider(url, { signal }, proxy)
  if (!response.ok)
    throw new ValidationError(`Failed to download generated image (HTTP ${response.status})`)
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (declaredLength > MAX_IMAGE_BYTES) throw new ValidationError('Generated image is too large')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new ValidationError('Generated image must be between 1 byte and 20 MB')
  }
  return {
    mimeType: response.headers.get('content-type')?.split(';')[0] || detectImageMimeType(bytes),
    base64: Buffer.from(bytes).toString('base64')
  }
}

function accountImageProvider(providerKey: string): ProviderProfile {
  const now = Date.now()
  return {
    id: providerKey,
    key: providerKey,
    name: 'Codex',
    displayName: 'Codex',
    enabled: true,
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    apiKeyRef: null,
    apiKey: null,
    headers: {},
    authHeader: true,
    timeout: null,
    defaultModelId: null,
    modelCount: 0,
    createdAt: now,
    updatedAt: now
  }
}

/**
 * Target information explicitly passed by the caller, bound to the same
 * configuration snapshot. No ProviderService instance members are accessed.
 */
export type ImageChatTarget = {
  provider: ProviderProfile
  model?: PiModelConfig | undefined
  protocol: ProtocolId
  raw: PiProviderConfig
}

/** One explicitly chosen text model. Never pass the image provider's headers or key. */
async function imageChatCompletion(
  target: ImageChatTarget | null,
  prompt: string,
  operation: 'svg' | 'optimize',
  cancellation?: AbortSignal,
  sourceImage?: ImageModelRequest['sourceImage']
): Promise<string> {
  if (cancellation?.aborted) throw imageCancelled()
  const svg = operation === 'svg'
  if (
    !target?.model ||
    !canOptimizeImagePrompt(target.model.id, target.protocol, target.provider.baseUrl) ||
    (svg && !isChatImageModel(target.model.id))
  ) {
    throw new ValidationError('Select a configured chat model', {
      imageError: IMAGE_ERROR_CODES.wrongMode
    })
  }
  const { provider, model, raw } = target
  const modelId = model.id
  const endpoint = new URL(imageApiBaseUrl(provider.baseUrl))
  if (!['http:', 'https:'].includes(endpoint.protocol))
    throw new ValidationError('Base URL must use HTTP or HTTPS')
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions'
  const apiKey = await resolveCredentialForTest(provider, raw.apiKey, cancellation)
  if (!apiKey && provider.apiKey) {
    throw new ValidationError('No API key resolved for this provider', {
      imageError: IMAGE_ERROR_CODES.missingKey,
      modelId
    })
  }
  const headers: Record<string, string> = { ...provider.headers }
  setHeaderIfMissing(headers, 'Accept', 'application/json')
  removeHeader(headers, 'Content-Type')
  setHeaderIfMissing(headers, 'Content-Type', 'application/json')
  if (apiKey && provider.authHeader)
    setHeaderIfMissing(headers, 'Authorization', `Bearer ${apiKey}`)
  const content = sourceImage
    ? [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: { url: `data:${sourceImage.mimeType};base64,${sourceImage.base64}` }
        }
      ]
    : prompt
  const system = svg
    ? 'You create safe, self-contained SVG illustrations. Return SVG markup only.'
    : 'Write a short visual brief to complement the user’s image prompt. Preserve the requested subject, composition, style, dimensions, and constraints. Add only compatible details for lighting, color, materials, and framing. Reply in the user’s language with only the additional directions, under 120 words. Do not output code or SVG.'
  const controller = new AbortController()
  const unbind = bindImageCancellation(controller, cancellation)
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(provider.timeout ?? 300_000, 300_000)
  )
  try {
    if (controller.signal.aborted) throw imageCancelled()
    const response = await fetchProvider(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId,
          stream: false,
          max_tokens: Math.min(
            raw.modelOverrides?.[modelId]?.maxTokens ?? model.maxTokens ?? Infinity,
            svg ? 32_000 : 2048
          ),
          ...(isChatImageModel(modelId) ? { reasoning_effort: 'low' } : {}),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content }
          ]
        }),
        signal: controller.signal
      },
      provider.advanced?.proxy
    )
    const text = await response.text()
    if (cancellation?.aborted) throw imageCancelled()
    if (!response.ok) {
      throw new ValidationError('Chat request failed', {
        imageError: IMAGE_ERROR_CODES.provider,
        status: response.status,
        detail: summarizeErrorBody(text),
        modelId
      })
    }
    if (text.length > 2_000_000)
      throw new ValidationError('Chat response too large', {
        imageError: IMAGE_ERROR_CODES.tooLarge
      })
    const payload = JSON.parse(text) as unknown
    const choices = asRecord(payload)?.choices
    const reason = Array.isArray(choices) ? asRecord(choices[0])?.finish_reason : null
    if (reason === 'length' || reason === 'max_tokens') {
      throw new ValidationError('Model output truncated', {
        imageError: svg ? IMAGE_ERROR_CODES.truncated : IMAGE_ERROR_CODES.optimizeFailed
      })
    }
    if (reason === 'content_filter')
      throw new ValidationError('Output filtered', { imageError: IMAGE_ERROR_CODES.filtered })
    const generated = extractChatCompletionText(payload, svg)
    if (!generated || (!svg && /<svg\b/i.test(generated))) {
      throw new ValidationError('Missing output', {
        imageError: svg ? IMAGE_ERROR_CODES.invalidSvg : IMAGE_ERROR_CODES.optimizeFailed
      })
    }
    return generated
  } catch (error) {
    if (cancellation?.aborted) throw imageCancelled()
    if (controller.signal.aborted)
      throw new ValidationError('Request timed out', { imageError: IMAGE_ERROR_CODES.timeout })
    if (error instanceof ValidationError) throw error
    throw new ValidationError('Chat request failed', {
      imageError: svg ? IMAGE_ERROR_CODES.svgFailed : IMAGE_ERROR_CODES.optimizeFailed
    })
  } finally {
    clearTimeout(timer)
    unbind()
  }
}

/**
 * The two host-provided dependencies, supplied live on every invocation:
 * target resolution (providerKey + modelId → one configuration snapshot) and
 * the ChatGPT account-token callback (null while none is registered).
 */
export type ImageModelPorts = {
  resolveTarget: (providerKey: string, modelId: string) => Promise<ImageChatTarget | null>
  resolveAccountToken:
    | ((providerKey: string, modelId: string) => Promise<string | null>)
    | null
}

/**
 * Invoke the configured provider's image API without exposing credentials to
 * the renderer.
 */
export async function invokeImageModel(
  raw: unknown,
  ports: ImageModelPorts,
  cancellation?: AbortSignal
): Promise<ImageModelResult> {
  const parsed = imageModelRequestSchema.safeParse(raw)
  if (!parsed.success) {
    if (
      parsed.error.issues.some((issue) => issue.path[0] === 'prompt' && issue.code === 'too_big')
    ) {
      throw new ValidationError('Prompt too long', { imageError: IMAGE_ERROR_CODES.longPrompt })
    }
    throw new ValidationError('Invalid image model request', { issues: parsed.error.issues })
  }
  const input = parsed.data
  if (cancellation?.aborted) throw imageCancelled()
  const gptModel = isGptImageModel(input.modelId)
  const target = await ports.resolveTarget(input.providerKey, input.modelId)
  const configured = target?.provider
  const accountToken =
    configured || !ports.resolveAccountToken
      ? null
      : await ports.resolveAccountToken(input.providerKey, input.modelId)
  if (!configured && !accountToken)
    throw new NotFoundError(`Provider not found: ${input.providerKey}`)
  if (!configured && accountToken && !gptModel) {
    throw new ValidationError(
      'ChatGPT subscription models cannot generate images. Choose an image model from a provider with an API key.'
    )
  }
  const provider = configured ?? accountImageProvider(input.providerKey)
  const protocol = target?.protocol ?? provider.protocol
  const api = imageProviderApi(provider.baseUrl, protocol)
  const caps = imageCapabilities(input.modelId, api)
  const gptImage = caps.mask
  if ((input.mode === 'svg') !== (caps.route === 'svg')) {
    throw new ValidationError('Choose an image model or switch to SVG mode', {
      imageError: IMAGE_ERROR_CODES.wrongMode
    })
  }
  if (input.sourceImage && caps.edit === 'unsupported') {
    throw new ValidationError('This model cannot edit images', {
      imageError: IMAGE_ERROR_CODES.noEdit
    })
  }
  if (
    input.size &&
    caps.sizes.length &&
    !caps.sizes.includes(input.size) &&
    input.size !== DEFAULT_COMPATIBLE_IMAGE_SIZE
  ) {
    throw new ValidationError('Unsupported image size', { imageError: IMAGE_ERROR_CODES.size })
  }
  if (input.quality && !caps.quality) {
    throw new ValidationError('This image model uses its default quality')
  }
  if (input.maskImage && !gptImage) {
    throw new ValidationError('This image model does not support edit masks')
  }

  if (input.mode === 'svg') {
    const [width, height] = (input.size ?? DEFAULT_COMPATIBLE_IMAGE_SIZE)
      .split('x')
      .map(Number) as [number, number]
    const generated = await imageChatCompletion(
      target,
      svgFallbackPrompt(input.prompt, width, height),
      'svg',
      cancellation,
      input.sourceImage
    )
    if (/<svg\b/i.test(generated) && !/<\/svg>/i.test(generated)) {
      throw new ValidationError('Incomplete SVG', { imageError: IMAGE_ERROR_CODES.truncated })
    }
    try {
      const svg = sanitizeGeneratedSvg(generated, width, height)
      return {
        mimeType: 'image/svg+xml',
        base64: Buffer.from(svg, 'utf8').toString('base64'),
        revisedPrompt: null,
        fallbackModelId: input.modelId,
        fallbackKind: 'svg'
      }
    } catch {
      throw new ValidationError('Invalid SVG', { imageError: IMAGE_ERROR_CODES.invalidSvg })
    }
  }

  const apiKey =
    accountToken ?? (await resolveCredentialForTest(provider, target?.raw.apiKey, cancellation))
  if (!apiKey && provider.apiKey) {
    throw new ValidationError(
      'No API key resolved for this provider. Re-enter the key and save.',
      { imageError: IMAGE_ERROR_CODES.missingKey, modelId: input.modelId }
    )
  }

  const root = imageApiBaseUrl(provider.baseUrl)
  if (input.promptModel) {
    const details = await imageChatCompletion(
      await ports.resolveTarget(input.promptModel.providerKey, input.promptModel.modelId),
      input.prompt,
      'optimize',
      cancellation
    )
    if (cancellation?.aborted) throw imageCancelled()
    const combined = input.prompt + '\n\n' + details
    if (combined.length > 8000) {
      throw new ValidationError('Optimized prompt too long', {
        imageError: IMAGE_ERROR_CODES.longPrompt
      })
    }
    input.prompt = combined
  }
  const native = api === 'compatible' ? null : nativeImageRequest(api, input)
  const imageTool = caps.route === 'tool'
  const parseImage = native?.parse ?? (imageTool ? imageToolResultItem : imageResultItem)
  let endpoint: URL
  try {
    endpoint = new URL(root)
    let path = endpoint.pathname.replace(/\/+$/, '')
    if (api === 'openrouter') path = path.replace(/\/images$/, '')
    if (api === 'gemini') path = path.replace(/\/openai$/, '')
    if (api === 'dashscope') path = path.replace(/\/(?:compatible-mode|api)\/v1$/, '')
    const method = imageTool
      ? '/responses'
      : `/images/${input.sourceImage ? 'edits' : 'generations'}`
    endpoint.pathname = path + (native?.path ?? method)
  } catch {
    throw new ValidationError('Base URL must be a valid HTTP(S) URL')
  }
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new ValidationError('Base URL must use HTTP or HTTPS')
  }
  const headers: Record<string, string> = { ...provider.headers }
  setHeaderIfMissing(headers, 'Accept', 'application/json')
  if (apiKey && api === 'gemini') setHeaderIfMissing(headers, 'x-goog-api-key', apiKey)
  else if (apiKey && provider.authHeader)
    setHeaderIfMissing(headers, 'Authorization', `Bearer ${apiKey}`)

  let sourceBytes: Uint8Array<ArrayBuffer> | null = null
  const maskBytes = input.maskImage ? decodeImageBase64(input.maskImage.base64) : null
  if (native || imageTool) {
    setHeaderIfMissing(headers, 'Content-Type', 'application/json')
  } else if (input.sourceImage) {
    sourceBytes = decodeImageBase64(input.sourceImage.base64)
    removeHeader(headers, 'Content-Type')
  } else {
    setHeaderIfMissing(headers, 'Content-Type', 'application/json')
  }

  const stepPlan = !gptImage && isStepPlanImageApi(root)
  const size = input.size ?? (stepPlan ? DEFAULT_COMPATIBLE_IMAGE_SIZE : undefined)
  const controller = new AbortController()
  const unbind = bindImageCancellation(controller, cancellation)
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(provider.timeout ?? 120_000, 300_000)
  )
  try {
    for (let attempt = 1; attempt <= IMAGE_REQUEST_MAX_ATTEMPTS; attempt += 1) {
      if (cancellation?.aborted) throw imageCancelled()
      const body = sourceBytes
        ? createImageEditBody(input, sourceBytes, gptImage, stepPlan, maskBytes)
        : JSON.stringify(
            native?.body ??
              (imageTool
                ? responsesImageBody(input)
                : {
                    model: input.modelId,
                    prompt: input.prompt,
                    ...(size ? { size } : {}),
                    ...(input.quality ? { quality: input.quality } : {}),
                    ...(stepPlan
                      ? { response_format: 'b64_json', ...stepPlanImageDefaults() }
                      : {})
                  })
          )
      const response = await fetchProvider(
        endpoint,
        {
          method: 'POST',
          headers,
          body,
          signal: controller.signal
        },
        provider.advanced?.proxy
      )
      const text = await response.text()
      if (!response.ok) {
        const detail = summarizeErrorBody(text)
        if (
          attempt < IMAGE_REQUEST_MAX_ATTEMPTS &&
          isRetryableImageFailure(response.status, text)
        ) {
          const delayMs = imageRetryDelayMs(response.headers.get('retry-after'), attempt)
          log.provider.warn('image request temporarily unavailable; retrying', {
            status: response.status,
            attempt,
            delayMs
          })
          await waitForImageRetry(delayMs, controller.signal)
          continue
        }
        const attempts = attempt > 1 ? ` after ${attempt} attempts` : ''
        const message = detail
          ? `Image request failed${attempts} (HTTP ${response.status}): ${detail}`
          : `Image request failed${attempts} (HTTP ${response.status})`
        const info = {
          imageError: IMAGE_ERROR_CODES.provider,
          status: response.status,
          detail
        }
        if (isRetryableImageFailure(response.status, text)) throw new NetworkError(message, info)
        throw new ValidationError(message, info)
      }
      if (text.length > 40_000_000)
        throw new ValidationError('Image response is too large', {
          imageError: IMAGE_ERROR_CODES.tooLarge
        })

      let payload: unknown
      try {
        payload = JSON.parse(text)
      } catch {
        throw new ValidationError('Image endpoint returned invalid JSON', {
          imageError: IMAGE_ERROR_CODES.noImage
        })
      }
      const item = parseImage(payload)
      if (item.base64) {
        const bytes = decodeImageBase64(item.base64)
        return {
          mimeType: detectImageMimeType(bytes),
          base64: item.base64,
          revisedPrompt: item.revisedPrompt
        }
      }
      if (!item.url)
        throw new ValidationError('Image endpoint returned no image data', {
          imageError: IMAGE_ERROR_CODES.noImage
        })
      const remote = await fetchImageResult(
        item.url,
        controller.signal,
        provider.advanced?.proxy
      )
      return { ...remote, revisedPrompt: item.revisedPrompt }
    }
    throw new NetworkError('Image request failed after retries')
  } catch (error) {
    if (cancellation?.aborted) throw imageCancelled()
    if ((error as Error).name === 'AbortError')
      throw new ValidationError('Image request timed out', {
        imageError: IMAGE_ERROR_CODES.timeout
      })
    if (error instanceof ValidationError || error instanceof NetworkError) throw error
    throw new ValidationError(
      `Image request failed: ${redactSecretText((error as Error).message)}`,
      { imageError: IMAGE_ERROR_CODES.connection, modelId: input.modelId }
    )
  } finally {
    clearTimeout(timer)
    unbind()
  }
}
