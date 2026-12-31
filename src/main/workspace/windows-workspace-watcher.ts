import { watch } from 'node:fs'
import { lstat } from 'node:fs/promises'
import path from 'node:path'

const MAX_PENDING_PATHS = 128

/** ReadDirectoryChangesW watches a subtree through a single directory handle. */
export function watchWindowsWorkspace(
  root: string,
  depth: number,
  ignored: (file: string) => boolean,
  changed: (paths: string[]) => void,
  failed: (error: unknown) => void
): { close(): Promise<void>; ready: Promise<void> } {
  let closed = false
  let checking = false
  const pending = new Map<string, 'change' | 'rename'>()

  async function isVisible(relative: string, event: 'change' | 'rename'): Promise<boolean> {
    let file = root
    for (const segment of relative.split(path.sep)) {
      if (closed) return false
      file = path.join(file, segment)
      const stat = await lstat(file).catch(() => null)
      if (stat?.isSymbolicLink()) return false
      // Windows reports metadata changes on direct child directories even for a
      // non-recursive watch. Name changes still affect the shallow file tree.
      if (depth === 0 && event === 'change' && stat?.isDirectory()) return false
      // A removed entry can still invalidate the file tree.
      if (!stat) break
    }
    return true
  }

  async function checkPending(): Promise<void> {
    checking = true
    try {
      for (const [relative, event] of pending) {
        pending.delete(relative)
        if (!(await isVisible(relative, event)) || closed) continue
        // Do not drop siblings that arrived during the asynchronous path check.
        changed([path.join(root, relative)])
      }
    } finally {
      checking = false
    }
  }

  function onEvent(event: 'change' | 'rename', filename: string | null): void {
    if (closed) return
    const file = path.resolve(root, filename ?? '')
    const relative = path.relative(root, file)
    if (!relative) {
      // Windows can omit the filename when its notification buffer overflows.
      pending.clear()
      changed([root])
      return
    }
    if (
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative) ||
      relative.split(path.sep).length > depth + 1 ||
      ignored(file)
    )
      return
    if (event === 'rename' || !pending.has(relative)) pending.set(relative, event)
    if (pending.size > MAX_PENDING_PATHS) {
      pending.clear()
      changed([root])
    } else if (!checking) {
      void checkPending().catch(onError)
    }
  }

  function close(): void {
    if (closed) return
    closed = true
    pending.clear()
    watcher.close()
  }

  function onError(error: unknown): void {
    close()
    failed(error)
  }

  const watcher = watch(root, { recursive: depth > 0 }, onEvent)
  watcher.on('error', onError)
  return {
    ready: Promise.resolve(),
    async close() {
      close()
    }
  }
}
