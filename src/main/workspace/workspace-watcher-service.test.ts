// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
const fixture = vi.hoisted(() => ({
  watch: vi.fn(),
  close: vi.fn(async () => {}),
  on: vi.fn(),
  watchWindows:
    vi.fn<
      (
        root: string,
        options: { recursive: boolean },
        onEvent: (event: 'change' | 'rename', filename: string | null) => void
      ) => { on: (event: 'error', callback: (error: Error) => void) => void; close: () => void }
    >(),
  lstat: vi.fn<
    (file: string) => Promise<{ isSymbolicLink: () => boolean; isDirectory: () => boolean }>
  >()
}))
vi.mock('chokidar', () => ({ watch: fixture.watch }))
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: fixture.watchWindows
}))
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  lstat: fixture.lstat
}))
import { WorkspaceWatcherService } from './workspace-watcher-service'
let directory: string | undefined
afterEach(async () => {
  vi.useRealTimers()
  if (directory) await fs.rm(directory, { recursive: true, force: true })
  vi.clearAllMocks()
  fixture.watchWindows.mockReset()
  fixture.lstat.mockReset()
})
it('suppresses unchanged Chokidar replays but delivers edits with older timestamps', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'runtime-watch-ready-'))
  const file = path.join(directory, 'main.ts')
  await fs.writeFile(file, 'before\n')
  const baseline = await fs.stat(file)
  const callbacks = new Map<string, (...args: unknown[]) => void>()
  fixture.watch.mockReturnValue({
    on: (event: string, callback: (...args: unknown[]) => void) => callbacks.set(event, callback),
    once: (event: string, callback: (...args: unknown[]) => void) => callbacks.set(event, callback),
    close: fixture.close
  })
  const watcher = new WorkspaceWatcherService('linux')
  const changed = vi.fn()
  watcher.onChange(changed)
  await watcher.sync([directory])
  fixture.watch.mock.calls.at(-1)![1].ignored(file, baseline)
  vi.useFakeTimers()
  try {
    callbacks.get('all')!('add', path.join(directory, 'linked-project'))
    callbacks.get('ready')!()
    await watcher.ready()
    callbacks.get('all')!('change', file, baseline)
    await vi.advanceTimersByTimeAsync(600)
    expect(changed).not.toHaveBeenCalled()
    // A real edit may be older than the process wall clock or share a coarse
    // timestamp with the initial scan. Neither case may lose the event.
    callbacks.get('all')!('change', file, {
      ...baseline,
      size: baseline.size + 1,
      ctimeMs: 0,
      mtimeMs: 0
    })
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([directory], [file])
    changed.mockClear()
    callbacks.get('all')!('unlink', file)
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([directory], [file])
    changed.mockClear()
    for (let index = 0; index < 130; index++) {
      callbacks.get('all')!('add', path.join(directory, `file-${index}`))
    }
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([directory], [directory])
  } finally {
    await watcher.close()
  }
})
it('excludes ignored runtime/cache/package directories before allocating filesystem watchers', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'runtime-watch-'))
  await fs.writeFile(
    path.join(directory, '.gitignore'),
    'resources/runtimes/\n.runtime-cache/\ntask/\nrelease/\n'
  )
  fixture.watch.mockReturnValue({ on: fixture.on, once: fixture.on, close: fixture.close })
  const watcher = new WorkspaceWatcherService('linux')
  await watcher.sync([directory])
  expect(fixture.watch.mock.calls[0][1].followSymlinks).toBe(false)
  const ignored = fixture.watch.mock.calls[0][1].ignored as (
    file: string,
    stat?: { isDirectory: () => boolean; isSymbolicLink?: () => boolean; isFile?: () => boolean }
  ) => boolean
  expect(ignored(path.join(directory, 'resources', 'runtimes'))).toBe(true)
  expect(ignored(path.join(directory, '.runtime-cache'))).toBe(true)
  expect(ignored(path.join(directory, 'task', 'generated'))).toBe(true)
  expect(ignored(path.join(directory, 'release'))).toBe(true)
  expect(ignored(path.join(directory, 'node_modules'))).toBe(true)
  expect(
    ignored(path.join(directory, 'src', 'main.ts'), {
      isDirectory: () => false,
      isFile: () => true,
      isSymbolicLink: () => false
    })
  ).toBe(false)
  expect(
    ignored(path.join(directory, 'resources', 'desktop-extension'), {
      isDirectory: () => true,
      isFile: () => false,
      isSymbolicLink: () => false
    })
  ).toBe(false)
  expect(
    ignored(path.join(directory, 'linked-project'), {
      isDirectory: () => false,
      isFile: () => false,
      isSymbolicLink: () => true
    })
  ).toBe(true)
  expect(
    ignored(directory, {
      isDirectory: () => false,
      isSymbolicLink: () => true,
      isFile: () => false
    })
  ).toBe(false)
  await watcher.close()
  expect(fixture.close).toHaveBeenCalledOnce()
})

it('bounds Chokidar home and ancestor subscriptions while keeping explicit projects recursive', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'home-watch-'))
  const home = path.join(directory, 'home')
  const project = path.join(home, 'project')
  await fs.mkdir(project, { recursive: true })
  fixture.watch.mockReturnValue({ on: fixture.on, once: fixture.on, close: fixture.close })
  const watcher = new WorkspaceWatcherService('linux', { homeDirectory: home })
  try {
    await watcher.sync([directory, home, project])
    expect(fixture.watch.mock.calls.map(([root, options]) => [root, options.depth])).toEqual([
      [directory, 0],
      [home, 0],
      [project, 12]
    ])
    const ignored = fixture.watch.mock.calls[1][1].ignored
    expect(ignored(path.join(home, '.bashrc'))).toBe(false)
    expect(ignored(path.join(home, 'AppData', 'state.json'))).toBe(true)
    expect(ignored(path.join(home, '.pi', 'agent', 'sessions', 'session.jsonl'))).toBe(true)
    expect(fixture.watch.mock.calls[2][1].ignored(path.join(project, 'src', 'main.ts'))).toBe(false)
  } finally {
    await watcher.close()
  }
})

it('prunes app state at a custom location without suppressing explicit scratch workspaces', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'app-state-watch-'))
  const state = path.join(directory, 'custom-state')
  const scratch = path.join(state, 'workspaces', 'default')
  await fs.mkdir(scratch, { recursive: true })
  fixture.watch.mockReturnValue({ on: fixture.on, once: fixture.on, close: fixture.close })
  const watcher = new WorkspaceWatcherService('linux', { excludedDirectories: [state] })
  try {
    await watcher.sync([directory, scratch])
    const ignored = fixture.watch.mock.calls[0][1].ignored
    expect(ignored(state)).toBe(true)
    expect(ignored(path.join(state, 'settings.json'))).toBe(true)
    expect(ignored(path.join(directory, 'custom-state-project', 'main.ts'))).toBe(false)
    expect(fixture.watch.mock.calls[1][1].ignored(path.join(scratch, 'main.ts'))).toBe(false)
  } finally {
    await watcher.close()
  }
})

it('starts a single native Windows subscription without scanning project entries', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-windows-watch-'))
  const root = directory
  const appState = path.join(root, 'app-state')
  await fs.mkdir(appState)
  await fs.writeFile(path.join(root, '.gitignore'), 'generated/\n')
  const close = vi.fn()
  fixture.watchWindows.mockReturnValue({ on: vi.fn(), close })
  fixture.lstat.mockImplementation(async (file) => ({
    isSymbolicLink: () => file === path.join(root, 'linked'),
    isDirectory: () => false
  }))
  const watcher = new WorkspaceWatcherService('win32', {
    excludedDirectories: [appState]
  })
  const changed = vi.fn()
  watcher.onChange(changed)
  try {
    // Opening and restoring the same root concurrently must share the subscription.
    await Promise.all([watcher.sync([root]), watcher.sync([root])])
    await watcher.ready()
    expect(fixture.watchWindows).toHaveBeenCalledExactlyOnceWith(
      root,
      { recursive: true },
      expect.any(Function)
    )
    expect(fixture.watch).not.toHaveBeenCalled()
    expect(fixture.lstat).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()

    const emit = fixture.watchWindows.mock.calls[0]![2]
    vi.useFakeTimers()
    for (const ignored of [
      path.join('node_modules', 'package.json'),
      path.join('generated', 'output.dat'),
      path.join('app-state', 'settings.json'),
      path.join('..', 'outside.txt'),
      path.join(...Array<string>(13).fill('nested'), 'too-deep.txt')
    ]) {
      emit('change', ignored)
    }
    expect(fixture.lstat).not.toHaveBeenCalled()
    emit('change', path.join('linked', 'external.txt'))
    await vi.advanceTimersByTimeAsync(200)
    expect(fixture.lstat).toHaveBeenCalledExactlyOnceWith(path.join(root, 'linked'))
    expect(changed).not.toHaveBeenCalled()

    emit('change', path.join('src', 'main.ts'))
    emit('rename', 'sibling.ts')
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith(
      [root],
      [path.join(root, 'src', 'main.ts'), path.join(root, 'sibling.ts')]
    )
    changed.mockClear()
    emit('change', null)
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([root], [root])

    changed.mockClear()
    emit('change', null)
    await watcher.sync([])
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledOnce()
  } finally {
    await watcher.close()
  }
})

it('filters Windows shallow directory metadata changes while preserving top-level edits', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-windows-shallow-'))
  const home = directory
  const project = path.join(home, 'project')
  fixture.watchWindows.mockReturnValue({ on: vi.fn(), close: vi.fn() })
  fixture.lstat.mockImplementation(async (file) => ({
    isSymbolicLink: () => false,
    isDirectory: () => file === project
  }))
  const watcher = new WorkspaceWatcherService('win32', { homeDirectory: home })
  const changed = vi.fn()
  watcher.onChange(changed)
  try {
    await watcher.sync([home])
    const emit = fixture.watchWindows.mock.calls[0]![2]
    vi.useFakeTimers()

    emit('change', path.join('project', 'nested.txt'))
    emit('change', 'project')
    await vi.advanceTimersByTimeAsync(200)
    expect(fixture.lstat).toHaveBeenCalledExactlyOnceWith(project)
    expect(changed).not.toHaveBeenCalled()

    emit('change', '.bashrc')
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([home], [path.join(home, '.bashrc')])

    changed.mockClear()
    // A name change must survive later metadata events for the same directory.
    emit('change', 'project')
    emit('rename', 'project')
    emit('change', 'project')
    await vi.advanceTimersByTimeAsync(200)
    expect(changed).toHaveBeenCalledExactlyOnceWith([home], [project])
  } finally {
    await watcher.close()
  }
})

it('keeps Windows home shallow and recovers when its native subscription fails', async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-windows-home-'))
  const project = path.join(directory, 'project')
  await fs.mkdir(project)
  const on = vi.fn<(event: 'error', callback: (error: Error) => void) => void>()
  const close = vi.fn()
  const error = Object.assign(new Error('fixture watch failure'), { code: 'EPERM' })
  fixture.watchWindows.mockImplementationOnce(() => {
    throw error
  })
  fixture.watchWindows.mockReturnValue({ on, close })
  const watcher = new WorkspaceWatcherService('win32', { homeDirectory: directory })
  try {
    await watcher.sync([directory])
    await watcher.sync([directory, project])
    on.mock.calls[0]![1](error)
    expect(close).toHaveBeenCalledOnce()
    await watcher.sync([directory, project])
    expect(fixture.watchWindows.mock.calls.map(([root, options]) => [root, options])).toEqual([
      [directory, { recursive: false }],
      [directory, { recursive: false }],
      [project, { recursive: true }],
      [directory, { recursive: false }]
    ])
    expect(fixture.watch).not.toHaveBeenCalled()
  } finally {
    await watcher.close()
  }
})
