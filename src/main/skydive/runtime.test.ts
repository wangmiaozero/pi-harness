import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { defaults, type Panel } from '@shared/skydive'
import { SkyRuntime } from './runtime'

const stub = vi.hoisted(() => ({
  raise: vi.fn(),
  save: vi.fn(async (_patch: Partial<typeof defaults>) => {}),
  access: vi.fn(() => ({
    control: true,
    screen: 'granted',
    mic: 'granted',
    privacyApp: 'Electron'
  })),
  openPrivacy: vi.fn(),
  launch: vi.fn(),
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
  screen: Object.assign(new EventEmitter(), { getCursorScreenPoint: () => ({ x: 100, y: 16 }) }),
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
    setShape = vi.fn()
    setIgnoreMouseEvents = vi.fn()
    getBounds = () => ({ x: 0, y: 0, width: 396, height: 180 })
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
  visibility: { everywhere: vi.fn(), onTop: stub.raise },
  Desktop: class {
    clear = vi.fn()
    list = async () => [{ id: 'display:1', label: 'mock display' }]
    select = vi.fn()
    open = stub.launch
    sample = stub.sample
    signature = 'observed'
    read = async () => 'mock frame'
    dispose = stub.dispose
    perform = stub.perform
    inspect = stub.inspect
    locate = vi.fn()
  }
}))
function setup(safe = true, approval = defaults.approval) {
  vi.clearAllMocks()
  return new SkyRuntime(
    { ...defaults, approval },
    {} as never,
    { prepare: async () => 'test-call', stop: stub.stop, screen: vi.fn() } as never,
    safe,
    vi.fn(),
    vi.fn(),
    stub.save
  )
}
function state(): Panel {
  return stub.send.mock.calls.filter((c) => c[1].op === 'panel').at(-1)![1].panel
}
async function enable(rt: SkyRuntime) {
  await rt.command({ op: 'sources' })
  await rt.command({ op: 'share', source: 'display:1' })
  await rt.command({ op: 'policy', mode: 'control', coding: true })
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
      await rt.command({ op: 'policy', mode: 'control', coding: false })
      expect(state().mode).toBe('control')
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
    const rt = setup(true, 'ask')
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
    const rt = setup(true, 'ask')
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

describe('built-in desktop commands', () => {
  it.each([
    ['打开浏览器', 'open', 'browser'],
    ['打开我本地电脑qq', 'open', 'qq'],
    ['打开浏览器,搜索b站', 'search', 'b站']
  ])('reviews %s locally without a model, camera or display', async (input, action, text) => {
    const rt = setup(true, 'ask')
    try {
      const task = rt['prompt'](input)
      expect(state().preview).toBeDefined()
      const id = state().preview!.id
      expect(stub.launch).not.toHaveBeenCalled()
      await rt.command({ op: 'answer', id, allow: true })
      await task
      expect(stub.launch).toHaveBeenCalledWith({ action, text }, expect.any(AbortSignal))
      expect(stub.inspect).not.toHaveBeenCalled()
      expect(stub.ask).not.toHaveBeenCalled()
      expect(state().chat.at(-1)?.role).toBe('local')
    } finally {
      rt.dispose()
    }
  })
})

it('rejects stale approvals, decline, stop and expired requests without launching', async () => {
  vi.useFakeTimers()
  const rt = setup(true, 'ask')
  try {
    const first = rt['prompt']('打开浏览器')
    const id = state().preview!.id
    await rt.command({ op: 'answer', id, allow: false })
    await first
    expect(state().issue).toBe('declined')
    const second = rt['prompt']('打开QQ')
    await rt.command({ op: 'answer', id, allow: true })
    expect(state().preview!.id).not.toBe(id)
    await rt.command({ op: 'stop' })
    await second
    const third = rt['prompt']('open chrome')
    vi.advanceTimersByTime(25000)
    await third
    expect(state().issue).toBe('declined')
    expect(stub.launch).not.toHaveBeenCalled()
    expect(stub.ask).not.toHaveBeenCalled()
  } finally {
    rt.dispose()
    vi.useRealTimers()
  }
})

it('keeps input and model tools behind screen sharing and respects observation mode', async () => {
  const rt = setup()
  try {
    await rt['prompt']('向下滚动')
    expect(state().issue).toBe('shareRequired')
    await expect(rt['tool']('launch', { text: 'qq' })).rejects.toThrow()
    await rt.command({ op: 'sources' })
    await rt.command({ op: 'share', source: 'display:1' })
    await rt['prompt']('打开浏览器')
    expect(state().issue).toBe('controlRequired')
    expect(stub.launch).not.toHaveBeenCalled()
    expect(stub.perform).not.toHaveBeenCalled()
    expect(stub.ask).not.toHaveBeenCalled()
  } finally {
    rt.dispose()
  }
})

it('reports failed launches without exposing the native error or trying a model', async () => {
  const rt = setup()
  try {
    stub.launch.mockRejectedValueOnce(new Error('private path'))
    await rt['prompt']('打开qq')
    expect(state().issue).toBe('openFailed')
    expect(JSON.stringify(state())).not.toContain('private path')
    expect(stub.launch).toHaveBeenCalledTimes(1)
    expect(stub.ask).not.toHaveBeenCalled()
  } finally {
    rt.dispose()
  }
})

it('restacks the bar after blur, restore and a lowered level without focusing the bar', async () => {
  const rt = setup()
  try {
    stub.raise.mockClear()
    rt.bar.emit('blur')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(stub.raise).toHaveBeenCalledWith(rt.bar)
    rt.bar.emit('restore')
    rt.bar.emit('always-on-top-changed', {}, false)
    expect(stub.raise).toHaveBeenCalledTimes(3)
    expect(rt.bar.focus).not.toHaveBeenCalled()
  } finally {
    rt.dispose()
  }
})

it('executes shortcuts and search immediately by default, with no sharing or pending prompt', async () => {
  const rt = setup()
  try {
    await rt['prompt']('打开浏览器')
    await rt['prompt']('打开浏览器,搜索b站')
    expect(stub.launch).toHaveBeenCalledTimes(2)
    expect(state().preview).toBeUndefined()
    expect(stub.inspect).not.toHaveBeenCalled()
    expect(stub.ask).not.toHaveBeenCalled()
  } finally {
    rt.dispose()
  }
})

it('uses full access for desktop input and opted-in Pi tools without exposing the raw frame', async () => {
  const rt = setup()
  try {
    await rt.command({ op: 'sources' })
    await rt.command({ op: 'share', source: 'display:1', mode: 'control' })
    expect(state().mode).toBe('control')
    expect(rt.codingTools('session')).toEqual([])
    await rt['prompt']('按下向右键')
    expect(stub.perform).toHaveBeenCalledWith(
      'keypress',
      { text: 'right' },
      expect.any(AbortSignal),
      true
    )
    stub.ask.mockImplementationOnce(async () => {
      await rt['tool']('click', { x: 30, y: 60 })
      return 'clicked'
    })
    await rt['prompt']('perform the next step')
    expect(stub.perform).toHaveBeenCalledWith(
      'click',
      { x: 30, y: 60 },
      expect.any(AbortSignal),
      true
    )
    expect(state().preview).toBeUndefined()
    await rt.command({ op: 'policy', mode: 'control', coding: true })
    const tool = rt.codingTools('session').find((t) => t.name === 'desktop_get_state')!
    const result = await tool.execute('read', {}, undefined, undefined, {} as never)
    expect(result.content).toEqual([{ type: 'text', text: 'controls' }])
    expect(state().preview).toBeUndefined()
  } finally {
    rt.dispose()
  }
})

it('discards stale approvals when switching and retains the old mode if saving fails', async () => {
  const rt = setup(true, 'ask')
  try {
    const task = rt['prompt']('打开QQ')
    const id = state().preview!.id
    await rt.command({ op: 'approval', value: 'accept-edits' })
    expect(stub.save).toHaveBeenCalledWith({ approval: 'accept-edits' })
    await rt.command({ op: 'answer', id, allow: true })
    await task
    expect(stub.launch).not.toHaveBeenCalled()
    expect(state().preview).toBeUndefined()
    stub.save.mockRejectedValueOnce(Error('write failed'))
    await expect(rt.command({ op: 'approval', value: 'auto' })).rejects.toThrow()
    expect(state().prefs.approval).toBe('accept-edits')
    await rt['prompt']('打开QQ')
    expect(stub.launch).toHaveBeenCalledOnce()
    const search = rt['prompt']('打开浏览器,搜索b站')
    expect(state().preview?.action).toBe('search')
    await rt.command({ op: 'approval', value: 'auto' })
    await search
    expect(stub.launch).toHaveBeenCalledOnce()
  } finally {
    rt.dispose()
  }
})

it('limits click-through to the floating layout and restores the entire panel on expansion', async () => {
  const rt = setup()
  try {
    const reply = { x: 128, y: 90, width: 110, height: 42 }
    const surface = { op: 'surface' as const, height: 180, regions: [reply] }
    await rt.command(surface)
    expect(rt['regions']).toContainEqual(reply)
    await rt.command({ op: 'passThrough', enabled: true })
    if (process.platform === 'linux')
      expect(rt.bar.setShape).toHaveBeenCalledWith(expect.arrayContaining([reply]))
    else expect(rt.bar.setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true })
    await rt.command({ op: 'expand', open: true })
    await rt.command(surface)
    await rt.command({ op: 'passThrough', enabled: true })
    expect(rt['regions']).toBeUndefined()
    if (process.platform === 'linux') expect(rt.bar.setShape).toHaveBeenLastCalledWith([])
    else expect(rt.bar.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false, { forward: true })
  } finally {
    rt.dispose()
  }
})
