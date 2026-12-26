// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import type { Stats } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = vi.hoisted(() => {
  let inFlight = 0
  let fsOperations = 0
  let idleWaiters: Array<() => void> = []
  const notifyIdle = () => {
    if (inFlight !== 0) return
    const waiters = idleWaiters
    idleWaiters = []
    for (const resolve of waiters) resolve()
  }
  const trackFs = async <T>(operation: () => Promise<T>): Promise<T> => {
    inFlight++
    fsOperations++
    try {
      return await operation()
    } finally {
      inFlight--
      notifyIdle()
    }
  }
  const trackAsyncIterable = async function* <T>(iterable: AsyncIterable<T>): AsyncGenerator<T> {
    inFlight++
    fsOperations++
    try {
      for await (const item of iterable) yield item
    } finally {
      inFlight--
      notifyIdle()
    }
  }
  // Wait until all in-flight lstat/opendir checks and their chained microtask
  // continuations (including directory scans and notify callbacks) settle.
  const waitForFsIdle = async (): Promise<void> => {
    for (;;) {
      while (inFlight > 0) {
        await new Promise<void>((resolve) => idleWaiters.push(resolve))
      }
      const before = fsOperations
      for (let i = 0; i < 10; i++) await Promise.resolve()
      if (inFlight === 0 && fsOperations === before) return
    }
  }
  return {
    watch: vi.fn(),
    close: vi.fn(),
    metadata: vi.fn<(file: string) => Promise<Stats> | undefined>(),
    trackFs,
    trackAsyncIterable,
    waitForFsIdle
  }
})
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: fixture.watch
}))
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  return {
    ...actual,
    // Filesystem timestamps can lag the process clock. Keep real file identity
    // and mutations, while deterministically reproducing the clock boundary.
    lstat: (file: string) =>
      fixture.trackFs(async () => {
        const simulated = fixture.metadata(file)
        if (simulated) return simulated
        const stat = await actual.lstat(file)
        stat.ctimeMs -= 60_000
        stat.mtimeMs -= 60_000
        return stat
      }),
    opendir: async (directory: string) => {
      const handle = await fixture.trackFs(() => actual.opendir(directory))
      const iterate = handle[Symbol.asyncIterator].bind(handle)
      handle[Symbol.asyncIterator] = () => fixture.trackAsyncIterable(iterate())
      return handle
    }
  }
})
import { watchNativeWorkspace } from './native-workspace-watcher'
import { WorkspaceWatcherService } from './workspace-watcher-service'

let directory: string | undefined
let watcher: ReturnType<typeof watchNativeWorkspace> | undefined
afterEach(async () => {
  await watcher?.close()
  await fixture.waitForFsIdle()
  vi.useRealTimers()
  if (directory) await fs.rm(directory, { recursive: true, force: true })
  watcher = undefined
  fixture.metadata.mockReset()
  vi.clearAllMocks()
})

async function start() {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-clock-'))
  const file = path.join(directory, 'main.ts')
  await fs.writeFile(file, 'before\n')
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const changed = vi.fn()
  const failed = vi.fn()
  watcher = watchNativeWorkspace(directory, () => false, changed, failed)
  await watcher.ready
  const emit = (filename: string) => fixture.watch.mock.calls.at(-1)![2]('change', filename)
  vi.useFakeTimers()
  return { file, changed, failed, emit }
}

it('delivers the first live edit even when file timestamps precede the process clock', async () => {
  const { file, changed, failed, emit } = await start()
  await fs.writeFile(file, 'first live edit\n')
  emit('main.ts')
  await vi.advanceTimersByTimeAsync(250)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
  expect(failed).not.toHaveBeenCalled()
})

it('suppresses unchanged startup replays without losing a subsequent edit or removal', async () => {
  const { file, changed, emit } = await start()
  emit('main.ts')
  await vi.advanceTimersByTimeAsync(250)
  await fixture.waitForFsIdle()
  expect(changed).not.toHaveBeenCalled()
  await fs.writeFile(file, 'live edit after replay\n')
  emit('main.ts')
  await vi.advanceTimersByTimeAsync(250)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
  changed.mockClear()
  await fs.unlink(file)
  emit('main.ts')
  await vi.advanceTimersByTimeAsync(250)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
})

it('delivers a child edit when macOS reports only the parent directory', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-dir-'))
  const source = path.join(directory, 'src')
  await fs.mkdir(source)
  const file = path.join(source, 'main.ts')
  await fs.writeFile(file, 'before\n')
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const changed = vi.fn()
  watcher = watchNativeWorkspace(directory, () => false, changed, vi.fn())
  await watcher.ready
  const emit = (filename: string) => fixture.watch.mock.calls.at(-1)![2]('change', filename)
  vi.useFakeTimers()
  emit('src')
  await vi.advanceTimersByTimeAsync(250)
  await fixture.waitForFsIdle()
  expect(changed).not.toHaveBeenCalled()
  await fs.writeFile(file, 'after\n')
  emit('src')
  await vi.advanceTimersByTimeAsync(250)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
})

it('delivers an edit reported with the resolved filesystem path', async () => {
  const { file, changed, emit } = await start()
  await fs.writeFile(file, 'resolved path edit\n')
  emit(await fs.realpath(file))
  await vi.advanceTimersByTimeAsync(250)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
})

it('drops events from outside the workspace', async () => {
  const { changed, emit } = await start()
  emit(path.join(path.parse(directory!).root, 'outside.ts'))
  await vi.advanceTimersByTimeAsync(250)
  await fixture.waitForFsIdle()
  expect(changed).not.toHaveBeenCalled()
})

it('cancels queued notifications when the native subscription closes', async () => {
  const { file, changed, emit } = await start()
  await fs.writeFile(file, 'queued edit\n')
  emit('main.ts')
  await watcher!.close()
  await vi.advanceTimersByTimeAsync(500)
  await fixture.waitForFsIdle()
  expect(changed).not.toHaveBeenCalled()
  expect(fixture.close).toHaveBeenCalledOnce()
})

it('reports a recursive stream that never delivers and removes the probe file', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-silent-'))
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const failed = vi.fn()
  watcher = watchNativeWorkspace(directory, () => false, vi.fn(), failed, true, {
    proveDelivery: true,
    proveTimeoutMs: 40
  })
  await expect(watcher.ready).rejects.toMatchObject({ code: 'WATCH_SILENT' })
  expect(await fs.readdir(directory)).not.toEqual(
    expect.arrayContaining([expect.stringMatching(/^\.pi-harness-watch-/)])
  )
  expect(failed).not.toHaveBeenCalled()
})

it('treats the delivery probe as private and still resolves once it is reported', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-probe-'))
  directory = root
  let listener: ((event: string, filename: string) => void) | undefined
  fixture.watch.mockImplementation((_root: string, _options: unknown, onEvent: Function) => {
    listener = onEvent as (event: string, filename: string) => void
    return { on: vi.fn(), close: fixture.close }
  })
  const changed = vi.fn()
  watcher = watchNativeWorkspace(root, () => false, changed, vi.fn(), true, {
    proveDelivery: true,
    proveTimeoutMs: 1000
  })
  await vi.waitFor(async () => {
    expect((await fs.readdir(root)).some((name) => name.startsWith('.pi-harness-watch-'))).toBe(
      true
    )
  })
  const canary = (await fs.readdir(root)).find((name) => name.startsWith('.pi-harness-watch-'))
  listener!('rename', canary!)
  await watcher.ready
  expect(changed).not.toHaveBeenCalled()
  expect((await fs.readdir(root)).some((name) => name.startsWith('.pi-harness-watch-'))).toBe(false)
})

it('allows a failed native subscription to be retried for the same workspace', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-retry-'))
  const error = Object.assign(new Error('fixture watch failure'), { code: 'EMFILE' })
  fixture.watch.mockImplementationOnce(() => {
    throw error
  })
  fixture.watch.mockImplementation((watched: string, _options: unknown, listener: Function) => {
    const timer = setInterval(() => {
      void fs.readdir(watched).then((names) => {
        const canary = names.find((name) => name.startsWith('.pi-harness-watch-'))
        if (!canary) return
        clearInterval(timer)
        listener('rename', canary)
      })
    }, 10)
    return {
      on: vi.fn(),
      close: () => {
        clearInterval(timer)
        fixture.close()
      }
    }
  })
  const service = new WorkspaceWatcherService('darwin')
  try {
    await expect(service.sync([directory])).rejects.toBe(error)
    await service.sync([directory])
    await service.ready()
    expect(fixture.watch).toHaveBeenCalledTimes(2)
  } finally {
    await service.close()
  }
})

it('bounds a large snapshot and handles directory events without walking the tree again', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-budget-'))
  const source = path.join(directory, 'src')
  await fs.mkdir(source)
  for (const name of ['a', 'b', 'c']) await fs.writeFile(path.join(source, name), 'before')
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const ignored = vi.fn((file: string) => file.endsWith('.ignored'))
  let changed!: () => void
  const event = new Promise<void>((resolve) => {
    changed = resolve
  })
  watcher = watchNativeWorkspace(directory, ignored, changed, vi.fn(), true, { snapshotLimit: 2 })
  await watcher.ready
  expect(ignored).toHaveBeenCalledTimes(1)
  expect(fixture.watch).toHaveBeenCalledWith(directory, { recursive: true }, expect.any(Function))
  ignored.mockClear()
  const emit = fixture.watch.mock.calls.at(-1)![2]
  vi.useFakeTimers()
  await fs.writeFile(path.join(source, 'c'), 'edited')
  emit('change', 'src')
  await vi.advanceTimersByTimeAsync(250)
  await event
  expect(ignored.mock.calls.every(([file]) => file === source)).toBe(true)
})

async function startLarge() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-live-'))
  directory = root
  const target = path.join(root, 'target.ts')
  await fs.writeFile(target, 'first')
  const first = await fs.stat(target)
  await fs.writeFile(target, 'second edit')
  const second = await fs.stat(target)
  await fs.mkdir(path.join(root, 'nested'))
  await fs.writeFile(path.join(root, 'another.ts'), 'other')
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const changed = vi.fn()
  const ignored = (file: string, directory?: boolean) =>
    file.endsWith('.ignored') || (file.endsWith('directory-only') && directory !== false)
  watcher = watchNativeWorkspace(root, ignored, changed, vi.fn(), true, { snapshotLimit: 2 })
  await watcher.ready
  // After startup, decouple native delivery from disk timing. Fake timers can
  // now flush each batch including its metadata promises deterministically.
  fixture.metadata.mockResolvedValue(first)
  const emit = (name: string | null) => fixture.watch.mock.calls.at(-1)![2]('change', name)
  vi.useFakeTimers()
  return { changed, emit, second }
}

it('deduplicates repeated file events after overflow and still delivers edits and removals', async () => {
  const { changed, emit, second } = await startLarge()
  const report = async () => {
    emit('target.ts')
    await vi.advanceTimersByTimeAsync(250)
  }
  await report()
  await report()
  expect(changed).toHaveBeenCalledOnce()
  fixture.metadata.mockResolvedValue(second)
  await report()
  expect(changed).toHaveBeenCalledTimes(2)
  fixture.metadata.mockRejectedValue(Object.assign(new Error('gone'), { code: 'ENOENT' }))
  await report()
  await report()
  expect(changed).toHaveBeenCalledTimes(3)
  fixture.metadata.mockResolvedValue(second)
  await report()
  expect(changed).toHaveBeenCalledTimes(4)
})

it('keeps large event batches bounded and coalesces missing names and path bursts', async () => {
  const { changed, emit } = await startLarge()
  for (let n = 0; n < 1000; n++) emit('file-' + n)
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).toHaveBeenCalledOnce()
  expect(fixture.metadata.mock.calls.length).toBeLessThan(1000)
  for (let n = 0; n < 10; n++) {
    emit(null)
    emit('target.ts')
  }
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).toHaveBeenCalledTimes(2)
})

it('delivers during continuous activity and stops after the trailing change', async () => {
  const { changed, emit } = await startLarge()
  for (let n = 0; n < 12; n++) {
    emit('file-' + n)
    await vi.advanceTimersByTimeAsync(100)
  }
  expect(changed).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('checks directory-only ignores against actual file types and rejects out-of-scope paths', async () => {
  const { changed, emit } = await startLarge()
  emit('private.ignored')
  emit('../escape.ts')
  emit('dir/'.repeat(13) + 'too-deep.ts')
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).not.toHaveBeenCalled()
  emit('directory-only')
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).toHaveBeenCalledOnce()
})

it('keeps the first parent-only change when a small root grows beyond the snapshot budget', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-grow-'))
  const source = path.join(directory, 'src')
  await fs.mkdir(source)
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  let notify!: () => void
  const delivery = new Promise<void>((resolve) => {
    notify = resolve
  })
  watcher = watchNativeWorkspace(directory, () => false, notify, vi.fn(), true, {
    snapshotLimit: 2
  })
  await watcher.ready
  for (const name of ['a', 'b', 'c']) await fs.writeFile(path.join(source, name), 'after')
  vi.useFakeTimers()
  fixture.watch.mock.calls.at(-1)![2]('change', 'src')
  await vi.advanceTimersByTimeAsync(250)
  await delivery
})

it('keeps shallow roots shallow even after overflow and retains a rename within a batch', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'native-watch-home-'))
  const project = path.join(directory, 'project')
  await fs.mkdir(project)
  await fs.writeFile(path.join(directory, 'other'), 'local')
  fixture.watch.mockReturnValue({ on: vi.fn(), close: fixture.close })
  const changed = vi.fn()
  watcher = watchNativeWorkspace(directory, () => false, changed, vi.fn(), false, {
    snapshotLimit: 1
  })
  await watcher.ready
  fixture.metadata.mockResolvedValue(await fs.stat(project))
  const emit = fixture.watch.mock.calls.at(-1)![2]
  vi.useFakeTimers()
  emit('change', 'project')
  emit('change', 'project/ignored.ts')
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).not.toHaveBeenCalled()
  emit('rename', 'project')
  emit('change', 'project')
  await vi.advanceTimersByTimeAsync(250)
  expect(changed).toHaveBeenCalledOnce()
})
