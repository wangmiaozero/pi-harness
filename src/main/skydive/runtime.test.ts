import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { defaults, type Panel } from '@shared/skydive'
import { SkyRuntime } from './runtime'

const stub = vi.hoisted(() => ({
  access: vi.fn(() => ({
    control: true,
    screen: 'granted',
    mic: 'granted',
    privacyApp: 'Electron'
  })),
  openPrivacy: vi.fn(),
  dispose: vi.fn(),
  sample: vi.fn(),
  inspect: vi.fn(async () => ({ text: 'controls', jpeg: 'frame', signature: 'observed' })),
  ask: vi.fn(),
  perform: vi.fn(),
  stop: vi.fn(),
  send: vi.fn(),
  destroy: vi.fn()
}))
vi.mock('electron', () => ({
  screen: new EventEmitter(),
  BrowserWindow: class extends EventEmitter {
    webContents = {
      ...new EventEmitter(),
      on: vi.fn(),
      once: vi.fn(),
      send: stub.send,
      isDestroyed: () => false,
      setWindowOpenHandler: vi.fn()
    }
    focus = vi.fn()
    setContentProtection = vi.fn()
    setBounds = vi.fn()
    getBounds = vi.fn()
    isDestroyed = () => false
    isFocused = () => false
    destroy = stub.destroy
  }
}))
vi.mock('./brain', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./brain')>()),
  Brain: class {
    load = async () => [{ key: 'fixture/vision', vision: true }]
    ask = stub.ask
    reset = vi.fn()
  }
}))
vi.mock('./desktop', () => ({
  Takeover: class extends Error {},
  permissions: stub.access,
  openPrivacy: stub.openPrivacy,
  bounds: () => ({ fit: vi.fn() }),
  visibility: { everywhere: vi.fn(), onTop: vi.fn() },
  Desktop: class {
    clear = vi.fn()
    list = async () => [{ id: 'display:1', label: 'mock display' }]
    select = vi.fn()
    sample = stub.sample
    read = async () => 'mock frame'
    dispose = stub.dispose
    perform = stub.perform
    inspect = stub.inspect
    locate = vi.fn()
  }
}))
function setup(safe = true) {
  vi.clearAllMocks()
  return new SkyRuntime(
    defaults,
    {} as never,
    { prepare: async () => 'test-call', stop: stub.stop, screen: vi.fn() } as never,
    safe,
    vi.fn(),
    vi.fn(),
    vi.fn()
  )
}
function state(): Panel {
  return stub.send.mock.calls.filter((c) => c[1].op === 'panel').at(-1)![1].panel
}
async function enable(rt: SkyRuntime) {
  await rt.command({ op: 'sources' })
  await rt.command({ op: 'share', source: 'display:1' })
  await rt.command({ op: 'policy', mode: 'review', coding: true })
}
describe('SkyDive lifecycle', () => {
  it('guides only on missing permission, refreshes on focus and never auto-grants control', async () => {
    const rt = setup()
    const allowed = stub.access()
    try {
      stub.access.mockReturnValue({ ...allowed, control: false })
      await enable(rt)
      expect(state()).toMatchObject({ mode: 'observe', controlBlock: 'accessibility' })
      expect(state().issue).toBeUndefined()
      expect(stub.openPrivacy).not.toHaveBeenCalled()
      await rt.command({ op: 'openPrivacy', target: 'screen' })
      expect(stub.openPrivacy).not.toHaveBeenCalled()
      await rt.command({ op: 'openPrivacy', target: 'accessibility' })
      expect(stub.openPrivacy).toHaveBeenCalledWith('accessibility')
      await rt.command({ op: 'expand', open: true })
      stub.access.mockReturnValue(allowed)
      rt.bar.emit('focus')
      expect(state().controlBlock).toBeUndefined()
      expect(state().mode).toBe('observe')
      await rt.command({ op: 'policy', mode: 'review', coding: false })
      expect(state().mode).toBe('review')
      stub.access.mockReturnValue({ ...allowed, control: false })
      await rt.command({ op: 'checkPermissions' })
      expect(state().mode).toBe('observe')
      stub.access.mockReturnValue({ ...allowed, screen: 'denied' })
      rt.bar.emit('focus')
      expect(state()).toMatchObject({ source: '', issue: 'capture' })
      await rt.command({ op: 'openPrivacy', target: 'screen' })
      expect(stub.openPrivacy).toHaveBeenLastCalledWith('screen')
      stub.access.mockReturnValue(allowed)
      await rt.command({ op: 'checkPermissions' })
      expect(state().issue).toBeUndefined()
      expect(state().source).toBe('')
    } finally {
      stub.access.mockReturnValue(allowed)
      rt.dispose()
    }
  })
  it('does not capture at startup and fails closed without an emergency key', async () => {
    const rt = setup(false)
    try {
      expect(stub.sample).not.toHaveBeenCalled()
      expect(rt.codingTools('one')).toEqual([])
      await enable(rt)
      expect(state().mode).toBe('observe')
      expect(state().issue).toBe('shortcut')
      expect(state().controlBlock).toBe('emergency')
      expect(rt.codingTools('one')).toEqual([])
    } finally {
      rt.dispose()
    }
  })
  it('cancels pending approval on pause, rejects stale tools and releases the mic and display', async () => {
    const rt = setup()
    try {
      await enable(rt)
      await rt.audio({ op: 'prepare' })
      expect(rt.voiceEvent({ kind: 'ready', callId: 'different' })).toBe(false)
      expect(rt.voiceEvent({ kind: 'ready', callId: 'test-call' })).toBe(true)
      expect(rt.phase()).toBe('listening')
      const get = (session: string) =>
        rt.codingTools(session).find((t) => t.name === 'desktop_get_state')!
      const first = get('first')
      const run = (tool: typeof first) => tool.execute('id', {}, undefined, undefined, {} as never)
      const result = run(first)
      expect(state().preview?.action).toBe('get_state')
      await expect(run(get('second'))).rejects.toThrow('unavailable')
      await rt.command({ op: 'answer', id: 'stale', allow: true })
      expect(state().preview).toBeDefined()
      await rt.command({ op: 'pause' })
      await expect(result).rejects.toThrow()
      expect(rt.phase()).toBe('paused')
      expect(state().preview).toBeUndefined()
      expect(state().source).toBe('')
      expect(stub.stop).toHaveBeenCalledWith('test-call')
      expect(stub.perform).not.toHaveBeenCalled()
      await expect(run(first)).rejects.toThrow()
    } finally {
      rt.dispose()
    }
    expect(stub.destroy).toHaveBeenCalledOnce()
  })
  it('distinguishes capture and model errors and accepts the next prompt on the same share', async () => {
    const rt = setup()
    try {
      await enable(rt)
      stub.inspect.mockRejectedValueOnce(new Error('private window title'))
      await rt['prompt']('first')
      expect(state().issue).toBe('capture')
      expect(stub.ask).not.toHaveBeenCalled()
      stub.ask.mockRejectedValueOnce(new Error('private provider response'))
      await rt['prompt']('second')
      expect(state()).toMatchObject({ phase: 'error', issue: 'replyFailed' })
      expect(JSON.stringify(state())).not.toContain('private')
      stub.ask.mockResolvedValueOnce('hello')
      await rt['prompt']('third')
      expect(stub.ask).toHaveBeenLastCalledWith(
        'fixture/vision',
        'third',
        'frame',
        expect.any(AbortSignal)
      )
      expect(state().issue).toBeUndefined()
      expect(state().phase).toBe('open')
      expect(state().chat.at(-1)).toEqual({ role: 'assistant', text: 'hello' })
    } finally {
      rt.dispose()
    }
  })
  it('requires a matching review ID and strips frames from coding results', async () => {
    const rt = setup()
    try {
      await enable(rt)
      const action = rt.codingTools('my-session').find((t) => t.name === 'desktop_get_state')!
      const work = action.execute('request', {}, undefined, undefined, {} as never)
      await rt.command({ op: 'answer', id: state().preview!.id, allow: true })
      expect((await work).content).toEqual([{ type: 'text', text: 'controls' }])
      rt.stop()
      expect(rt.codingTools('my-session')).toEqual([])
      expect(state().source).toBe('')
    } finally {
      rt.dispose()
    }
  })
})
