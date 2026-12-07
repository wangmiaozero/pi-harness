import {
  PROMPT_STUDIO_IMAGE_MIME_TYPES,
  type PromptStudioImage,
  type PromptStudioImageMime
} from '@shared/prompt-studio/types'

/** Everything the provider accepts for a reference image. */
export const PROMPT_IMAGE_ACCEPT = PROMPT_STUDIO_IMAGE_MIME_TYPES.join(',')

/** Matches the IPC schema limit; a larger file is rejected before encoding. */
export const MAX_PROMPT_IMAGE_BYTES = 10 * 1024 * 1024

/** Long-edge cap: providers read this fine and the token cost stays sane. */
const MAX_IMAGE_EDGE = 2048

function isPromptImageMime(value: string): value is PromptStudioImageMime {
  return (PROMPT_STUDIO_IMAGE_MIME_TYPES as readonly string[]).includes(value)
}

/**
 * Re-encode an oversized photo before it leaves the renderer. The IPC schema,
 * the provider and the token budget all prefer a bounded image, and this is the
 * only place with a canvas.
 */
async function shrink(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const edge = Math.max(bitmap.width, bitmap.height)
  if (edge <= MAX_IMAGE_EDGE) {
    bitmap.close()
    return blob
  }
  try {
    const scale = MAX_IMAGE_EDGE / edge
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return blob
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const encoded = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, 0.92)
    )
    return encoded ?? blob
  } finally {
    bitmap.close()
  }
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('promptStudio.imageReadFailed'))
    reader.readAsDataURL(blob)
  })
}

/** Thrown messages are i18n keys; the view translates them. */
export async function readPromptImage(file: File): Promise<PromptStudioImage> {
  if (!isPromptImageMime(file.type)) throw new Error('promptStudio.imageTypeUnsupported')
  if (file.size > MAX_PROMPT_IMAGE_BYTES) throw new Error('promptStudio.imageTooLarge')
  const bounded = await shrink(file)
  const mimeType = isPromptImageMime(bounded.type) ? bounded.type : file.type
  if (!isPromptImageMime(mimeType)) throw new Error('promptStudio.imageTypeUnsupported')
  const dataUrl = await readDataUrl(bounded)
  const separator = dataUrl.indexOf(',')
  if (separator < 0) throw new Error('promptStudio.imageReadFailed')
  return { data: dataUrl.slice(separator + 1), mimeType }
}

/** Thumbnail source for the composer. */
export function promptImageUrl(image: PromptStudioImage): string {
  return `data:${image.mimeType};base64,${image.data}`
}
