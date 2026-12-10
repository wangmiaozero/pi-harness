import type { VideoSourceImage } from '@shared/video/types'

export const VIDEO_SOURCE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
] as const

type VideoSourceMime = (typeof VIDEO_SOURCE_MIME_TYPES)[number]

/** Kept below the IPC schema limit (28M base64 chars) with headroom. */
export const MAX_VIDEO_SOURCE_BYTES = 20 * 1024 * 1024

function isVideoSourceMime(value: string): value is VideoSourceMime {
  return (VIDEO_SOURCE_MIME_TYPES as readonly string[]).includes(value)
}

export const SOURCE_DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([\s\S]+)$/

/**
 * Rebuild the turn's reference image from the thumbnail it kept, so a resubmit
 * pays for the same picture the user asked with instead of an empty request.
 */
export function sourceImageFromDataUrl(
  dataUrl: string | null | undefined,
  fileName = 'reference'
): VideoSourceImage | null {
  const match = SOURCE_DATA_URL.exec(dataUrl ?? '')
  if (!match) return null
  const base64 = match[2] ?? ''
  if (!base64 || base64.length > MAX_VIDEO_SOURCE_BYTES * 1.4) return null
  return { mimeType: match[1] as VideoSourceMime, base64, fileName }
}

export function readVideoSourceImage(file: File): Promise<VideoSourceImage> {
  if (!isVideoSourceMime(file.type)) return Promise.reject(new Error('models.imageUnsupportedType'))
  if (file.size > MAX_VIDEO_SOURCE_BYTES) return Promise.reject(new Error('models.imageTooLarge'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result)
      const separator = dataUrl.indexOf(',')
      if (separator < 0) {
        reject(new Error('models.imageUnsupportedType'))
        return
      }
      resolve({
        mimeType: file.type as VideoSourceMime,
        base64: dataUrl.slice(separator + 1),
        fileName: file.name.slice(0, 255)
      })
    }
    reader.onerror = () => reject(reader.error ?? new Error('models.imageUnsupportedType'))
    reader.readAsDataURL(file)
  })
}
