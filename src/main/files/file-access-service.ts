/**
 * Allowed-roots gate for every file / git / upload path.
 * Session cwds, project roots, and explicitly chosen directories only.
 */

import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { PathDeniedError } from '../services/errors'
import { isPathWithinRoots } from '@shared/workspace/path-security'
import { toSlashPath } from '@shared/workspace/paths'
import { isWorkspacePathWritable } from '@shared/workspace/workspace-permission'
import type { SessionInfo, WorkspaceFolder } from '@shared/types/workspace'
import type { JsonStore } from '../services/storage'

export interface AuthorizedRootsState {
  roots: string[]
}

export class FileAccessService {
  private additionalRoots = new Set<string>()
  private mediaRoots = new Set<string>()
  private activeRoot: string | null = null
  private workspaceFolders: Array<Pick<WorkspaceFolder, 'resolvedPath' | 'readonly' | 'exists'>> =
    []
  private cache: { roots: Set<string>; realRoots: Set<string> | null; expiresAt: number } | null =
    null
  private listSessions: () => Promise<SessionInfo[]> = async () => []
  private rootsLoad: Promise<Set<string>> | null = null
  private rootsRevision = 0

  constructor(private readonly authorizedRootsStore?: JsonStore<AuthorizedRootsState>) {}

  attachSessionLister(listSessions: () => Promise<SessionInfo[]>): void {
    this.listSessions = listSessions
    this.invalidate()
  }

  allowRoot(root: string): void {
    if (!root) return
    const normalized = toSlashPath(root)
    this.additionalRoots.add(normalized)
    if (this.cache) {
      this.cache.roots.add(normalized)
      this.cache.realRoots = null
    }
  }

  /**
   * An app-owned destination (the generated-media folders and a folder the user
   * named in Settings > Paths) is writable for its own services and is not a
   * grant the renderer can reuse for arbitrary file access.
   */
  allowMediaRoot(root: string): void {
    if (!root) return
    this.mediaRoots.add(toSlashPath(root))
  }

  setWorkspaceFolders(
    folders: Array<Pick<WorkspaceFolder, 'resolvedPath' | 'readonly' | 'exists'>>
  ): void {
    this.workspaceFolders = folders.filter((folder) => folder.resolvedPath)
    for (const folder of this.workspaceFolders) {
      if (folder.exists !== false) this.allowRoot(folder.resolvedPath)
    }
    this.invalidate()
  }

  getWorkspaceFolders(): Array<Pick<WorkspaceFolder, 'resolvedPath' | 'readonly' | 'exists'>> {
    return this.workspaceFolders
  }

  /** Persist roots selected by a native gesture or an explicit task using a Main-indexed cwd. */
  async authorizeRoot(root: string): Promise<string> {
    const resolved = await this.assertDirectory(root)
    this.allowRoot(resolved)
    this.activeRoot = resolved
    if (this.authorizedRootsStore) {
      const current = await this.authorizedRootsStore.read()
      const roots = [...new Set([...current.roots, resolved])]
      await this.authorizedRootsStore.write({ roots })
    }
    return resolved
  }

  /** Restore is read-only with respect to grants: it cannot create a new permission. */
  async restoreRoot(root: string): Promise<string> {
    const resolved = await this.assertAllowed(root, { mustExist: true })
    this.activeRoot = await this.assertDirectory(resolved)
    return this.activeRoot
  }

  getActiveRoot(): string | null {
    return this.activeRoot
  }

  invalidate(): void {
    this.cache = null
    this.rootsLoad = null
    this.rootsRevision++
  }

  async getAllowedRoots(): Promise<Set<string>> {
    const now = Date.now()
    if (this.cache && this.cache.expiresAt > now) return this.cache.roots
    if (this.rootsLoad) return this.rootsLoad

    const request = this.loadAllowedRoots(this.rootsRevision, now).finally(() => {
      if (this.rootsLoad === request) this.rootsLoad = null
    })
    this.rootsLoad = request
    return request
  }

  private async loadAllowedRoots(revision: number, now: number): Promise<Set<string>> {
    const roots = new Set<string>()
    const sessions = await this.listSessions()
    for (const session of sessions) {
      if (session.cwd) roots.add(toSlashPath(session.cwd))
      if (session.projectRoot) roots.add(toSlashPath(session.projectRoot))
    }

    try {
      for (const name of await readdir(homedir())) {
        if (/^pi-cwd-\d{8}$/.test(name)) {
          roots.add(toSlashPath(path.join(homedir(), name)))
        }
      }
    } catch {
      /* home unreadable */
    }

    if (this.authorizedRootsStore) {
      const persisted = await this.authorizedRootsStore.read()
      for (const root of persisted.roots) {
        if (typeof root === 'string' && root) roots.add(toSlashPath(root))
      }
    }
    // A workspace may be granted while disk/session reads are in flight.
    // Publish only the current scan, including every Main-issued grant.
    if (revision !== this.rootsRevision) return this.getAllowedRoots()
    for (const root of this.additionalRoots) roots.add(root)
    this.cache = { roots, realRoots: null, expiresAt: now + 5_000 }
    return roots
  }

  async assertAllowed(target: string, options: { mustExist?: boolean } = {}): Promise<string> {
    const roots = await this.getAllowedRoots()
    const lexicallyAllowed = isPathWithinRoots(target, roots)
    let realRoots: Set<string> | null = null
    let realTarget: string | null = null
    if (!lexicallyAllowed) {
      realRoots = await this.getRealRoots(roots)
      if (options.mustExist) {
        try {
          realTarget = await realpath(target)
        } catch {
          throw new PathDeniedError('Path does not exist or cannot be resolved', {
            target,
            reason: 'not-found'
          })
        }
      }
      if (!isPathWithinRoots(realTarget ?? target, realRoots)) {
        throw new PathDeniedError('Path is outside the allowed workspace roots', { target })
      }
    }
    if (!options.mustExist) return target

    if (!realTarget) {
      try {
        realTarget = await realpath(target)
      } catch {
        throw new PathDeniedError('Path does not exist or cannot be resolved', {
          target,
          reason: 'not-found'
        })
      }
    }
    realRoots ??= await this.getRealRoots(roots)
    if (!isPathWithinRoots(realTarget, realRoots)) {
      throw new PathDeniedError('Resolved path escapes the allowed workspace roots', { target })
    }
    return realTarget
  }

  async assertWritable(target: string, options: { mustExist?: boolean } = {}): Promise<string> {
    const allowed = await this.assertAllowed(target, options)
    return this.assertWritableInFolders(target, this.workspaceFolders, allowed)
  }

  /**
   * Generated media is written by Main into a destination it resolved itself:
   * a registered media project or a folder registered as a media root. The
   * caller never supplies the path, so this is not a general write grant.
   */
  async assertMediaWritable(target: string): Promise<string> {
    const roots = [...(await this.mediaRootCandidates())]
    if (!isPathWithinRoots(target, roots))
      throw new PathDeniedError('Generated media may only be written into a media folder', {
        target
      })
    const canonical = await resolveWithMissingParents(target)
    // Compare against both the lexical and the resolved root: a media root may
    // not exist yet, and a real path may differ by case, separators or a link.
    const comparable = new Set(roots.map((root) => toSlashPath(root)))
    for (const root of roots) {
      const real = await resolveWithMissingParents(root).catch(() => null)
      if (real) comparable.add(toSlashPath(real))
    }
    if (!isPathWithinRoots(toSlashPath(canonical), comparable))
      throw new PathDeniedError('The media destination escapes its media folder', { target })
    return canonical
  }

  /** Media roots, media projects, workspace folders and explicit grants. */
  private async mediaRootCandidates(): Promise<Set<string>> {
    const roots = new Set(this.mediaRoots)
    for (const folder of this.workspaceFolders)
      if (folder.resolvedPath) roots.add(toSlashPath(folder.resolvedPath))
    for (const root of await this.getAllowedRoots()) roots.add(root)
    return roots
  }

  /**
   * Project MCP and instruction files are edited for the open session, which
   * may not be the active workspace folder yet.
   */
  async assertWritableForProjectSettings(
    target: string,
    options: { mustExist?: boolean } = {}
  ): Promise<string> {
    try {
      return await this.assertWritable(target, options)
    } catch (error) {
      if (!(error instanceof PathDeniedError)) throw error
      return this.assertWritableForGit(target, options)
    }
  }

  /**
   * Git writes are workspace-wide: the Git page lists every project known to
   * the app, not only the active session's folders. Committing or stashing in
   * any of those projects is allowed even when its session is not active.
   * Anything else keeps the strict session-scoped rule above.
   */
  async assertWritableForGit(
    target: string,
    options: { mustExist?: boolean } = {}
  ): Promise<string> {
    const allowed = await this.assertAllowed(target, options)
    if (
      isWorkspacePathWritable(allowed, this.workspaceFolders) ||
      isWorkspacePathWritable(target, this.workspaceFolders)
    ) {
      return allowed
    }
    const sessions = await this.listSessions()
    const projectRoots = sessions
      .map((session) => session.projectRoot || session.cwd)
      .filter((root): root is string => Boolean(root))
      .map((root) => toSlashPath(root))
    if (isPathWithinRoots(allowed, projectRoots) || isPathWithinRoots(target, projectRoots)) {
      return allowed
    }
    throw new PathDeniedError(
      'This path is outside the projects attached to the current session or is read-only.',
      { target }
    )
  }

  async assertWritableInFolders(
    target: string,
    folders: Array<Pick<WorkspaceFolder, 'resolvedPath' | 'readonly' | 'exists'>>,
    alreadyAllowed?: string
  ): Promise<string> {
    const allowed = alreadyAllowed ?? (await this.assertAllowed(target))
    if (!folders.length) return allowed
    if (!isWorkspacePathWritable(allowed, folders) && !isWorkspacePathWritable(target, folders)) {
      throw new PathDeniedError(
        'This path is outside the projects attached to the current session or is read-only.',
        { target }
      )
    }
    const canonical = await resolveWithMissingParents(allowed)
    await this.assertAllowed(canonical)
    const canonicalFolders = await Promise.all(
      folders.map(async (folder) => ({
        ...folder,
        resolvedPath: await resolveWithMissingParents(folder.resolvedPath)
      }))
    )
    if (!isWorkspacePathWritable(canonical, canonicalFolders)) {
      throw new PathDeniedError('Resolved path escapes writable workspace folders', { target })
    }
    return canonical
  }

  private async getRealRoots(roots: Set<string>): Promise<Set<string>> {
    if (this.cache?.roots === roots && this.cache.realRoots) return this.cache.realRoots

    const resolved = await Promise.all(
      [...roots].map(async (root) => {
        try {
          return await realpath(root)
        } catch {
          return null
        }
      })
    )
    const realRoots = new Set(resolved.filter((root): root is string => root !== null))
    if (this.cache?.roots === roots) this.cache.realRoots = realRoots
    return realRoots
  }

  private async assertDirectory(target: string): Promise<string> {
    let resolved: string
    try {
      resolved = await realpath(target)
      if (!(await stat(resolved)).isDirectory()) throw new Error('not a directory')
    } catch {
      throw new PathDeniedError('Authorized root must be an existing directory', { target })
    }
    return resolved
  }
}

async function resolveWithMissingParents(target: string): Promise<string> {
  let ancestor = path.resolve(target)
  const missing: string[] = []
  while (true) {
    try {
      return path.join(await realpath(ancestor), ...missing)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
      const parent = path.dirname(ancestor)
      if (parent === ancestor) throw error
      missing.unshift(path.basename(ancestor))
      ancestor = parent
    }
  }
}
