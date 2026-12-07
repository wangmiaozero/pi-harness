/**
 * Where a generated media file is written.
 *
 * `session` = the default media folder from Settings > Paths (or the default
 * workspace). `project` = the project folder the user picked on the media page.
 */
export type MediaOutputScope = 'session' | 'project'

export interface MediaOutputChoice {
  scope: MediaOutputScope
  /** Absolute project root; only meaningful for scope `project`. */
  projectRoot: string | null
  /** Display name shown in the selector. */
  label: string
}

export interface ImageSaveRequest {
  scope: MediaOutputScope
  projectRoot?: string
  mimeType: string
  base64: string
  name: string
}

export interface SavedMediaFile {
  path: string
  bytes: number
}
