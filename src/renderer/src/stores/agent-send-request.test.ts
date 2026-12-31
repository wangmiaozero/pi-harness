// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import { useAgentStore } from './agent'
import { useWorkspaceStore } from './workspace'
import {
  useComposerQueueStore,
  type QueuedComposerDraft,
  type QueuedComposerRequest
} from './composer-queue'

const sessionId = 'session-1'
const message = 'check the docs'
const displayMessage = 'check the docs'

const draft: QueuedComposerDraft = {
  text: message,
  skill: null,
  images: [],
  mode: 'agent'
}

function queuedRequest(
  projectReferences?: QueuedComposerRequest['projectReferences']
): QueuedComposerRequest {
  return {
    runtimeText: message,
    displayText: displayMessage,
    images: [],
    preset: 'full',
    ...(projectReferences ? { projectReferences } : {})
  }
}

const references = {
  cwd: '/code/project',
  items: [{ kind: 'file' as const, path: 'src/main.ts' }]
}

function mountBridge(busy: boolean) {
  const start = vi.fn().mockResolvedValue({ sessionId, cwd: '/code/project' })
  const prompt = vi.fn().mockResolvedValue(null)
  const setPermissionMode = vi.fn().mockResolvedValue(undefined)
  window.piSwitch = {
    on: vi.fn(() => () => undefined),
    sessions: { delete: vi.fn().mockResolvedValue(undefined) },
    agent: {
      state: vi.fn().mockResolvedValue({
        sessionId,
        isStreaming: busy,
        isPromptRunning: busy,
        status: busy ? 'running' : 'idle'
      }),
      start,
      prompt,
      setPermissionMode
    }
  } as unknown as PiSwitchAPI
  return { start, prompt, setPermissionMode }
}

type Outgoing = {
  start?: Parameters<PiSwitchAPI['agent']['start']>[0]
  prompt?: Parameters<PiSwitchAPI['agent']['prompt']>[0]
  startCalls: number
  promptCalls: number
  startOrder: number
  promptOrder: number
}

function capture(
  bridge: ReturnType<typeof mountBridge>,
  prompt: Parameters<PiSwitchAPI['agent']['prompt']>[0] | undefined
): Outgoing {
  return {
    start: bridge.start.mock.calls[0]?.[0],
    prompt,
    startCalls: bridge.start.mock.calls.length,
    promptCalls: bridge.prompt.mock.calls.length,
    startOrder: bridge.start.mock.invocationCallOrder[0] ?? 0,
    promptOrder: bridge.prompt.mock.invocationCallOrder[0] ?? 0
  }
}

async function directRun(
  busyBehavior: 'steer' | 'followUp',
  projectReferences?: QueuedComposerRequest['projectReferences']
): Promise<Outgoing> {
  setActivePinia(createPinia())
  const busy = busyBehavior === 'steer'
  const bridge = mountBridge(busy)
  const agent = useAgentStore()
  await agent.send({
    sessionId,
    cwd: '/code/project',
    message,
    preset: 'full',
    images: [],
    displayMessage,
    permissionMode: 'auto',
    busyBehavior,
    ...(projectReferences ? { projectReferences } : {})
  })
  return capture(bridge, bridge.prompt.mock.calls[0]?.[0])
}

async function queuedRun(
  busyBehavior: 'steer' | 'followUp',
  projectReferences?: QueuedComposerRequest['projectReferences']
): Promise<Outgoing> {
  setActivePinia(createPinia())
  const busy = busyBehavior === 'steer'
  const bridge = mountBridge(busy)
  const agent = useAgentStore()
  const queue = useComposerQueueStore()
  // Keep the queue's own drain asleep while the item is enqueued, then let
  // runNow pick the requested busyBehavior.
  agent.runningIds = [sessionId]
  const item = queue.enqueue(sessionId, draft, queuedRequest(projectReferences))
  agent.runningIds = busyBehavior === 'steer' ? [sessionId] : []
  await queue.runNow(sessionId, item.id)
  return capture(bridge, bridge.prompt.mock.calls[0]?.[0])
}

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    }
  })
})

afterEach(() => {
  delete window.piSwitch
  vi.unstubAllGlobals()
})

describe('agent.send request object equivalence', () => {
  it.each([true, false])('isolates a late draft start across A/B/A (success: %s)', async (success) => {
    setActivePinia(createPinia())
    const bridge = mountBridge(false)
    const agent = useAgentStore()
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/a']
    workspace.workspaceFile = '/a.code-workspace'
    const bindSession = vi.fn().mockResolvedValue(undefined)
    Object.assign(window.piSwitch!, { workspace: { bindSession } })
    let finish!: () => void
    bridge.start.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ sessionId, cwd: '/code/a' })
        })
    )
    if (!success) bridge.prompt.mockRejectedValueOnce(new Error('late failure'))
    const sending = agent.send({ sessionId: null, cwd: '/code/a', message, preset: 'read-only' })
    await vi.waitFor(() => expect(bridge.start).toHaveBeenCalledOnce())
    workspace.projectRoots = ['/code/b']
    workspace.projectRoots = ['/code/a']
    agent.error = 'New draft error'
    agent.toolPreset = 'full'
    agent.messages = []
    finish()
    expect(await sending).toBe(success ? sessionId : null)
    expect(agent.isSessionLoaded(sessionId)).toBe(false)
    expect(agent.toolPreset).toBe('full')
    expect(agent.error).toBe('New draft error')
    expect(agent.messages).toEqual([])
    if (success) {
      expect(bindSession).toHaveBeenCalledWith(
        sessionId,
        '/a.code-workspace',
        [expect.objectContaining({ path: '/code/a' })],
        expect.any(String)
      )
    } else expect(bindSession).not.toHaveBeenCalled()
  })

  it('deletes a new session after first prompt rejection', async () => {
    setActivePinia(createPinia())
    const bridge = mountBridge(false)
    bridge.prompt.mockRejectedValueOnce(new Error('rejected'))
    await useAgentStore().send({ sessionId: null, cwd: references.cwd, message, preset: 'full', images: [] })
    expect(window.piSwitch!.sessions.delete).toHaveBeenCalledWith(sessionId)
  })

  it('sends session IDs while steering and idle and never retries a busy refusal as steering', async () => {
    const source = { kind: 'session' as const, sessionId: 'source', title: 'draft only', start: 0 }
    const selected = { cwd: references.cwd, items: [source] }
    expect((await directRun('steer', selected)).prompt).toMatchObject({
      streamingBehavior: 'steer',
      projectReferences: { items: [{ kind: 'session', sessionId: 'source' }] }
    })
    expect((await directRun('followUp', selected)).prompt?.projectReferences?.items).toEqual([
      { kind: 'session', sessionId: 'source' }
    ])
    setActivePinia(createPinia())
    const bridge = mountBridge(false)
    bridge.prompt.mockRejectedValueOnce(new Error('Agent is already processing'))
    const agent = useAgentStore()
    await agent.send({ sessionId, cwd: selected.cwd, message, images: [], preset: 'full', projectReferences: selected })
    expect(bridge.prompt).toHaveBeenCalledOnce()
    expect(agent.messages).toHaveLength(0)
  })

  it('sends the same prompt whether the draft goes direct or through the queue while busy', async () => {
    const direct = await directRun('steer')
    const queued = await queuedRun('steer')

    expect(direct.startCalls).toBe(0)
    expect(queued.startCalls).toBe(0)
    expect(direct.promptCalls).toBe(1)
    expect(queued.promptCalls).toBe(1)
    expect(queued.prompt).toEqual(direct.prompt)
    expect(direct.prompt).not.toHaveProperty('projectReferences')
  })

  it('starts and then prompts identically whether the draft goes direct or through the queue while idle', async () => {
    const direct = await directRun('followUp')
    const queued = await queuedRun('followUp')

    expect(direct.startCalls).toBe(1)
    expect(direct.promptCalls).toBe(1)
    expect(queued.startCalls).toBe(1)
    expect(queued.promptCalls).toBe(1)
    expect(direct.startOrder).toBeLessThan(direct.promptOrder)
    expect(queued.startOrder).toBeLessThan(queued.promptOrder)
    expect(queued.start).toEqual(direct.start)
    expect(queued.prompt).toEqual(direct.prompt)
    expect(direct.start).not.toHaveProperty('projectReferences')
  })
})

describe('agent.send projectReferences', () => {
  it('forwards project references on a direct send', async () => {
    const direct = await directRun('followUp', references)
    expect(direct.prompt).toEqual({
      sessionId,
      message,
      projectReferences: references
    })
  })

  it('forwards project references on a queued send', async () => {
    const queued = await queuedRun('followUp', references)
    expect(queued.prompt).toEqual({
      sessionId,
      message,
      projectReferences: references
    })
  })
})
