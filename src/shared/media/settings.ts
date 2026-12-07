import type { MediaSettings } from '../ipc/api-types'

export const MAX_MEDIA_FOLDER_LENGTH = 512

export const DEFAULT_MEDIA_SETTINGS: MediaSettings = { videoFolder: '', imageFolder: '' }

/**
 * Media output locations live in Pi-Harness's own settings file. A blank value
 * means "use the open workspace", so an old settings file keeps working.
 */
export function normalizeMediaSettings(value: unknown): MediaSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return { ...DEFAULT_MEDIA_SETTINGS }
  const record = value as Record<string, unknown>
  return {
    videoFolder: normalizeFolder(record.videoFolder),
    imageFolder: normalizeFolder(record.imageFolder)
  }
}

function normalizeFolder(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const folder = raw.trim().slice(0, MAX_MEDIA_FOLDER_LENGTH)
  if (!folder || folder.includes('\0')) return ''
  return folder
}
