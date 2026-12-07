/**
 * MediaProjectService — the project folders the media pages may write into.
 *
 * Two sources, both resolved by Main:
 *  - the projects Home has open (every project root of an indexed chat session),
 *    so importing a project there is enough to generate into `./generate/...`;
 *  - a list the media pages add on their own, kept in `media-projects.json`.
 * Removal only ever hides a folder from the media list; it never touches Home's
 * imported projects. This is the only project allowlist `ImageOutputService`
 * and `VideoService` read.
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
  /** Home project roots the user hid from the media list. */
  hidden?: string[]
}

export class MediaProjectService {
  private roots: string[] = []
  private hidden: string[] = []
  /** Revision of the Home grant list the last lookup reported. */
  private homeRevision = -1

  constructor(
    private readonly store: JsonStore<MediaProjectsState>,
    private readonly access: Pick<FileAccessService, 'assertAllowed'>,
    /**
     * Home's imported project roots plus the revision of the file they come
     * from, so a newly imported project is noticed without an explicit reload.
     */
    private readonly homeProjects: () => { roots: string[]; revision: number } = () => ({
      roots: [],
      revision: 0
    })
  ) {}

  /** Read the persisted list once at startup; a corrupt file yields an empty list. */
  async load(): Promise<string[]> {
    const state = await this.store.read().catch(() => ({ roots: [] as string[] }) as MediaProjectsState)
    this.roots = normalizeRoots(state.roots)
    this.hidden = normalizeRoots(state.hidden)
    return this.listProjectRoots()
  }

  /**
   * Synchronous so output services can resolve a destination without awaiting.
   * Home's imported projects come first, then folders added on the media page.
   */
  listProjectRoots(): string[] {
    const hiddenKeys = new Set(this.hidden.map(samePathKey))
    const result: string[] = []
    const seen = new Set<string>()
    for (const root of [...this.readHomeProjects(), ...this.roots]) {
      const key = samePathKey(root)
      if (!key || seen.has(key)) continue
      seen.add(key)
      // A folder added on the media page stays listed even if it was hidden
      // before; only Home-derived entries can be filtered out.
      if (hiddenKeys.has(key) && !this.roots.some((entry) => samePathKey(entry) === key)) continue
      result.push(root)
    }
    return result
  }

  /**
   * Reports whether the project list changed since the last lookup, without
   * waiting for a disk read: true once the grant file was rewritten.
   */
  peekHomeRevision(): number {
    try {
      return this.homeProjects().revision
    } catch {
      return this.homeRevision
    }
  }

  private readHomeProjects(): string[] {
    try {
      const home = this.homeProjects()
      this.homeRevision = home.revision
      return home.roots.filter((root) => typeof root === 'string' && root)
    } catch {
      return []
    }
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
    // Adding a Home project back clears a previous media-page removal.
    this.hidden = this.hidden.filter((entry) => samePathKey(entry) !== samePathKey(resolved))
    await this.persist()
    return this.listProjectRoots()
  }

  /**
   * Hides a folder from the media list. Home's imported projects are untouched:
   * a listed Home project is only remembered as hidden, never removed from Home.
   */
  async remove(rawRoot: unknown): Promise<string[]> {
    const root = normalizeRootInput(rawRoot)
    const resolved = await fs.realpath(root).catch(() => path.resolve(root))
    this.roots = this.roots.filter((entry) => !samePath(entry, resolved) && !samePath(entry, root))
    const fromHome = this.readHomeProjects().some((entry) => samePath(entry, resolved))
    this.hidden = fromHome
      ? normalizeRoots([resolved, ...this.hidden])
      : this.hidden.filter((entry) => !samePath(entry, resolved))
    await this.persist()
    return this.listProjectRoots()
  }

  private async persist(): Promise<void> {
    await this.store.write({
      roots: this.roots,
      ...(this.hidden.length ? { hidden: this.hidden } : {})
    })
  }
}

/**
 * The Home project folders a media destination may use.
 *
 * Home keeps its imported projects in the renderer, but every import already
 * granted the folder to Main, so Main's grant file lists them. The reader is
 * synchronous: it reports what it knows and refreshes behind the caller, and
 * `revision` changes as soon as that file is rewritten, so the media panel can
 * notice an import without waiting on a disk read.
 */
export function createProjectRootReader(options: {
  grantsFile: string
  readGrants: () => Promise<{ roots: string[] }>
  defaultWorkspaceRoots: () => Promise<string[]>
}): () => { roots: string[]; revision: number } {
  let published: { roots: string[]; revision: number } = { roots: [], revision: 0 }
  let loading = false
  let seenStamp = ''
  const stamp = async (): Promise<string> => {
    const info = await fs.stat(options.grantsFile).catch(() => null)
    return info ? `${info.mtimeMs}:${info.size}` : ''
  }
  const refresh = async (): Promise<void> => {
    const current = await stamp()
    const [state, defaults] = await Promise.all([
      options.readGrants().catch(() => ({ roots: [] as string[] })),
      options.defaultWorkspaceRoots().catch(() => [] as string[])
    ])
    const roots = projectRootsFrom(state.roots, defaults)
    const changed =
      current !== seenStamp ||
      roots.length !== published.roots.length ||
      roots.some((root, index) => root !== published.roots[index])
    seenStamp = current
    if (changed) published = { roots, revision: published.revision + 1 }
    else published = { roots, revision: published.revision }
  }
  void refresh().catch(() => undefined)
  return () => {
    if (!loading) {
      loading = true
      void refresh().finally(() => {
        loading = false
      })
    }
    return { roots: [...published.roots], revision: published.revision }
  }
}

/** Absolute project folders, de-duplicated, without the managed scratch workspace. */
function projectRootsFrom(roots: unknown, defaultWorkspaceRoots: string[]): string[] {
  const defaults = new Set(defaultWorkspaceRoots.filter(Boolean).map(samePathKey))
  const result: string[] = []
  const seen = new Set<string>()
  for (const value of Array.isArray(roots) ? roots : []) {
    if (typeof value !== 'string') continue
    const root = value.trim()
    if (!root || root.length > MAX_MEDIA_PROJECT_ROOT || root.includes('\0')) continue
    if (!path.isAbsolute(root)) continue
    const key = samePathKey(root)
    // The managed scratch workspace is a session destination, not a project.
    if (!key || seen.has(key) || defaults.has(key)) continue
    seen.add(key)
    result.push(root)
  }
  return result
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
