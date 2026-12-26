// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import { useAgentStore } from './agent'
import {
  useComposerQueueStore,
  type QueuedComposerDraft,
  type QueuedComposerRequest
} from './composer-queue'

beforeEach(() => {
  setActivePinia(createPinia())
  window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
})

afterEach(() => {
  delete window.piSwitch
  vi.restoreAllMocks()
})

function entry(text: string): [QueuedComposerDraft, QueuedComposerRequest] {
  return [
    { text, skill: null, images: [], mode: 'agent' },
    { runtimeText: `runtime:${text}`, displayText: text, images: [], preset: 'full' }
  ]
}

function setup() {
  const agent = useAgentStore()
  const queue = useComposerQueueStore()
  const send = vi.spyOn(agent, 'send').mockResolvedValue('session-1')
  agent.runningIds = ['session-1']
  return { agent, queue, send }
}

function sentTexts(send: ReturnType<typeof setup>['send']) {
  return send.mock.calls.map((call) => [call[0].message, call[0].busyBehavior])
}

describe('composer task queue', () => {
  it.each(['cancel', 'run'] as const)('releases a failed edit on %s', async (action) => {
    const { agent, queue, send } = setup()
    send.mockResolvedValueOnce(null)
    const first = queue.enqueue('session-1', ...entry('A'))
    const next = queue.enqueue('session-1', ...entry('B'))
    agent.runningIds = []
    await flushPromises()
    queue.remove('session-1', first.id, 'edit')
    if (action === 'cancel') queue.cancelEdit('session-1')
    else await queue.runNow('session-1', next.id)
    await flushPromises()
    expect(queue.isEditing('session-1')).toBe(false)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0].message).toBe('runtime:B')
  })

  it('keeps items while the task runs and sends them one at a time as each run finishes', async () => {
    const { agent, queue, send } = setup()
    queue.enqueue('session-1', ...entry('first'))
    queue.enqueue('session-1', ...entry('second'))
    await flushPromises()
    expect(send).not.toHaveBeenCalled()

    agent.runningIds = []
    await flushPromises()
    expect(sentTexts(send)).toEqual([['runtime:first', 'followUp']])
    expect(send).toHaveBeenCalledWith({
      sessionId: 'session-1',
      cwd: null,
      message: 'runtime:first',
      preset: 'full',
      images: [],
      displayMessage: 'first',
      permissionMode: 'auto',
      busyBehavior: 'followUp'
    })
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual(['second'])

    agent.runningIds = ['session-1']
    await flushPromises()
    agent.runningIds = []
    await flushPromises()
    expect(sentTexts(send)).toEqual([
      ['runtime:first', 'followUp'],
      ['runtime:second', 'followUp']
    ])
    expect(queue.itemsFor('session-1')).toEqual([])
  })

  it('sends right away when queued while the session is idle', async () => {
    const { agent, queue, send } = setup()
    agent.runningIds = []
    queue.enqueue('session-1', ...entry('now'))
    await flushPromises()
    expect(sentTexts(send)).toEqual([['runtime:now', 'followUp']])
  })

  it('steers a running task when an item is sent now and keeps the rest in order', async () => {
    const { queue, send } = setup()
    const first = queue.enqueue('session-1', ...entry('first'))
    const second = queue.enqueue('session-1', ...entry('second'))
    queue.enqueue('session-1', ...entry('third'))

    await expect(queue.runNow('session-1', second.id)).resolves.toBe(true)
    expect(sentTexts(send)).toEqual([['runtime:second', 'steer']])
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual([
      'first',
      'third'
    ])

    expect(queue.remove('session-1', first.id)?.draft.text).toBe('first')
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual(['third'])
  })

  it('pauses after the user stops a task until a new run starts', async () => {
    const { agent, queue, send } = setup()
    queue.enqueue('session-1', ...entry('later'))
    queue.pause('session-1')
    expect(queue.isPaused('session-1')).toBe(true)

    agent.runningIds = []
    await flushPromises()
    expect(send).not.toHaveBeenCalled()

    agent.runningIds = ['session-1']
    await flushPromises()
    expect(queue.isPaused('session-1')).toBe(false)
    agent.runningIds = []
    await flushPromises()
    expect(sentTexts(send)).toEqual([['runtime:later', 'followUp']])
  })

  it('sends a running-task item now even when an unrelated error lands during the send', async () => {
    const { agent, queue, send } = setup()
    send.mockImplementation(async () => {
      // A different event from the running task writes the shared store error
      // while the steer request for the queued item is still in flight.
      agent.error = 'The running task hit a provider error'
      return 'session-1'
    })
    const item = queue.enqueue('session-1', ...entry('now'))
    await flushPromises()

    await expect(queue.runNow('session-1', item.id)).resolves.toBe(true)
    expect(sentTexts(send)).toEqual([['runtime:now', 'steer']])
    expect(queue.itemsFor('session-1')).toEqual([])
    expect(queue.isPaused('session-1')).toBe(false)
  })

  it('sends a queued item as a normal new task when the session is idle', async () => {
    const { agent, queue, send } = setup()
    const isBusy = vi.spyOn(agent, 'isBusy').mockReturnValue(true)
    const item = queue.enqueue('session-1', ...entry('now'))
    await flushPromises()
    expect(send).not.toHaveBeenCalled()

    isBusy.mockReturnValue(false)
    await expect(queue.runNow('session-1', item.id)).resolves.toBe(true)
    expect(sentTexts(send)).toEqual([['runtime:now', 'followUp']])
    expect(queue.itemsFor('session-1')).toEqual([])
  })

  it('puts a failed item back at the front and pauses instead of retrying in a loop', async () => {
    const { agent, queue, send } = setup()
    send.mockImplementation(async () => {
      throw new Error('Provider unavailable')
    })
    queue.enqueue('session-1', ...entry('first'))
    queue.enqueue('session-1', ...entry('second'))

    agent.runningIds = []
    await flushPromises()
    expect(send).toHaveBeenCalledTimes(1)
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual([
      'first',
      'second'
    ])
    expect(queue.isPaused('session-1')).toBe(true)
  })

  it('puts a sent-now item back at the front and pauses when its own send fails', async () => {
    // The real agent store reports a caught failure as a null return, not a throw.
    window.piSwitch = {
      on: vi.fn(() => () => undefined),
      agent: { state: vi.fn().mockRejectedValue(new Error('Runtime unavailable')) }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    const queue = useComposerQueueStore()
    agent.runningIds = ['session-1']
    queue.enqueue('session-1', ...entry('first'))
    const now = queue.enqueue('session-1', ...entry('now'))
    queue.enqueue('session-1', ...entry('second'))

    await expect(queue.runNow('session-1', now.id)).resolves.toBe(false)
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual([
      'now',
      'first',
      'second'
    ])
    expect(queue.isPaused('session-1')).toBe(true)
  })

  it('locks dispatch per session and preserves a failed head across unrelated activity', async () => {
    const { agent, queue, send } = setup()
    const head = queue.enqueue('session-1', ...entry('first'))
    const tail = queue.enqueue('session-1', ...entry('later'))
    send.mockResolvedValueOnce(null)
    const attempt = queue.runNow('session-1', head.id)
    expect(await queue.runNow('session-1', tail.id)).toBe(false)
    expect(await attempt).toBe(false)
    agent.runningIds = []
    await flushPromises()
    agent.runningIds = ['session-1']
    queue.enqueue('session-1', ...entry('third'))
    await flushPromises()
    agent.runningIds = []
    await flushPromises()
    expect(send).toHaveBeenCalledOnce()
    expect(await queue.runNow('session-1', tail.id)).toBe(false)
    queue.remove('session-1', head.id, 'edit')
    queue.enqueue('session-2', ...entry('independent'))
    queue.enqueue('session-1', ...entry('fixed'))
    await flushPromises()
    expect(send.mock.calls.map(([input]) => [input.sessionId, input.message])).toEqual([
      ['session-1', 'runtime:first'],
      ['session-2', 'runtime:independent'],
      ['session-1', 'runtime:fixed']
    ])
    expect(queue.itemsFor('session-1')[0].id).toBe(tail.id)
  })

  it('keeps an item when the session is still applying tool changes', async () => {
    const { agent, queue, send } = setup()
    const item = queue.enqueue('session-1', ...entry('first'))
    vi.spyOn(agent, 'isApplyingTools').mockReturnValue(true)
    await expect(queue.runNow('session-1', item.id)).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(queue.itemsFor('session-1')).toHaveLength(1)
  })
})
