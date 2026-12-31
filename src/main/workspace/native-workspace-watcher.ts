import { randomBytes } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { lstat, opendir, realpath, unlink, writeFile } from 'node:fs/promises'
import type { Dirent, Stats } from 'node:fs'
import path from 'node:path'

export const WATCH_STREAM_SILENT = 'WATCH_SILENT'
const MAX_PENDING_PATHS = 128

/** macOS recursive fs.watch uses FSEvents rather than a descriptor for every file. */
export function watchNativeWorkspace(
  root: string,
  ignored: (file: string, directory?: boolean) => boolean,
  changed: (paths: string[]) => void,
  failed: (error: NodeJS.ErrnoException) => void,
  recursive = true,
  options: { proveDelivery?: boolean; proveTimeoutMs?: number; snapshotLimit?: number } = {}
): { close(): Promise<void>; ready: Promise<void> } {
  let closed = false
  let checking = false
  let rerun = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let deadline: ReturnType<typeof setTimeout> | null = null
  // Fingerprints only suppress unchanged FSEvents replays. On large roots
  // trust native invalidations instead of retaining or rescanning the tree.
  const snapshotLimit = options.snapshotLimit ?? 4096
  let snapshotEnabled = true
  const fingerprints = new Map<string, string>()
  const discardSnapshot = () => {
    snapshotEnabled = false
    fingerprints.clear()
  }
  const fingerprint = (stat: Stats): string =>
    `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.mode}`
  let watcher: FSWatcher | null = null
  let proving = false
  let canaryName = ''
  let markCanary = () => {}
  // /var and /private/var are the same directory. FSEvents may report either spelling.
  let canonicalRoot = path.resolve(root)
  const pending = new Map<string, boolean>()
  const cancelTimers = () => {
    if (timer) clearTimeout(timer)
    if (deadline) clearTimeout(deadline)
    timer = deadline = null
  }
  const flush = () => {
    cancelTimers()
    void notify().catch(failed)
  }
  const schedule = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, 250)
    // A continuous stream must not keep postponing the visible edit.
    deadline ??= setTimeout(flush, 1000)
  }
  const relativeEvent = (filename: string): string | null => {
    const bases = canonicalRoot === root ? [root] : [root, canonicalRoot]
    for (const base of bases) {
      const relative = path.relative(base, path.resolve(base, filename))
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
        continue
      return relative
    }
    return null
  }
  // A directory notification does not change the directory inode. The edit is in a child.
  const descendantsChanged = async (
    directory: string,
    relativeDirectory: string
  ): Promise<boolean> => {
    if (!snapshotEnabled) {
      // A parent-only event can hide an edit even if the directory stat is
      // unchanged. Any cached child (including a removal) may now be stale.
      fingerprints.clear()
      return true
    }
    let remaining = snapshotLimit
    const seen = new Set<string>()
    const listed = new Set<string>()
    let live = false
    const directories = [
      {
        directory,
        depth: relativeDirectory ? relativeDirectory.split(path.sep).length : 0
      }
    ]
    while (!closed && directories.length) {
      const current = directories.pop()!
      const currentRelative = path.relative(root, current.directory)
      if (current.directory !== root) {
        const stat = await lstat(current.directory).catch(() => null)
        if (!stat?.isDirectory() || stat.isSymbolicLink()) continue
      }
      listed.add(currentRelative)
      // Even a single flat directory can exceed the budget. Stop reading
      // before materializing its entire listing or populating ignore caches.
      const handle = await opendir(current.directory).catch((error) => {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null
        throw error
      })
      if (!handle) continue
      const entries: Dirent[] = []
      for await (const entry of handle) {
        if (closed) return false
        if (--remaining < 0) {
          discardSnapshot()
          return true
        }
        entries.push(entry)
      }
      for (let start = 0; !closed && start < entries.length; start += 16) {
        const found = await Promise.all(
          entries.slice(start, start + 16).map(async (entry) => {
            const file = path.join(current.directory, entry.name)
            if (entry.isSymbolicLink() || ignored(file, entry.isDirectory())) return null
            const stat = await lstat(file).catch(() => null)
            if (!stat || stat.isSymbolicLink()) return null
            const relative = path.relative(root, file)
            if (!relative || relative.split(path.sep).length > 13) return null
            return { file, relative, stat }
          })
        )
        for (const item of found) {
          if (!item) continue
          seen.add(item.relative)
          const next = fingerprint(item.stat)
          if (fingerprints.get(item.relative) !== next) {
            live = true
            fingerprints.set(item.relative, next)
            if (fingerprints.size > snapshotLimit) {
              discardSnapshot()
              return true
            }
          }
          if (recursive && item.stat.isDirectory() && current.depth < 12)
            directories.push({ directory: item.file, depth: current.depth + 1 })
        }
      }
    }
    for (const key of [...fingerprints.keys()]) {
      if (key === relativeDirectory) continue
      const parent = path.dirname(key)
      if (!listed.has(parent === '.' ? '' : parent) || seen.has(key)) continue
      fingerprints.delete(key)
      live = true
    }
    return live
  }
  const pathChanged = async (relative: string, renamed: boolean): Promise<boolean> => {
    if (!relative) return descendantsChanged(root, '')
    const segments = relative.split(path.sep)
    let current = root
    // Do not follow a linked directory, even if the native backend reports it.
    for (const [index, segment] of segments.entries()) {
      if (closed) return false
      current = path.join(current, segment)
      const stat = await lstat(current).catch(() => null)
      const directory = stat?.isDirectory() ?? index < segments.length - 1
      if (stat?.isSymbolicLink() || ignored(current, directory)) return false
      if (index < segments.length - 1) {
        if (stat && !stat.isDirectory()) return false
        continue
      }
      if (stat?.isDirectory()) {
        const added = !fingerprints.has(relative)
        if (snapshotEnabled) fingerprints.set(relative, fingerprint(stat))
        if (fingerprints.size > snapshotLimit) discardSnapshot()
        // Home and its ancestors are shallow. An edit below a direct child
        // changes directory metadata, but not the visible top-level names.
        if (!recursive) return renamed || (snapshotEnabled && added)
        // Scan even for a newly created directory to establish its baseline.
        return (await descendantsChanged(current, relative)) || added
      }

      // On oversized roots, remember only recent explicit file events. This
      // suppresses native replays without rebuilding a complete tree snapshot.
      const next = stat ? fingerprint(stat) : 'removed'
      if (fingerprints.get(relative) === next) return false
      if (snapshotEnabled && !stat) {
        fingerprints.delete(relative)
        return true
      }
      if (fingerprints.size >= snapshotLimit && !fingerprints.has(relative)) {
        if (snapshotEnabled) discardSnapshot()
        else fingerprints.delete(fingerprints.keys().next().value!)
      }
      fingerprints.set(relative, next)
      return true
    }
    return false
  }

  const notify = async (): Promise<void> => {
    if (checking) {
      rerun = true
      return
    }
    checking = true
    try {
      do {
        rerun = false
        const batch = [...pending]
        pending.clear()
        const changes: string[] = []
        for (const [relative, renamed] of batch) {
          if (closed) return
          if (await pathChanged(relative, renamed)) changes.push(path.join(root, relative))
        }
        if (changes.length && !closed) changed(changes)
      } while (rerun && !closed)
    } finally {
      checking = false
    }
  }
  const ready = (async () => {
    await descendantsChanged(root, '')
    if (closed) return
    canonicalRoot = await realpath(root).catch(() => path.resolve(root))
    watcher = watch(root, { recursive }, onEvent)
    watcher.on('error', failed)
    if (!options.proveDelivery || closed) return
    // ready means a later edit cannot land before the stream is delivering.
    // A stream that never reports the probe is not usable; the caller falls back.
    canaryName = `.pi-harness-watch-${randomBytes(8).toString('hex')}`
    const canaryPath = path.join(root, canaryName)
    let observed = false
    const seen = new Promise<void>((resolve) => {
      markCanary = () => {
        observed = true
        resolve()
      }
    })
    proving = true
    try {
      await writeFile(canaryPath, '')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (closed || observed) resolve()
          else {
            reject(
              Object.assign(new Error('Workspace watcher produced no events'), {
                code: WATCH_STREAM_SILENT
              })
            )
          }
        }, options.proveTimeoutMs ?? 1500)
        void seen.then(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    } finally {
      await unlink(canaryPath).catch(() => undefined)
      proving = false
    }
  })()

  function onEvent(event: string, filename: string | null) {
    if (closed) return
    if (!filename && proving) {
      markCanary()
      return
    }
    const relative = filename ? relativeEvent(filename) : ''
    if (relative === null) return
    if (canaryName && (relative === canaryName || path.basename(relative) === canaryName)) {
      markCanary()
      return
    }
    if (relative.split(path.sep).length > (recursive ? 13 : 1)) return
    // A directory-only .gitignore pattern cannot exclude a regular file of
    // the same name. Check the actual type in pathChanged after lstat.
    if (relative && ignored(path.join(root, relative), false)) return
    if (!relative || (pending.size >= MAX_PENDING_PATHS && !pending.has(relative))) {
      // A single root invalidation covers the whole burst, including lost names.
      pending.clear()
      pending.set('', true)
    } else if (!pending.has('')) {
      pending.set(relative, event === 'rename' || pending.get(relative) === true)
    }
    schedule()
  }
  return {
    ready,
    async close() {
      if (closed) return
      closed = true
      cancelTimers()
      pending.clear()
      await ready.catch(() => undefined)
      fingerprints.clear()
      watcher?.close()
    }
  }
}
