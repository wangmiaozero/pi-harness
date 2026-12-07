import { expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerVideoRequests } from './register-video-requests'
import type { IpcHandleRegistrar } from './trusted-ipc'

it('validates video inputs and cancels only the matching generation', async () => {
  const handlers = new Map<string, (_event: unknown, input?: unknown) => Promise<unknown>>()
  const ipc = {
    handle: (channel: string, handler: never) => handlers.set(channel, handler)
  } as IpcHandleRegistrar
  const generate = vi.fn(async (_input: unknown, signal?: AbortSignal) => {
    if (signal) {
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
      )
    }
    return { task: { operationId: 'op', status: 'pending' }, resolved: {} }
  })
  const query = vi.fn(async (operationId: string) => ({ task: { operationId, status: 'completed' }, resolved: {} }))
  const list = vi.fn(async (_limit?: number) => [])
  registerVideoRequests(ipc, (run) => run(), { generate, query, list } as never)

  const run = (input: unknown) => handlers.get(IPC_INVOKE.videoGenerate)!(null, input)
  const cancel = (input: unknown) => handlers.get(IPC_INVOKE.videoCancel)!(null, input)
  const taskQuery = (input: unknown) => handlers.get(IPC_INVOKE.videoQuery)!(null, input)
  const taskList = (input: unknown) => handlers.get(IPC_INVOKE.videoList)!(null, input)

  await expect(run({ prompt: 'x', requestId: 'nope' })).rejects.toThrow('Invalid video request ID')
  await expect(cancel('bad-id')).rejects.toThrow('Invalid video request ID')
  await expect(taskQuery({ operationId: '../../etc/passwd' })).rejects.toThrow(
    'Invalid video task query'
  )
  await expect(taskQuery({ operationId: 'op', extra: true })).rejects.toThrow(
    'Invalid video task query'
  )
  await expect(taskList({ limit: 0 })).rejects.toThrow('Invalid video task list query')
  expect(generate).not.toHaveBeenCalled()

  const requestId = crypto.randomUUID()
  const pending = run({ prompt: 'x', requestId })
  await expect(run({ prompt: 'x', requestId })).rejects.toThrow('already running')
  await cancel(crypto.randomUUID())
  expect(generate.mock.calls[0]?.[1]?.aborted).toBe(false)
  await cancel(requestId)
  await expect(pending).rejects.toThrow('cancelled')
  expect(generate.mock.calls[0]?.[1]?.aborted).toBe(true)

  const operationId = '11111111-1111-4111-8111-111111111111'
  await expect(taskQuery({ operationId })).resolves.toMatchObject({
    task: { operationId, status: 'completed' }
  })
  await expect(taskList({ limit: 5 })).resolves.toEqual([])
})
