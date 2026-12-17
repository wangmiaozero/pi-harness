import { describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { ValidationError } from '../services/errors'
import { registerValidatedIpc } from './validated-ipc'

function fixture() {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
  const source = {
    handle: (channel: string, listener: never) => handlers.set(channel, listener)
  }
  const event = { sender: {}, senderFrame: {} } as unknown as IpcMainInvokeEvent
  const run = (channel: string, ...args: unknown[]) => handlers.get(channel)!(event, ...args)
  return { source, event, run }
}

describe('validated IPC registration', () => {
  it('validates each positional argument with its own failure message', async () => {
    const { source, event, run } = fixture()
    const wrap = async <T>(run: () => Promise<T>) => run()
    const action = vi.fn((_event, input, enabled) => (enabled ? input.name : 'off'))
    registerValidatedIpc(
      source as never,
      wrap,
      'channel',
      [
        { schema: z.object({ name: z.string() }).strict(), message: 'Invalid request input' },
        { schema: z.boolean(), message: 'Invalid request state' }
      ],
      action
    )

    await expect(run('channel', 'bad', true)).rejects.toThrow('Invalid request input')
    await expect(run('channel', { name: 'x' }, 'true')).rejects.toThrow('Invalid request state')
    await expect(run('channel', { name: 'x' })).rejects.toThrow('Invalid request state')
    expect(action).not.toHaveBeenCalled()

    await expect(run('channel', { name: 'x' }, true, 'extra')).resolves.toBe('x')
    expect(action.mock.calls).toEqual([[event, { name: 'x' }, true]])
  })

  it('validates the whole argument set with one schema, including no-argument channels', async () => {
    const { source, event, run } = fixture()
    const action = vi.fn((_event, parsed) => parsed[0])
    registerValidatedIpc(
      source as never,
      async (run) => run(),
      'channel',
      [{ args: z.tuple([z.string()]), message: 'Invalid request arguments' }],
      action
    )
    const silent = vi.fn((_event) => 'done')
    registerValidatedIpc(
      source as never,
      async (run) => run(),
      'silent',
      [{ args: z.tuple([]), message: 'Invalid request arguments' }],
      silent
    )

    await expect(run('channel', 'value')).resolves.toBe('value')
    expect(action.mock.calls).toEqual([[event, ['value']]])
    await expect(run('channel', 'a', 'b')).rejects.toThrow('Invalid request arguments')
    await expect(run('silent')).resolves.toBe('done')
    await expect(run('silent', 'surplus')).rejects.toThrow('Invalid request arguments')
  })

  it('registers no-parameter channels without adding validation', async () => {
    const { source, event, run } = fixture()
    const action = vi.fn((_event) => 'done')
    registerValidatedIpc(source as never, async (run) => run(), 'channel', [], action)

    await expect(run('channel')).resolves.toBe('done')
    await expect(run('channel', 'ignored', 'still ignored')).resolves.toBe('done')
    expect(action.mock.calls).toEqual([[event], [event]])
  })

  it('passes the invoke event to actions that need it', async () => {
    const { source, event, run } = fixture()
    const action = vi.fn((invoked: IpcMainInvokeEvent) => invoked.senderFrame)
    registerValidatedIpc(source as never, async (run) => run(), 'channel', [], action)

    await expect(run('channel')).resolves.toBe(event.senderFrame)
    expect(action).toHaveBeenCalledOnce()
    expect(action).toHaveBeenCalledWith(event)
  })

  it('forwards unvalidated input through the registered action', async () => {
    const { source, run } = fixture()
    const action = vi.fn((_event, input) => input)
    registerValidatedIpc(
      source as never,
      async (run) => run(),
      'channel',
      [{ preprocess: (input) => input }],
      action
    )

    await expect(run('channel', { anything: 'goes through' })).resolves.toEqual({
      anything: 'goes through'
    })
    expect(action.mock.calls).toEqual([[expect.anything(), { anything: 'goes through' }]])
  })

  it('applies a custom preprocess before calling the action', async () => {
    const { source, run } = fixture()
    const action = vi.fn((_event, parsed) => parsed)
    registerValidatedIpc(
      source as never,
      async (run) => run(),
      'channel',
      [
        {
          preprocess: (input) => {
            const parsed = z.object({ id: z.string() }).safeParse(input)
            if (!parsed.success) throw new ValidationError('Invalid request ID')
            return { ...parsed.data, reshaped: true }
          }
        }
      ],
      action
    )

    await expect(run('channel', { nope: true })).rejects.toThrow(ValidationError)
    await expect(run('channel', { nope: true })).rejects.toThrow('Invalid request ID')
    await expect(run('channel', { id: 'a' })).resolves.toEqual({ id: 'a', reshaped: true })
    expect(action).toHaveBeenCalledOnce()
  })

  it('validates inside the wrap callback so failures keep its error handling', async () => {
    const { source, run } = fixture()
    const wrap = vi.fn(async <T>(run: () => Promise<T>) => run())
    registerValidatedIpc(
      source as never,
      wrap,
      'channel',
      [{ schema: z.string(), message: 'Invalid request input' }],
      () => 'ok'
    )

    await expect(run('channel', 42)).rejects.toThrow('Invalid request input')
    expect(wrap).toHaveBeenCalledOnce()
    await expect(run('channel', 'fine')).resolves.toBe('ok')
    expect(wrap).toHaveBeenCalledTimes(2)
  })
})
