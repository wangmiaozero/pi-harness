/**
 * MediaProjectService — the project folders the media pages may write into.
 *
 * The list is entirely separate from Home's imported projects: chat models and
 * image/video generation have different folder needs, so a folder imported for
 * chat is not a media destination and removing one here never touches Home.
 * Folders are added on the media pages and kept in `media-projects.json`. This
 * is the only project allowlist `ImageOutputService` and `VideoService` read.
 */

import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { FileAccessService } from '../../files/file-access-service'
import { ValidationError } from '../errors'
import type { JsonStore } from '../storage'

export const MAX_MEDIA_PROJECT_ROOT = 4_096
export const MAX_MEDIA_PROJECTS = 100

interface MediaProjectsState {
  roots: string[]
}

export class MediaProjectService {
  private roots: string[] = []
  /** Bumped on every change, so the media panel notices without polling. */
  private revision = 0

  constructor(
    private readonly store: JsonStore<MediaProjectsState>,
    private readonly access: Pick<FileAccessService, 'assertAllowed'>
  ) {}

  /** Read the persisted list once at startup; a corrupt file yields an empty list. */
  async load(): Promise<string[]> {
    const state = await this.store.read().catch(() => ({ roots: [] as string[] }) as MediaProjectsState)
    this.roots = normalizeRoots(state.roots)
    this.revision++
    return this.listProjectRoots()
  }

  /** Synchronous so output services can resolve a destination without awaiting. */
  listProjectRoots(): string[] {
    return [...this.roots]
  }

  /** Changes whenever the media folder list does; stable while it does not. */
  listRevision(): number {
    return this.revision
  }

  /**
   * A native folder picker already granted the root; this only checks that the
   * grant is real and records the folder as a media project.
   */
  async add(rawRoot: unknown): Promise<string[]> {
    const root = normalizeRootInput(rawRoot)
    const resolved = await this.access.assertAllowed(root, { mustExist: true }).catch(() => {
      throw new ValidationError('The selected media project folder is not accessible')
    })
    const info = await fs.stat(resolved).catch(() => null)
    if (!info?.isDirectory())
      throw new ValidationError('The selected media project path is not a folder')
    this.roots = normalizeRoots([resolved, ...this.roots]).slice(0, MAX_MEDIA_PROJECTS)
    await this.persist()
    return this.listProjectRoots()
  }

  /** Removes a folder from the media list only; Home's imported projects are untouched. */
  async remove(rawRoot: unknown): Promise<string[]> {
    const root = normalizeRootInput(rawRoot)
    const resolved = await fs.realpath(root).catch(() => path.resolve(root))
    this.roots = this.roots.filter((entry) => !samePath(entry, resolved) && !samePath(entry, root))
    await this.persist()
    return this.listProjectRoots()
  }

  private async persist(): Promise<void> {
    await this.store.write({ roots: this.roots })
    this.revision++
  }
}

function normalizeRootInput(raw: unknown): string {
  const root = typeof raw === 'string' ? raw.trim() : ''
  if (!root) throw new ValidationError('A media project needs a folder')
  if (root.length > MAX_MEDIA_PROJECT_ROOT || root.includes('\0'))
    throw new ValidationError('Invalid media project folder')
  if (!path.isAbsolute(root) && !root.startsWith('~'))
    throw new ValidationError('A media project must be an absolute folder path')
  return root.startsWith('~') ? path.join(homedir(), root.slice(1)) : root
}

function normalizeRoots(roots: unknown): string[] {
  if (!Array.isArray(roots)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const root of roots) {
    if (typeof root !== 'string') continue
    const trimmed = root.trim()
    if (!trimmed || trimmed.length > MAX_MEDIA_PROJECT_ROOT || trimmed.includes('\0')) continue
    const key = samePathKey(trimmed)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

function samePathKey(value: string): string {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function samePath(left: string, right: string): boolean {
  return samePathKey(left) === samePathKey(right)
}
