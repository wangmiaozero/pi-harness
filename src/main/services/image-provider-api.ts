import type { ImageModelRequest } from '@shared/ipc/api-types'
import { imageCapabilities, type imageProviderApi } from '@shared/models/image-model'

type ImageApi = Exclude<ReturnType<typeof imageProviderApi>, 'compatible'>

interface ImageItem {
  base64: string | null
  url: string | null
  revisedPrompt: string | null
}

export function nativeImageRequest(
  api: ImageApi,
  input: ImageModelRequest
): {
  path: string
  body: object
  parse?: (payload: unknown) => ImageItem
} {
  const { modelId, prompt, sourceImage } = input
  const common = { model: modelId, prompt }
  const size =
    input.size && imageCapabilities(modelId, api).sizes.includes(input.size)
      ? input.size
      : undefined
  const sourceUrl = sourceImage && `data:${sourceImage.mimeType};base64,${sourceImage.base64}`
  switch (api) {
    case 'openrouter':
      return {
        path: '/images',
        body: {
          ...common,
          ...(sourceUrl
            ? { input_references: [{ type: 'image_url', image_url: { url: sourceUrl } }] }
            : {})
        }
      }
    case 'ark':
      return {
        path: '/images/generations',
        body: {
          ...common,
          response_format: 'b64_json',
          ...(size ? { size } : {}),
          ...(sourceUrl ? { image: sourceUrl } : {})
        }
      }
    case 'grok':
      return {
        path: sourceUrl ? '/images/edits' : '/images/generations',
        body: {
          ...common,
          ...(sourceUrl ? { image: { type: 'image_url', url: sourceUrl } } : {})
        }
      }
    case 'dashscope':
      return {
        path: '/api/v1/services/aigc/multimodal-generation/generation',
        parse: dashscopeImageResult,
        body: {
          model: modelId,
          input: {
            messages: [
              {
                role: 'user',
                content: [...(sourceUrl ? [{ image: sourceUrl }] : []), { text: prompt }]
              }
            ]
          }
        }
      }
    case 'gemini':
      return {
        path: `/models/${encodeURIComponent(modelId.replace(/^models\//, ''))}:generateContent`,
        parse: geminiImageResult,
        body: {
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                ...(sourceImage
                  ? [{ inlineData: { mimeType: sourceImage.mimeType, data: sourceImage.base64 } }]
                  : [])
              ]
            }
          ],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
            ...(size ? { imageConfig: geminiImageConfig(size) } : {})
          }
        }
      }
  }
}

function geminiImageConfig(size: string) {
  const [width, height] = size.split('x').map(Number) as [number, number]
  return {
    aspectRatio: width === height ? '1:1' : width > height ? '16:9' : '9:16',
    imageSize: Math.max(width, height) === 3840 ? '4K' : '2K'
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

function dashscopeImageResult(payload: unknown): ImageItem {
  const choices = record(record(payload)?.output)?.choices
  for (const choice of Array.isArray(choices) ? choices : []) {
    const content = record(record(choice)?.message)?.content
    for (const part of Array.isArray(content) ? content : []) {
      const url = record(part)?.image
      if (typeof url === 'string' && url) return { base64: null, url, revisedPrompt: null }
    }
  }
  return { base64: null, url: null, revisedPrompt: null }
}

function geminiImageResult(payload: unknown): ImageItem {
  const candidates = record(payload)?.candidates
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const parts = record(record(candidate)?.content)?.parts
    for (const part of Array.isArray(parts) ? parts : []) {
      const item = record(part)
      const inline = record(item?.inlineData ?? item?.inline_data)
      const mimeType = inline?.mimeType ?? inline?.mime_type
      if (item?.thought || typeof mimeType !== 'string' || !mimeType.startsWith('image/')) continue
      if (typeof inline?.data === 'string' && inline.data) {
        return { base64: inline.data, url: null, revisedPrompt: null }
      }
    }
  }
  return { base64: null, url: null, revisedPrompt: null }
}
