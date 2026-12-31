import fs from 'node:fs/promises'
import type { Stats } from 'node:fs'
import ignore, { type Ignore } from 'ignore'
import { watch } from 'chokidar'
import path from 'node:path'
import { homedir } from 'node:os'
import { isIgnoredWorkspaceDirectoryName } from '@shared/workspace/search-ignore'
import { log } from '../services/logger'
import { WATCH_STREAM_SILENT, watchNativeWorkspace } from './native-workspace-watcher'
import { watchWindowsWorkspace } from './windows-workspace-watcher'

interface RootWatcher {
  close(): Promise<void>
  ready: Promise<void>
}

interface WatcherOptions {
  homeDirectory?: string
  excludedDirectories?: string[]
}

export class WorkspaceWatcherService {
  private watchers = new Map<string, RootWatcher>()
  private operations = Promise.resolve()
  private pending = new Map<string, Set<string>>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private listener: ((roots: string[], paths: string[]) => void) | null = null

  constructor(
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly options: WatcherOptions = {}
  ) {}

  onChange(listener: ((roots: string[], paths: string[]) => void) | null): void {
    this.listener = listener
  }

  sync(roots: string[]): Promise<void> {
    const next = new Set(roots.filter(Boolean))
    const operation = this.operations.then(() => this.syncRoots(next))
    this.operations = operation.catch(() => undefined)
    return operation
  }

  private async syncRoots(next: Set<string>): Promise<void> {
    await Promise.all(
      [...this.watchers.entries()].map(async ([root, watcher]) => {
        if (next.has(root)) return
        this.watchers.delete(root)
        this.pending.delete(root)
        await watcher.close().catch(() => undefined)
      })
    )
    for (const root of next) {
      if (this.watchers.has(root)) continue
      // Home (or a drive/filesystem root above it) is a valid agent cwd, but
      // recursively subscribing to it can exhaust handles before ready fires.
      const canonical = async (file: string) => fs.realpath(file).catch(() => path.resolve(file))
      const [resolvedRoot, home, excludedRoots] = await Promise.all([
        canonical(root),
        canonical(this.options.homeDirectory ?? homedir()),
        Promise.all((this.options.excludedDirectories ?? []).map(canonical))
      ])
      const shallow = this.contains(resolvedRoot, home)
      // Explicitly opened workspaces inside userData (including the default
      // scratch workspace) remain live; ancestor workspaces must not watch state.
      const excludedDirectories = excludedRoots.filter((file) => !this.contains(file, resolvedRoot))
      const shouldIgnore = (file: string) => {
        const relative = path.relative(root, file)
        const resolvedFile = path.resolve(resolvedRoot, relative)
        return (
          (shallow && relative.split(path.sep).length > 1) ||
          excludedDirectories.some((directory) => this.contains(directory, resolvedFile)) ||
          this.shouldIgnore(root, file)
        )
      }
      let excluded = await this.directoryIgnores(root)
      let checks = 0
      const ignoreEvent = (file: string, directory?: boolean) => {
        if (shouldIgnore(file)) return true
        if (!excluded) return false
        // ignore memoizes every pathname it sees. Reuse the compiled rules
        // without keeping a second, unbounded history of FSEvents paths.
        if (this.platform === 'darwin' && ++checks > 4096) {
          excluded = ignore().add(excluded)
          checks = 1
        }
        return this.isGitIgnored(root, file, directory, excluded)
      }
      const failed = (error: unknown) =>
        log.session.warn('Workspace file watcher failed', {
          code:
            error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
              ? error.code
              : 'WATCH_ERROR'
        })
      const depth = shallow ? 0 : 12
      if (this.platform === 'win32') {
        try {
          const watcher: RootWatcher = watchWindowsWorkspace(
            root,
            depth,
            ignoreEvent,
            (paths) => this.queue(root, paths),
            (error) => {
              failed(error)
              if (this.watchers.get(root) !== watcher) return
              this.watchers.delete(root)
              this.pending.delete(root)
            }
          )
          this.watchers.set(root, watcher)
        } catch (error) {
          // The workspace remains usable on drives that cannot deliver change events.
          failed(error)
        }
        continue
      }
      if (this.platform === 'darwin') {
        const watcher = watchNativeWorkspace(
          root,
          ignoreEvent,
          (paths) => this.queue(root, paths),
          failed,
          !shallow,
          { proveDelivery: true }
        )
        this.watchers.set(root, watcher)
        try {
          await watcher.ready
          continue
        } catch (error) {
          this.watchers.delete(root)
          await watcher.close()
          if (!(
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === WATCH_STREAM_SILENT
          ))
            throw error
        }
      }
      let initialized = false
      const initialFiles = new Map<string, string>()
      const fingerprint = (stat: Stats): string =>
        `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.mode}`
      const watcher = watch(root, {
        ignoreInitial: true,
        ignored: (watchPath, stat) => {
          const ignored =
            (path.resolve(watchPath) !== path.resolve(root) && stat?.isSymbolicLink()) ||
            ignoreEvent(watchPath, stat?.isDirectory())
          if (!ignored && !initialized && stat?.isFile())
            initialFiles.set(path.resolve(watchPath), fingerprint(stat))
          return ignored
        },
        ignorePermissionErrors: true,
        followSymlinks: false,
        depth,
        awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 }
      })
      // Chokidar can emit initial symlink additions despite ignoreInitial.
      // Do not let those enter the debounce queue and escape after ready.
      watcher.on('all', (event, file, stat) => {
        if (!initialized) return
        const key = path.resolve(file)
        // Suppress unchanged initialization replays using the scanned file state.
        // Filesystem timestamps and the process clock need not agree.
        if (event === 'change' && stat && initialFiles.get(key) === fingerprint(stat)) return
        initialFiles.delete(key)
        this.queue(root, [key])
      })
      watcher.on('error', failed)
      this.watchers.set(root, {
        close: () => watcher.close(),
        ready: new Promise<void>((resolve) =>
          watcher.once('ready', () => {
            initialized = true
            resolve()
          })
        )
      })
    }
  }

  async ready(): Promise<void> {
    await Promise.all([...this.watchers.values()].map((watcher) => watcher.ready))
  }

  async close(): Promise<void> {
    await this.sync([])
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending.clear()
  }

  private async directoryIgnores(root: string): Promise<Ignore | null> {
    try {
      const file = path.join(root, '.gitignore')
      const stat = await fs.lstat(file)
      if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 64_000)
        return ignore().add(await fs.readFile(file, 'utf8'))
    } catch {
      /* A workspace does not need a .gitignore. */
    }
    return null
  }

  private isGitIgnored(
    root: string,
    watchPath: string,
    directory: boolean | undefined,
    rules: Ignore
  ): boolean {
    const relative = path.relative(root, watchPath).split(path.sep).join('/')
    if (!relative || relative === '..' || relative.startsWith('../')) return false
    return rules.ignores(relative + (directory !== false ? '/' : ''))
  }

  private shouldIgnore(root: string, watchPath: string): boolean {
    const relative = path.relative(root, watchPath)
    if (!relative || relative.startsWith('..')) return false
    const segments = relative.split(path.sep)
    // Nested agent checkouts and local Go build caches can exhaust native
    // macOS watchers. An explicitly opened checkout is still watched normally.
    return segments.some(
      (segment, index) =>
        isIgnoredWorkspaceDirectoryName(segment) ||
        segment === '.gocache' ||
        segment === '.gotmp' ||
        segment === '.worktrees' ||
        (segment === 'worktrees' &&
          (segments[index - 1] === '.claude' || segments[index - 1] === '.codex'))
    )
  }

  private contains(parent: string, file: string): boolean {
    const relative = path.relative(parent, file)
    return (
      !relative ||
      (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
    )
  }

  private queue(root: string, paths: string[]): void {
    const changes = this.pending.get(root) ?? new Set<string>()
    this.pending.set(root, changes)
    for (const file of paths) {
      if (changes.has(root)) break
      // A root-only event or an oversized burst invalidates the whole subtree.
      if (file === root || !this.contains(root, file) || changes.size >= 128) {
        changes.clear()
        changes.add(root)
        break
      }
      changes.add(file)
    }
    // Native macOS events are already debounced per root. Activity on one
    // project must not indefinitely delay a pending change from another.
    if (this.timer && this.platform === 'darwin') return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const roots = [...this.pending.keys()]
      const paths = [...this.pending.values()].flatMap((files) => [...files])
      this.pending.clear()
      this.timer = null
      if (roots.length) this.listener?.(roots, paths)
    }, 200)
  }
}
