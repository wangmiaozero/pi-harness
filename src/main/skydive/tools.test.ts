import { describe, expect, it, vi } from 'vitest'
import { barCommand, defaults, preferences } from '@shared/skydive'
import { point, contains, decision, desktopTools, TaskGate } from './tools'

describe('SkyDive input boundary', () => {
  it('clamps normalized coordinates at edges on a display left of the primary', () => {
    const display = { x: -1440, y: -90, width: 1440, height: 900 }
    expect(point(display, 1000, 1000)).toEqual({ x: -1, y: 809 })
    expect(point(display, 500, 500)).toEqual({ x: -720, y: 360 })
    expect(contains(display, { x: 0, y: 50 })).toBe(false)
  })
  it('rejects shortcut collisions, invalid regions and extra IPC fields', () => {
    expect(barCommand.safeParse({ op: 'openPrivacy', target: 'accessibility' }).success).toBe(true)
    expect(barCommand.safeParse({ op: 'openPrivacy', target: 'https://example.com' }).success).toBe(
      false
    )
    expect(
      barCommand.safeParse({ op: 'openPrivacy', target: 'screen', url: 'other' }).success
    ).toBe(false)
    expect(preferences.parse(defaults)).toEqual(defaults)
    expect(preferences.safeParse({ ...defaults, wake: defaults.emergency }).success).toBe(false)
    expect(
      barCommand.safeParse({
        op: 'share',
        source: 'display:1',
        crop: { x: -1, y: 0, width: 1, height: 1 }
      }).success
    ).toBe(false)
    expect(
      barCommand.safeParse({ op: 'policy', mode: 'control', coding: true, approved: true }).success
    ).toBe(false)
  })
  it('bounds desktop layout updates and rejects invalid click-through input', () => {
    const rect = { x: 10, y: 20, width: 12, height: 15 }
    const layout = { op: 'surface', height: 96, regions: [rect] }
    expect(barCommand.safeParse(layout).success).toBe(true)
    expect(barCommand.safeParse({ ...layout, height: 5000 }).success).toBe(false)
    expect(barCommand.safeParse({ ...layout, regions: Array(17).fill(rect) }).success).toBe(false)
    expect(barCommand.safeParse({ ...layout, regions: [{ ...rect, x: -1 }] }).success).toBe(false)
    expect(barCommand.safeParse({ op: 'passThrough', enabled: 'false' }).success).toBe(false)
  })
  it('defaults old settings to full access and validates approval changes', () => {
    expect(preferences.strip().parse({ ...defaults, approval: undefined, top: false })).toEqual(
      defaults
    )
    expect(defaults.approval).toBe('auto')
    expect(barCommand.safeParse({ op: 'approval', value: 'ask' }).success).toBe(true)
    expect(barCommand.safeParse({ op: 'approval', value: 'always' }).success).toBe(false)
    expect(barCommand.safeParse({ op: 'approval', value: 'auto', coding: true }).success).toBe(
      false
    )
  })
  it('checks the scope before approvals and distinguishes direct shortcuts from model launches', () => {
    expect(decision('move', 'observe', 'auto', 'model')).toBe('deny')
    expect(decision('type', 'observe', 'auto', 'coding')).toBe('deny')
    expect(decision('launch', 'observe', 'auto', 'local')).toBe('deny')
    expect(decision('launch', 'control', 'accept-edits', 'local')).toBe('allow')
    expect(decision('search', 'control', 'accept-edits', 'local')).toBe('ask')
    expect(decision('scroll', 'control', 'ask', 'model')).toBe('ask')
    expect(decision('move', 'control', 'accept-edits', 'model')).toBe('allow')
    expect(decision('screenshot', 'observe', 'accept-edits', 'coding')).toBe('ask')
    for (const action of [
      'click',
      'keypress',
      'drag',
      'type',
      'launch',
      'list_windows',
      'focus_window'
    ] as const) {
      expect(decision(action, 'control', 'accept-edits', 'model')).toBe('ask')
      expect(decision(action, 'control', 'auto', 'model')).toBe('allow')
      expect(decision(action, 'control', 'auto', 'coding')).toBe('allow')
    }
  })
  it('validates each Pi invocation before dispatching any native events', async () => {
    const fn = vi.fn(async () => ({ text: 'OK' }))
    const tools = desktopTools(fn)
    const execute = (name: string, args: object) =>
      tools
        .find((t) => t.name === 'desktop_' + name)!
        .execute('id', args, undefined, undefined, {} as never)
    await expect(execute('click', { x: 1001, y: 2 })).rejects.toThrow()
    await expect(execute('type', { text: 'run\n' })).rejects.toThrow()
    await expect(execute('type', { text: 'a\u200bb' })).rejects.toThrow()
    await expect(execute('keypress', { text: 'Ctrl+!' })).rejects.toThrow()
    await expect(execute('keypress', { text: 'X'.repeat(49) })).rejects.toThrow()
    await expect(execute('launch', { text: '/usr/bin/sh' })).rejects.toThrow()
    expect(fn).not.toHaveBeenCalled()
    for (const name of ['desktop_type', 'desktop_keypress']) {
      expect(tools.find((t) => t.name === name)!.parameters).not.toHaveProperty(
        'properties.text.pattern'
      )
    }
    await execute('type', { text: '你好' })
    await execute('keypress', { text: 'Ctrl+A' })
    await execute('click', { x: 10, y: 300, button: 'right' })
    expect(fn).toHaveBeenCalledWith('click', { x: 10, y: 300, button: 'right' }, undefined)
  })
  it('rejects concurrency, cancels queued work and expires idle authorizations', async () => {
    vi.useFakeTimers()
    try {
      const gate = new TaskGate()
      const signal = gate.start(() => gate.cancel())
      const one = gate.run(signal, async () => 1)
      await expect(gate.run(signal, async () => 2)).rejects.toThrow('busy')
      await expect(one).resolves.toBe(1)
      const queued = gate.run(signal, async () => 2)
      gate.cancel()
      await expect(queued).rejects.toThrow()
      const next = gate.start(() => gate.cancel())
      vi.advanceTimersByTime(120000)
      expect(next.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
