/**
 * ImageOutputService — writes a generated image to the destination the media
 * page asked for.
 *
 * The renderer only names a scope (`session` / `project`). The directory is
 * resolved here: `session` uses the configured media folder (or the app's own
 * `generate/image` folder next to its user data), `project` writes into the
 * folder of a media project Main already knows, so a crafted IPC payload cannot
 * turn a save into an arbitrary file write. A session save never borrows the
 * project Home has open.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { AppSettings } from '@shared/ipc/api-types'
import type { MediaOutputScope } from '@shared/media/output'
import type { FileAccessService } from '../../files/file-access-service'
import type { JsonStore } from '../storage'
import { ValidationError } from '../errors'
import { GENERATED_MEDIA_DIRECTORY } from '../video/video-service'
import { userDataDir } from '../app-paths'
import { imageFileExtension, normalizeImageMimeType, sniffImageMimeType } from './image-mime'

const MAX_IMAGE_BYTES = 64 * 1024 * 1024

export interface ImageOutputOptions {
  settings: JsonStore<AppSettings>
  access: FileAccessService
  projects: { listProjectRoots: () => string[] }
  /** App profile folder; media destinations are resolved against it. */
  userData?: string
}

export interface ImageOutputRequest {
  scope: MediaOutputScope
  /** Required for `project`; ignored for `session`. */
  projectRoot?: string
  mimeType: string
  base64: string
  /** File name stem chosen by the caller; sanitized before use. */
  name: string
}

export class ImageOutputService {
  constructor(private readonly options: ImageOutputOptions) {}

  async save(raw: unknown): Promise<{ path: string; bytes: number }> {
    const input = normalizeRequest(raw)
    const bytes = Buffer.from(input.base64, 'base64')
    if (!bytes.byteLength) throw new ValidationError('The image is empty')
    if (bytes.byteLength > MAX_IMAGE_BYTES)
      throw new ValidationError('The image is larger than 64 MB')

    const directory = await this.resolveDirectory(input)
    // A provider may have declared `application/octet-stream`; fall back to the
    // type the bytes themselves name before refusing the save. A declared image
    // type this writer cannot store (an SVG, for one) is still rejected.
    const declared = normalizeImageMimeType(input.mimeType)
    const unstoreableImageType = !declared && input.mimeType.trim().toLowerCase().startsWith('image/')
    const mimeType = declared ?? (unstoreableImageType ? null : sniffImageMimeType(bytes))
    const extension = mimeType ? imageFileExtension(mimeType) : null
    if (!mimeType || !extension) throw new ValidationError('Unsupported image type')
    const fileName = `${sanitizeName(input.name)}.${extension}`
    // Never overwrite an earlier result: media is generated, not edited in place.
    const unique = await availableName(directory, fileName)
    const tmp = path.join(directory, `.${randomUUID()}.tmp`)
    await fs.writeFile(tmp, bytes, { mode: 0o600 })
    await fs.rename(tmp, unique)
    return { path: unique, bytes: bytes.byteLength }
  }

  private async resolveDirectory(input: ImageOutputRequest): Promise<string> {
    if (input.scope === 'project')
      return this.resolveProjectDirectory(input.projectRoot as string)
    const settings = await this.options.settings.read()
    const configured = (settings.media?.imageFolder ?? '').trim()
    const appRoot = this.options.userData?.trim() || userDataDir()
    let directory: string
    if (!configured) {
      // A plain session belongs to the app profile, not to whichever project
      // Home has open: `<userData>/generate/image`.
      directory = path.join(appRoot, GENERATED_MEDIA_DIRECTORY, 'image')
    } else {
      const expanded = configured.startsWith('~')
        ? path.join(homedir(), configured.slice(1))
        : configured
      if (path.isAbsolute(expanded)) directory = expanded
      else directory = path.join(appRoot, expanded)
    }
    const allowed = await this.options.access.assertMediaWritable(directory)
    await fs.mkdir(allowed, { recursive: true })
    return allowed
  }

  private async resolveProjectDirectory(projectRoot: string): Promise<string> {
    let root: string
    try {
      root = await fs.realpath(projectRoot)
    } catch {
      throw new ValidationError('The selected project folder no longer exists')
    }
    // The app profile itself is a reserved destination: `session` scope writes
    // there, so it must never be writable through the project scope.
    const appRoot = this.options.userData?.trim() || userDataDir()
    if (isWithin(resolveReal(root), resolveReal(appRoot)))
      throw new ValidationError('The app profile folder cannot be used as a media project')
    const known = this.options.projects.listProjectRoots()
    if (!known.some((candidate) => samePath(candidate, root) || samePath(candidate, projectRoot)))
      throw new ValidationError('Images can only be saved into a known project folder')
    const directory = path.join(root, GENERATED_MEDIA_DIRECTORY, 'image')
    const allowed = await this.options.access.assertMediaWritable(directory)
    await fs.mkdir(allowed, { recursive: true })
    return allowed
  }
}

function normalizeRequest(raw: unknown): ImageOutputRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new ValidationError('Invalid image output request')
  const record = raw as Record<string, unknown>
  const scope = record.scope
  if (scope !== 'session' && scope !== 'project')
    throw new ValidationError('Invalid image output scope')
  const mimeType = typeof record.mimeType === 'string' ? record.mimeType : ''
  if (!mimeType) throw new ValidationError('Unsupported image type')
  const base64 = typeof record.base64 === 'string' ? record.base64 : ''
  if (!base64) throw new ValidationError('The image payload is missing')
  const name = typeof record.name === 'string' ? record.name : ''
  if (scope === 'project') {
    const projectRoot = typeof record.projectRoot === 'string' ? record.projectRoot.trim() : ''
    if (!projectRoot) throw new ValidationError('A project output needs a project root')
    if (projectRoot.length > 4_096 || projectRoot.includes('\0'))
      throw new ValidationError('Invalid project root')
    return { scope, projectRoot, mimeType, base64, name }
  }
  if (record.projectRoot !== undefined)
    throw new ValidationError('A session output must not name a project root')
  return { scope, mimeType, base64, name }
}

function sanitizeName(value: string): string {
  const cleaned = value
    .replace(/[^\w.-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
  return cleaned || `image-${Date.now()}`
}

async function availableName(directory: string, fileName: string): Promise<string> {
  const extension = path.extname(fileName)
  const stem = fileName.slice(0, fileName.length - extension.length)
  for (let index = 0; index < 1_000; index += 1) {
    const candidate = path.join(directory, index === 0 ? fileName : `${stem}-${index}${extension}`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  return path.join(directory, `${stem}-${randomUUID()}${extension}`)
}

function samePath(left: string, right: string): boolean {
  return resolveReal(left) === resolveReal(right)
}

function resolveReal(value: string, depth = 0): string {
  let next = path.resolve(value)
  try {
    next = realpathSync(next)
  } catch {
    // A missing leaf keeps its parent's real location (the parent may be a link).
    if (depth < 8 && path.dirname(next) !== next) {
      next = path.join(resolveReal(path.dirname(next), depth + 1), path.basename(next))
    }
  }
  return process.platform === 'win32' ? next.toLowerCase() : next
}

function isWithin(target: string, root: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`)
}
