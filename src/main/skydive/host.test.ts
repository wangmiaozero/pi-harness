import { it, expect, vi } from 'vitest'
import type { IpcMain } from 'electron'
import { defaults } from '@shared/skydive'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { SkyHost } from './host'
const f = vi.hoisted(() => {
  function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    return { promise, resolve }
  }
  return {
    init: vi.fn(),
    stop: vi.fn(),
    dispose: vi.fn(),
    quit: vi.fn(),
    keys: new Map<string, () => void>(),
    ready: deferred(),
    open: deferred()
  }
})
vi.mock('electron', () => ({
  app: { getPath: () => '/test', once: f.quit },
  globalShortcut: {
    unregister: (key: string) => f.keys.delete(key),
    register: (key: string, fn: () => void) => {
      f.keys.set(key, fn)
      if (f.keys.size === 2) f.ready.resolve()
      return true
    }
  }
}))
vi.mock('../services/storage', () => ({
  JsonStore: class {
    read = async () => ({ ...defaults })
  }
}))
vi.mock('./runtime', () => ({
  SkyRuntime: class {
    constructor() {
      f.init()
    }
    bar = { isDestroyed: () => false, webContents: { isDestroyed: () => false } }
    phase = () => 'open'
    open = () => f.open.promise
    stop = f.stop
    dispose = f.dispose
  }
}))
it('registers without loading SkyDive and serializes shortcut and footer requests; rejects foreign frames', async () => {
  const host = new SkyHost(() => null, {} as never)
  const handlers = new Map<string, Parameters<IpcMain['handle']>[1]>()
  host.register({} as never, {
    handle: (k, fn) => {
      handlers.set(k, fn)
    }
  })
  await f.ready.promise
  expect(f.init).not.toHaveBeenCalled()
  expect(host.codingTools('closed')).toEqual([])
  expect((await host.command([{ op: 'status' }])).phase).toBe('closed')
  const pending = host.command([{ op: 'toggle' }])
  f.keys.get(defaults.wake)!()
  expect((await host.command([{ op: 'status' }])).phase).toBe('starting')
  f.open.resolve()
  await pending
  expect(f.init).toHaveBeenCalledOnce()
  expect((await host.command([{ op: 'status' }])).phase).toBe('open')
  for (const channel of [IPC_INVOKE.skyBar, IPC_INVOKE.skyVoice])
    await expect(
      handlers.get(channel)!({ sender: {} } as never, { op: 'prepare' })
    ).rejects.toThrow('Untrusted')
  f.keys.get(defaults.emergency)!()
  expect(f.stop).toHaveBeenCalledOnce()
  f.keys.get(defaults.wake)!()
  expect(f.dispose).toHaveBeenCalledOnce()
  expect((await host.command([{ op: 'status' }])).phase).toBe('closed')
  f.quit.mock.calls[0][1]()
  expect(f.keys.size).toBe(0)
})
