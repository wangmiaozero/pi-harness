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
    { text, skill: null, chatRef: null, images: [], mode: 'agent' },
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
  return send.mock.calls.map((call) => [call[2], call[7]])
}

describe('composer task queue', () => {
  it('keeps items while the task runs and sends them one at a time as each run finishes', async () => {
    const { agent, queue, send } = setup()
    queue.enqueue('session-1', ...entry('first'))
    queue.enqueue('session-1', ...entry('second'))
    await flushPromises()
    expect(send).not.toHaveBeenCalled()

    agent.runningIds = []
    await flushPromises()
    expect(sentTexts(send)).toEqual([['runtime:first', 'followUp']])
    expect(send.mock.calls[0]).toEqual([
      'session-1',
      null,
      'runtime:first',
      'full',
      [],
      'first',
      'auto',
      'followUp'
    ])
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

  it('puts a failed item back at the front and pauses instead of retrying in a loop', async () => {
    const { agent, queue, send } = setup()
    send.mockImplementation(async () => {
      agent.error = 'Provider unavailable'
      return 'session-1'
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

  it('keeps an item when the session is still applying tool changes', async () => {
    const { agent, queue, send } = setup()
    const item = queue.enqueue('session-1', ...entry('first'))
    vi.spyOn(agent, 'isApplyingTools').mockReturnValue(true)
    await expect(queue.runNow('session-1', item.id)).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(queue.itemsFor('session-1')).toHaveLength(1)
  })
})
