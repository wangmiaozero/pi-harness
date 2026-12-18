import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import { useAgentStore } from './agent'
import { useChatGptAccounts } from './chatgpt-accounts'
import { useModelsStore } from './models'
import { useSessionStore } from './sessions'
import { useWorkspaceStore } from './workspace'
import { useImageStudio } from '@renderer/features/image-studio/store'
import { i18n } from '@renderer/i18n'
import { IMAGE_ERROR_CODES, type ImageErrorCode } from '@shared/workspace/image-error-codes'
import {
  MAX_ATTACHED_IMAGES,
  MAX_ATTACHED_IMAGE_BYTES
} from '@shared/workspace/image-attachments'
import type { AgentMessage } from '@shared/types/workspace'
describe('agent store new-session handshake', () => {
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
    setActivePinia(createPinia())
  })

  afterEach(() => {
    delete window.piSwitch
  })

  it('passes an account draft model to Pi without changing the native default model', async () => {
    const start = vi.fn(async (_input: Parameters<PiSwitchAPI['agent']['start']>[0]) => ({
      sessionId: 'account-session',
      cwd: '/code/project'
    }))
    const setActive = vi.fn()
    window.piSwitch = {
      agent: { start, prompt: vi.fn(async () => undefined) },
      models: { setActive }
    } as unknown as PiSwitchAPI
    const provider = 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a'
    useChatGptAccounts().draftModel = { provider, modelId: 'fixture-model' }
    await useAgentStore().send({
      sessionId: null,
      cwd: '/code/project',
      message: 'hello',
      preset: 'default'
    })
    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        provider,
        modelId: 'fixture-model'
      })
    )
    expect(setActive).not.toHaveBeenCalled()
  })

  it('returns null when its own send fails so a caller can tell this failure apart', async () => {
    window.piSwitch = {
      agent: { state: vi.fn().mockRejectedValue(new Error('Runtime unavailable')) }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    await expect(
      agent.send({
        sessionId: 'existing',
        cwd: '/code/project',
        message: 'hello',
        preset: 'default'
      })
    ).resolves.toBeNull()
    expect(agent.error).toBeTruthy()
  })

  it('starts a new chat with the recommended untested model for a connected account', async () => {
    const start = vi.fn<PiSwitchAPI['agent']['start']>().mockResolvedValue({
      sessionId: 'account-session',
      cwd: '/code/project'
    })
    const provider = 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a'
    const model = {
      id: 'gpt-6.1-sol',
      name: 'GPT-6.1 Sol',
      verified: false,
      reasoning: true,
      vision: true
    }
    const chatGpt = vi.fn<PiSwitchAPI['accounts']['chatGpt']>().mockResolvedValue([
      {
        id: provider,
        label: 'Account',
        status: 'authorized',
        recommendedModelId: model.id,
        models: [model]
      }
    ])
    window.piSwitch = {
      agent: { start, prompt: vi.fn(async () => undefined) },
      accounts: { chatGpt }
    } as unknown as PiSwitchAPI
    await useAgentStore().send({
      sessionId: null,
      cwd: '/code/project',
      message: 'hello',
      preset: 'default'
    })
    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider, modelId: model.id })
    )
    expect(start.mock.calls[0][0]).not.toHaveProperty('chatGptDefault')
  })

  it('keeps an early streamed reply when navigation loads the newly created session', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn(async () => {
          onAgentEvent?.([
            {
              sessionId: 'session-new',
              event: {
                type: 'message_start',
                message: { role: 'assistant', model: 'm', provider: 'p', content: [] }
              }
            },
            {
              sessionId: 'session-new',
              event: {
                type: 'message_update',
                assistantMessageEvent: { type: 'text_start', contentIndex: 0 }
              }
            },
            {
              sessionId: 'session-new',
              event: {
                type: 'message_update',
                assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'Early reply' }
              }
            }
          ])
        }),
        state: vi.fn().mockResolvedValue({ isStreaming: true, isPromptRunning: true }),
        command: vi.fn().mockResolvedValue([]),
        running: vi.fn().mockResolvedValue(['session-new'])
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    const id = await agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: 'hello',
      preset: 'default'
    })
    if (!id) throw new Error('Expected the new session id')
    await agent.load(id)
    expect(agent.streaming.streamingMessage?.content).toEqual([
      { type: 'text', text: 'Early reply' }
    ])
    await agent.load(null)
    expect(agent.streaming.streamingMessage).toBeNull()
  })

  it('registers the session id before sending the first prompt', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    window.piSwitch = {
      agent: { start, prompt }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    const sessions = useSessionStore()
    const sessionId = await agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: 'hello',
      preset: 'default'
    })

    expect(sessionId).toBe('session-new')
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/code/project', toolNames: expect.any(Array) })
    )
    expect(start.mock.calls[0]?.[0]).not.toHaveProperty('message')
    expect(prompt).toHaveBeenCalledWith({ sessionId: 'session-new', message: 'hello' })
    expect(sessions.items[0]).toMatchObject({ id: 'session-new', transient: true })
  })

  it('binds a new session to the project it was sent from when the user switches away before Pi starts', async () => {
    let resolveStart!: (value: { sessionId: string; cwd: string }) => void
    const start = vi.fn(
      () =>
        new Promise<{ sessionId: string; cwd: string }>((resolve) => {
          resolveStart = resolve
        })
    )
    const bindSession = vi.fn().mockResolvedValue(undefined)
    window.piSwitch = {
      agent: { start, prompt: vi.fn().mockResolvedValue(null) },
      workspace: { bindSession, sync: vi.fn().mockResolvedValue({ folders: [], name: '' }) }
    } as unknown as PiSwitchAPI

    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/first']
    workspace.pickedCwd = '/code/first'
    const agent = useAgentStore()
    const sending = agent.send(null, '/code/first', 'hello', 'default')

    // The user switches to another project while Pi is still starting.
    workspace.projectRoots = ['/code/second']
    workspace.pickedCwd = '/code/second'
    resolveStart({ sessionId: 'first-session', cwd: '/code/first' })
    await sending
    await vi.waitFor(() => expect(bindSession).toHaveBeenCalled())

    expect(bindSession).toHaveBeenCalledWith(
      'first-session',
      'session:first-session',
      [expect.objectContaining({ path: '/code/first', role: 'main' })],
      expect.any(String)
    )
    expect(useSessionStore().items[0]).toMatchObject({ id: 'first-session', cwd: '/code/first' })
  })

  it.each([false, true])(
    'reconciles the first user message after a native system message (image: %s)',
    async (withImage) => {
      let onAgentEvent: ((payload: unknown) => void) | undefined
      const image = { type: 'image' as const, data: 'TQ==', mimeType: 'image/png' }
      window.piSwitch = {
        on: vi.fn((name: string, listener: (payload: unknown) => void) => {
          if (name === 'agent-event') onAgentEvent = listener
          return () => undefined
        }),
        agent: {
          start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
          prompt: vi.fn().mockResolvedValue(null)
        }
      } as unknown as PiSwitchAPI
      const agent = useAgentStore()
      agent.setupListeners()
      await agent.send({
        sessionId: null,
        cwd: '/code/project',
        message: 'hello',
        preset: 'default',
        images: withImage ? [image] : []
      })
      const completed: AgentMessage = {
        role: 'user',
        content: [{ type: 'text', text: 'hello' }, ...(withImage ? [image] : [])],
        timestamp: 1234
      }

      onAgentEvent?.([
        {
          sessionId: 'session-new',
          event: { type: 'message_end', message: { role: 'system', content: 'Native prompt' } }
        },
        { sessionId: 'session-new', event: { type: 'message_end', message: completed } }
      ])

      expect(agent.messages.filter((message) => message.role === 'user')).toEqual([completed])
      expect(agent.sessionStats?.userMessages).toBe(1)
    }
  )

  it('keeps separately submitted identical user messages', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue({ isPromptRunning: true })
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    for (const timestamp of [1234, 5678]) {
      await agent.send({
        sessionId: timestamp === 1234 ? null : 'session-new',
        cwd: '/code/project',
        message: 'hello',
        preset: 'default'
      })
      onAgentEvent?.({
        sessionId: 'session-new',
        event: {
          type: 'message_end',
          message: { role: 'user', content: [{ type: 'text', text: 'hello' }], timestamp }
        }
      })
    }

    expect(agent.messages.filter((message) => message.role === 'user')).toMatchObject([
      { timestamp: 1234 },
      { timestamp: 5678 }
    ])
  })
  it.each(['看这张截图', ''])('reconciles resized image metadata for prompt %j', async (text) => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue({ isPromptRunning: true })
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    const image = { type: 'image' as const, data: 'aGk=', mimeType: 'image/png' }
    await agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: text,
      preset: 'default',
      images: [image]
    })
    // Pi appends an `[Image: …]` metadata line to the persisted user text.
    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_end',
        message: {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `${text}\n\n[Image: original 100x100, displayed at 50x50. Multiply coordinates by 2 to map to original image.]`
            },
            image
          ],
          timestamp: 1234
        }
      }
    })

    const userMessages = agent.messages.filter((message) => message.role === 'user')
    expect(userMessages).toHaveLength(1)
    expect(userMessages[0]).toMatchObject({ timestamp: 1234 })
    expect(userMessages[0].content).toContainEqual(image)
  })

  it('adopts a running Pi continuation before it has a persisted session file', async () => {
    const get = vi.fn()
    window.piSwitch = {
      sessions: { get },
      agent: {
        state: async () => null,
        running: async () => ['continuation'],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    const sessions = useSessionStore()
    agent.adoptRunningSession('continuation', '/code/linked-project', 'Read the project')
    await agent.load('continuation')
    expect(sessions.items[0]).toMatchObject({
      id: 'continuation',
      cwd: '/code/linked-project',
      transient: true
    })
    expect(agent.messages[0]).toMatchObject({ role: 'user', content: 'Read the project' })
    expect(get).not.toHaveBeenCalled()
  })

  it('keeps the first prompt after switching away from a persisted conversation', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const prompt: AgentMessage = { role: 'user', content: 'hello', timestamp: 1 }
    const snapshots: Record<string, AgentMessage[]> = { a: [], b: [] }
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: {
        list: async () =>
          ['a', 'b'].map((id) => ({
            id,
            cwd: '/code/project',
            created: 'now',
            modified: 'now',
            messageCount: 0,
            path: `/code/project/${id}.jsonl`
          })),
        get: async (id: string) => ({
          context: { messages: snapshots[id] ?? [], entryIds: [], entryParents: {} }
        })
      },
      agent: {
        start: async () => ({ sessionId: 'a', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isPromptRunning: false }),
        running: async () => [],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('a')
    await agent.send('a', '/code/project', 'hello', 'default')
    onEvent?.({ sessionId: 'a', event: { type: 'message_end', message: prompt } })
    expect(agent.messages).toEqual([prompt])

    // Leaving before the file has the turn, then coming back to the stale file.
    await agent.load('b')
    expect(agent.messages).toEqual([])
    await agent.load('a')
    expect(agent.messages).toEqual([prompt])

    // Once the snapshot has it, the reload keeps a single copy and stops tracking.
    snapshots.a = [prompt]
    await agent.load('b')
    await agent.load('a')
    expect(agent.messages).toEqual([prompt])
  })

  it('keeps the first prompt when another conversation is opened and the chat is reopened', async () => {
    const get = vi.fn(async () => ({
      context: { messages: [], entryIds: [], entryParents: {} }
    }))
    window.piSwitch = {
      on: vi.fn(() => () => undefined),
      sessions: { get, list: async () => [] },
      agent: {
        start: async () => ({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isPromptRunning: true }),
        running: async () => ['session-new'],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send(null, '/code/project', 'hello', 'default')
    expect(agent.messages).toHaveLength(1)

    await agent.load('other')
    // The other conversation never shows the first chat's prompt.
    expect(agent.messages).toEqual([])

    // The new chat has no session file yet, so its own state is the only copy.
    await agent.load('session-new')
    expect(agent.messages.filter((message) => message.role === 'user')).toEqual([
      expect.objectContaining({ role: 'user', content: 'hello' })
    ])
  })

  it('keeps the first prompt after Pi saved the conversation before the turn', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const get = vi.fn(async () => ({
      context: { messages: [], entryIds: [], entryParents: {} }
    }))
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: {
        get,
        // Pi created the session file as soon as the run started, so the
        // conversation is listed as saved long before the turn is written.
        list: async () => [
          {
            id: 'session-new',
            cwd: '/code/project',
            created: 'now',
            modified: 'now',
            messageCount: 0,
            firstMessage: 'hello',
            path: '/code/project/session.jsonl'
          }
        ]
      },
      agent: {
        start: async () => ({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isStreaming: true, isPromptRunning: true }),
        running: async () => ['session-new'],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send(null, '/code/project', 'hello', 'default')
    expect(agent.messages.filter((message) => message.role === 'user')).toHaveLength(1)

    // The run reports progress before Pi writes the user entry: the session is
    // reopened from a file that does not have the prompt yet.
    onEvent?.({ sessionId: 'session-new', event: { type: 'agent_end' } })
    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    await vi.waitFor(() => expect(agent.loadingSession).toBe(false))
    expect(agent.messages.filter((message) => message.role === 'user')).toEqual([
      expect.objectContaining({ role: 'user', content: 'hello' })
    ])

    await agent.load('other')
    expect(agent.messages).toEqual([])
    await agent.load('session-new')
    expect(agent.messages.filter((message) => message.role === 'user')).toEqual([
      expect.objectContaining({ role: 'user', content: 'hello' })
    ])
  })

  it('keeps the task running between messages and ignores an older idle snapshot', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    let finishRunning!: (ids: string[]) => void
    const running = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string[]>((resolve) => {
            finishRunning = resolve
          })
      )
      .mockResolvedValue([])
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      agent: {
        start: async () => ({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isStreaming: false, isPromptRunning: false }),
        running,
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })
    const loading = agent.load('session-new')
    await vi.waitFor(() => expect(running).toHaveBeenCalled())
    onEvent?.([
      { sessionId: 'session-new', event: { type: 'agent_start' } },
      {
        sessionId: 'session-new',
        event: {
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [
              { type: 'toolCall', id: 'tool', name: 'bash', arguments: { command: 'echo hi' } }
            ]
          }
        }
      }
    ])
    expect(agent.streaming.isStreaming).toBe(false)
    expect(agent.runningIds).toContain('session-new')
    finishRunning([])
    await loading
    expect(agent.runningIds).toContain('session-new')
    onEvent?.({ sessionId: 'session-new', event: { type: 'agent_settled' } })
    expect(agent.runningIds).not.toContain('session-new')
  })

  it('reconciles a queued submission after history refresh without losing it or duplicating its event', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const first: AgentMessage = { role: 'user', content: 'hello', timestamp: 1 }
    let persisted: AgentMessage[] = [first]
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: {
        get: async () => ({ context: { messages: persisted, entryIds: [], entryParents: {} } })
      },
      agent: {
        start: async () => ({ sessionId: 'existing', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isPromptRunning: true }),
        running: async () => ['existing'],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('existing')
    await agent.send({
      sessionId: 'existing',
      cwd: '/code/project',
      message: 'hello',
      preset: 'default'
    })
    await agent.load('existing')
    expect(agent.messages.filter((message) => message.role === 'user')).toHaveLength(2)
    const second: AgentMessage = { role: 'user', content: 'hello', timestamp: 2 }
    persisted = [first, second]
    await agent.load('existing')
    onEvent?.({ sessionId: 'existing', event: { type: 'message_end', message: second } })
    onEvent?.({ sessionId: 'existing', event: { type: 'message_end', message: second } })
    expect(agent.messages.filter((message) => message.role === 'user')).toEqual([first, second])
  })

  it('keeps native messages that arrive while a history refresh reads an older snapshot', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const first: AgentMessage = { role: 'user', content: 'first', timestamp: 1 }
    const reply: AgentMessage = {
      role: 'assistant',
      content: [{ type: 'text', text: 'done' }],
      timestamp: 2
    } as AgentMessage
    const next: AgentMessage = { role: 'user', content: 'next', timestamp: 3 }
    let releaseSnapshot: (messages: AgentMessage[]) => void = () => {}
    const get = vi
      .fn()
      .mockResolvedValueOnce({ context: { messages: [first, reply], entryIds: [], entryParents: {} } })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseSnapshot = (messages) =>
              resolve({ context: { messages, entryIds: [], entryParents: {} } })
          })
      )
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: { get },
      agent: {
        state: async () => ({ isPromptRunning: false }),
        running: async () => [],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('existing')
    const refreshing = agent.load('existing')
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    onEvent?.({ sessionId: 'existing', event: { type: 'message_end', message: next } })
    releaseSnapshot([first, reply])
    await refreshing
    expect(agent.messages).toEqual([first, reply, next])
  })

  it('does not duplicate a native message the refreshed snapshot already contains', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const first: AgentMessage = { role: 'user', content: 'first', timestamp: 1 }
    const next: AgentMessage = { role: 'user', content: 'next', timestamp: 3 }
    let releaseSnapshot: (messages: AgentMessage[]) => void = () => {}
    const get = vi
      .fn()
      .mockResolvedValueOnce({ context: { messages: [first], entryIds: [], entryParents: {} } })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseSnapshot = (messages) =>
              resolve({ context: { messages, entryIds: [], entryParents: {} } })
          })
      )
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: { get },
      agent: {
        state: async () => ({ isPromptRunning: false }),
        running: async () => [],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('existing')
    const refreshing = agent.load('existing')
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    onEvent?.({ sessionId: 'existing', event: { type: 'message_end', message: next } })
    releaseSnapshot([first, { ...next }])
    await refreshing
    expect(agent.messages).toEqual([first, next])
  })

  it('keeps the submitted first prompt when a reload reads a snapshot without it yet', async () => {
    let onEvent: ((payload: unknown) => void) | undefined
    const prompt: AgentMessage = { role: 'user', content: 'hello', timestamp: 1 }
    const reply: AgentMessage = {
      role: 'assistant',
      content: [{ type: 'text', text: 'Early reply' }],
      timestamp: 2
    } as AgentMessage
    let persisted: AgentMessage[] = []
    const get = vi
      .fn()
      .mockImplementation(async () => ({
        context: { messages: persisted, entryIds: [], entryParents: {} }
      }))
    window.piSwitch = {
      on: (name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onEvent = listener
        return () => {}
      },
      sessions: {
        list: async () => [
          {
            id: 'session-new',
            cwd: '/code/project',
            created: 'now',
            modified: 'now',
            messageCount: 1,
            firstMessage: 'hello',
            path: '/code/project/session.jsonl'
          }
        ],
        get
      },
      agent: {
        start: async () => ({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: async () => null,
        state: async () => ({ isStreaming: true, isPromptRunning: true }),
        running: async () => ['session-new'],
        command: async () => []
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send(null, '/code/project', 'hello', 'default')
    onEvent?.({ sessionId: 'session-new', event: { type: 'agent_start' } })
    onEvent?.({
      sessionId: 'session-new',
      event: { type: 'message_end', message: { role: 'user', content: 'hello', timestamp: 1 } }
    })
    onEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_start',
        message: { role: 'assistant', model: 'm', provider: 'p', content: [] }
      }
    })
    onEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_update',
        assistantMessageEvent: { type: 'text_start', contentIndex: 0 }
      }
    })
    onEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'Early reply' }
      }
    })
    // The run ending triggers a history reload whose snapshot has not written
    // the first prompt yet: the turn must keep the user's text on screen.
    expect(agent.streaming.streamingMessage?.content).toEqual([
      { type: 'text', text: 'Early reply' }
    ])
    onEvent?.({ sessionId: 'session-new', event: { type: 'agent_end' } })
    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    await vi.waitFor(() => expect(agent.loadingSession).toBe(false))
    expect(agent.messages.filter((message) => message.role === 'user')).toEqual([prompt])
    expect(agent.streaming.streamingMessage?.content).toEqual([
      { type: 'text', text: 'Early reply' }
    ])

    // Once the file has the turn, the reload shows it once and the submitted
    // prompt is confirmed (it rejoins the composer's recall history).
    persisted = [prompt, reply]
    onEvent?.({ sessionId: 'session-new', event: { type: 'agent_end' } })
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(agent.loadingSession).toBe(false))
    expect(agent.messages).toEqual([prompt, reply])
    expect(agent.historyInputsFor('session-new')).toContain('hello')
  })

  it('uses the visible @Skill text for a new session title while sending the native command', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    window.piSwitch = {
      agent: { start, prompt }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    const sessions = useSessionStore()
    await agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: '/skill:demo-skill review this',
      preset: 'default',
      images: [],
      displayMessage: '@demo-skill review this'
    })

    expect(prompt).toHaveBeenCalledWith({
      sessionId: 'session-new',
      message: '/skill:demo-skill review this'
    })
    expect(sessions.items[0]?.firstMessage).toBe('@demo-skill review this')
  })

  it('applies an explicit thinking level when constructing a new session', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    window.piSwitch = {
      agent: { start, prompt }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.thinkingLevel = 'high'
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })

    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/code/project', thinkingLevel: 'high' })
    )
  })

  it('keeps Ultra in the composer while sending the resolved Pi level', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    const command = vi.fn().mockResolvedValue(null)
    window.piSwitch = {
      agent: { start, prompt, command }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.thinkingLevel = 'ultra'
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/code/project', thinkingLevel: 'max' })
    )
    expect(agent.thinkingLevel).toBe('ultra')

    await agent.setThinking('session-new', 'ultra')
    expect(command).toHaveBeenCalledWith('session-new', {
      type: 'set_thinking_level',
      level: 'max'
    })
    expect(agent.thinkingLevel).toBe('ultra')

    await agent.setThinking('session-new', 'none')
    expect(command).toHaveBeenLastCalledWith('session-new', {
      type: 'set_thinking_level',
      level: 'off'
    })
    expect(agent.thinkingLevel).toBe('none')
  })

  it('resolves Ultra to the model ceiling and keeps Ultra after compact', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-hi', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    const command = vi.fn().mockResolvedValue({ tokensBefore: 9000 })
    window.piSwitch = {
      agent: { start, prompt, command }
    } as unknown as PiSwitchAPI

    const models = useModelsStore()
    models.active = { providerKey: 'provider', modelId: 'limited' }
    models.items = [
      {
        id: 'provider:limited',
        providerId: 'provider',
        modelId: 'limited',
        displayName: 'limited',
        protocol: 'openai-completions',
        enabled: true,
        capabilities: { text: true },
        contextWindow: 128_000,
        maxOutputTokens: 8_192,
        reasoning: true,
        vision: false,
        tools: true,
        streaming: true,
        thinkingLevels: { off: 'off', high: 'high' },
        metadata: {},
        createdAt: 0,
        updatedAt: 0
      }
    ]

    const agent = useAgentStore()
    agent.thinkingLevel = 'ultra'
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ thinkingLevel: 'high' }))
    expect(agent.thinkingLevel).toBe('ultra')

    await agent.compact('session-hi')
    expect(command).toHaveBeenCalledWith('session-hi', { type: 'compact' })
    expect(agent.thinkingLevel).toBe('ultra')
  })

  it('sends an image-only prompt and keeps the image in the optimistic message', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-image', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    window.piSwitch = {
      agent: { start, prompt }
    } as unknown as PiSwitchAPI

    const image = { type: 'image' as const, data: 'TQ==', mimeType: 'image/png' }
    const agent = useAgentStore()
    const sessions = useSessionStore()
    await agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: '',
      preset: 'default',
      images: [image]
    })

    expect(prompt).toHaveBeenCalledWith({
      sessionId: 'session-image',
      message: '',
      images: [image]
    })
    expect(sessions.items[0]?.firstMessage).toBe('[image]')
    expect(agent.messages[0]).toMatchObject({
      role: 'user',
      content: [{ type: 'image', data: 'TQ==', mimeType: 'image/png' }]
    })
  })

  it('invokes a dedicated image model and persists its result in the Pi session', async () => {
    const command = vi.fn().mockResolvedValue({
      userEntryId: 'user-image-entry',
      assistantEntryId: 'assistant-image-entry'
    })
    window.piSwitch = {
      models: {
        invokeImage: vi.fn().mockResolvedValue({
          mimeType: 'image/png',
          base64: 'TQ==',
          revisedPrompt: null
        })
      },
      sessions: {
        list: vi.fn().mockResolvedValue([
          {
            path: '/tmp/session-1.jsonl',
            id: 'session-1',
            cwd: '/code/project',
            created: '2026-09-25T00:00:00.000Z',
            modified: '2026-09-25T00:00:01.000Z',
            messageCount: 2,
            firstMessage: 'draw a lighthouse'
          }
        ])
      },
      agent: { command }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    let startWrite!: () => void
    let finishWrite!: () => void
    const writing = new Promise<void>((resolve) => {
      startWrite = resolve
    })
    const saved = new Promise<void>((resolve) => {
      finishWrite = resolve
    })
    const keep = vi.spyOn(useImageStudio(), 'keep').mockImplementation(() => {
      startWrite()
      return saved
    })
    const result = agent.sendImage('session-1', '/code/project', 'draw a lighthouse', 'default', {
      providerKey: 'step-plan',
      modelId: 'step-image-edit-2'
    })

    await writing
    expect(agent.messages.map((message) => message.role)).toEqual(['user'])
    expect(command).not.toHaveBeenCalled()
    finishWrite()
    expect(await result).toBe('session-1')
    expect(keep).toHaveBeenCalledWith({
      prompt: 'draw a lighthouse',
      modelId: 'step-image-edit-2',
      base64: 'TQ==',
      mimeType: 'image/png',
      origin: 'chat'
    })
    expect(window.piSwitch.models.invokeImage).toHaveBeenCalledWith({
      providerKey: 'step-plan',
      modelId: 'step-image-edit-2',
      prompt: 'draw a lighthouse',
      size: '1024x1024'
    })
    expect(command).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({
        type: 'append_external_image_result',
        resultImage: { type: 'image', data: 'TQ==', mimeType: 'image/png' }
      })
    )
    expect(agent.messages).toEqual([
      expect.objectContaining({ role: 'user' }),
      expect.objectContaining({
        role: 'assistant',
        content: [{ type: 'image', data: 'TQ==', mimeType: 'image/png' }]
      })
    ])
    expect(agent.entryIds).toEqual(['user-image-entry', 'assistant-image-entry'])
  })

  it('keeps auto as a UI default without sending an invalid SDK thinking level', async () => {
    const command = vi.fn().mockResolvedValue(null)
    window.piSwitch = { agent: { command } } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.setThinking('session-1', 'auto')

    expect(agent.thinkingLevel).toBe('auto')
    expect(command).not.toHaveBeenCalled()
  })

  it('restores last thinking level and tool preset after the store is recreated', async () => {
    const command = vi.fn().mockResolvedValue(null)
    window.piSwitch = { agent: { command } } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.setThinking('session-1', 'max')
    await agent.setTools('session-1', 'full')

    setActivePinia(createPinia())
    const restored = useAgentStore()
    expect(restored.thinkingLevel).toBe('max')
    expect(restored.toolPreset).toBe('full')
    await restored.load(null)
    expect(restored.thinkingLevel).toBe('max')
    expect(restored.toolPreset).toBe('full')
  })

  it('refreshes the loaded session state after switching models', async () => {
    const oldState = agentState('nvidia', 'minimax-m3')
    const nextState = agentState('openai', 'gpt-5')
    const state = vi.fn().mockResolvedValueOnce(oldState).mockResolvedValueOnce(nextState)
    const command = vi.fn().mockImplementation((_id: string, input: { type: string }) => {
      if (input.type === 'get_tools') return []
      if (input.type === 'get_session_stats') return {}
      if (input.type === 'set_model') return { id: 'gpt-5', provider: 'openai' }
      return null
    })
    window.piSwitch = {
      sessions: { get: vi.fn().mockResolvedValue(sessionDetail('medium')) },
      agent: { state, running: vi.fn().mockResolvedValue([]), command }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.load('session-1')
    await agent.setModel('session-1', 'openai', 'gpt-5')

    expect(command).toHaveBeenCalledWith('session-1', {
      type: 'set_model',
      provider: 'openai',
      modelId: 'gpt-5'
    })
    expect(agent.state?.model).toEqual({ provider: 'openai', id: 'gpt-5' })
  })

  it('preserves a new stream when an older idle-state query finishes later', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    let finishQuery!: (value: ReturnType<typeof agentState>) => void
    const state = vi.fn().mockResolvedValue(agentState('openai', 'gpt-5'))
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: { get: vi.fn().mockResolvedValue(sessionDetail('medium')) },
      agent: {
        state,
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('session-1')
    state.mockImplementationOnce(() => new Promise((resolve) => (finishQuery = resolve)))
    const pending = agent.reconcile('session-1')
    onAgentEvent?.({ sessionId: 'session-1', event: { type: 'agent_start' } })
    onAgentEvent?.({
      sessionId: 'session-1',
      event: {
        type: 'message_start',
        message: { role: 'assistant', content: [{ type: 'text', text: 'New response' }] }
      }
    })
    finishQuery(agentState('openai', 'gpt-5'))
    await pending
    expect(agent.streaming.isStreaming).toBe(true)
    expect(agent.streaming.streamingMessage?.content).toEqual([
      { type: 'text', text: 'New response' }
    ])
  })

  it('keeps explicit composer selections stable across runtime reconciliation and reload', async () => {
    let runtimeThinking = 'off'
    let runtimeTools = toolEntries(['read', 'bash', 'edit', 'write'])
    const command = vi
      .fn()
      .mockImplementation((_id: string, input: { type: string; toolNames?: string[] }) => {
        if (input.type === 'get_tools') return runtimeTools
        if (input.type === 'set_tools') {
          runtimeTools = toolEntries(input.toolNames ?? [])
          return null
        }
        if (input.type === 'get_session_stats') return {}
        return null
      })
    window.piSwitch = {
      sessions: { get: vi.fn().mockResolvedValue(sessionDetail('off')) },
      agent: {
        state: vi.fn(() =>
          Promise.resolve({
            thinkingLevel: runtimeThinking,
            isStreaming: false,
            isPromptRunning: false
          })
        ),
        running: vi.fn().mockResolvedValue([]),
        command
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.load('session-1')
    await agent.setThinking('session-1', 'high')
    await agent.setTools('session-1', 'read-only')

    runtimeThinking = 'minimal'
    runtimeTools = toolEntries(['read', 'bash', 'edit', 'write'])
    await agent.reconcile('session-1')
    await agent.load('session-1')

    expect(agent.thinkingLevel).toBe('high')
    expect(agent.activePreset()).toBe('read-only')

    await agent.setThinking('session-1', 'auto')
    runtimeThinking = 'off'
    await agent.reconcile('session-1')
    expect(agent.thinkingLevel).toBe('auto')
  })

  it('saves confirmed custom choices per session, blocks overlapping edits and restores on restart', async () => {
    const registry = new Map([
      [
        'session-1',
        [{ name: 'extension_echo', description: 'Echo', active: true }, ...toolEntries(['read'])]
      ],
      ['session-2', toolEntries(['read', 'bash', 'edit', 'write'])]
    ])
    const apply = (id: string, names: string[]) => {
      const tools = registry
        .get(id)!
        .map((tool) => ({ ...tool, active: names.includes(tool.name) }))
      registry.set(id, tools)
      return tools
    }
    type SetTools = PiSwitchAPI['harness']['setTools']
    const custom = vi.fn<(...args: Parameters<SetTools>) => ReturnType<SetTools>>(
      async (id, names) => apply(id, names)
    )
    const start = vi.fn<PiSwitchAPI['agent']['start']>(async (input) => {
      if (input.customToolNames) apply(input.sessionId!, input.customToolNames)
      return { sessionId: input.sessionId!, cwd: '/code/project' }
    })
    window.piSwitch = {
      sessions: { get: vi.fn().mockResolvedValue(sessionDetail('off')) },
      agent: {
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([]),
        start,
        prompt: vi.fn().mockResolvedValue(null),
        command: vi.fn<PiSwitchAPI['agent']['command']>(async (id, input) => {
          if (input.type === 'get_tools') return registry.get(id)
          if (input.type === 'set_tools') apply(id, input.toolNames as string[])
          return {}
        })
      },
      harness: { setTools: custom }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.load('session-1')
    expect(agent.activePreset()).toBe('custom')
    expect(agent.tools.filter((tool) => tool.active).map((tool) => tool.name)).toEqual([
      'extension_echo',
      'read'
    ])
    await agent.send({
      sessionId: 'session-1',
      cwd: '/code/project',
      message: 'Resume the historic session',
      preset: 'custom'
    })
    expect(start).toHaveBeenLastCalledWith({ sessionId: 'session-1', thinkingLevel: 'off' })
    const first = agent.setTools('session-1', 'custom', ['extension_echo'])
    await agent.setTools('session-1', 'custom', ['write'])
    await first
    expect(custom).toHaveBeenCalledTimes(1)
    expect(agent.customToolNames).toEqual(['extension_echo'])

    custom.mockRejectedValueOnce(new Error('Runtime rejected tools'))
    await agent.setTools('session-1', 'custom', ['write'])
    expect(agent.toolsError).toContain('Runtime rejected tools')
    expect(agent.customToolNames).toEqual(['extension_echo'])

    await agent.setTools('session-1', 'default')
    registry.set('session-1', toolEntries(['read', 'bash', 'edit', 'write']))
    await agent.setTools('session-1', 'custom')
    expect(agent.customToolNames).toEqual(['extension_echo'])
    expect(agent.tools.filter((tool) => tool.active)).toEqual([])

    await agent.load('session-2')
    expect(agent.activePreset()).toBe('default')
    expect(agent.customToolNames).toEqual([])
    setActivePinia(createPinia())
    const restored = useAgentStore()
    await restored.load('session-1')
    expect(start).toHaveBeenCalledWith({
      sessionId: 'session-1',
      customToolNames: ['extension_echo']
    })
    expect(restored.activePreset()).toBe('custom')
    expect(restored.customToolNames).toEqual(['extension_echo'])
  })

  it('reapplies composer selections when an existing session runtime is restarted', async () => {
    const start = vi.fn().mockResolvedValue({ sessionId: 'session-1', cwd: '/code/project' })
    const prompt = vi.fn().mockResolvedValue(null)
    const command = vi
      .fn()
      .mockImplementation((_id: string, input: { type: string; toolNames?: string[] }) => {
        if (input.type === 'get_tools') return toolEntries(input.toolNames ?? [])
        return null
      })
    window.piSwitch = {
      agent: {
        state: vi.fn().mockResolvedValue(null),
        start,
        prompt,
        command
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.setThinking('session-1', 'high')
    await agent.setTools('session-1', 'read-only')
    await agent.send({
      sessionId: 'session-1',
      cwd: '/code/project',
      message: 'hello',
      preset: 'read-only'
    })

    expect(start).toHaveBeenCalledWith({
      sessionId: 'session-1',
      toolNames: ['read', 'grep', 'find', 'ls'],
      thinkingLevel: 'high'
    })
    expect(prompt).toHaveBeenCalledWith({ sessionId: 'session-1', message: 'hello' })
  })

  it('loads SDK session stats for the chat toolbar', async () => {
    window.piSwitch = {
      sessions: {
        get: vi.fn().mockResolvedValue({
          sessionId: 'session-1',
          filePath: '/tmp/session-1.jsonl',
          info: { id: 'session-1', name: 'Demo' },
          leafId: 'leaf-1',
          totalActiveMs: 4200,
          context: {
            messages: [{ role: 'user', content: 'hello' }],
            entryIds: ['leaf-1'],
            entryParents: { 'leaf-1': null },
            thinkingLevel: 'medium',
            model: null
          }
        })
      },
      agent: {
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockImplementation((_id: string, command: { type: string }) => {
          if (command.type === 'get_tools') return []
          return {
            sessionId: 'session-1',
            sessionFile: '/tmp/session-1.jsonl',
            sessionName: 'Demo',
            userMessages: 1,
            assistantMessages: 1,
            toolCalls: 0,
            toolResults: 0,
            totalMessages: 2,
            tokens: { input: 1433, output: 107, cacheRead: 0, cacheWrite: 0, total: 1540 },
            cost: 0.01
          }
        })
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    await agent.load('session-1')

    expect(agent.sessionStats).toMatchObject({
      sessionId: 'session-1',
      sessionName: 'Demo',
      totalActiveMs: 4200,
      tokens: { input: 1433, output: 107, total: 1540 }
    })
  })

  it('signals completion once the outer prompt settles, not on intermediate agent_end events', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })

    onAgentEvent?.({ sessionId: 'session-new', event: { type: 'agent_end' } })
    expect(agent.completionCount).toBe(0)

    onAgentEvent?.({ sessionId: 'session-new', event: { type: 'prompt_done' } })
    expect(agent.completionCount).toBe(1)
  })

  it('reloads the persisted final response when live message events were missed', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    const finalAssistant = {
      role: 'assistant' as const,
      model: 'vision-model',
      provider: 'provider',
      content: [{ type: 'text' as const, text: '图片内容已识别' }]
    }
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: {
        list: vi.fn().mockResolvedValue([
          {
            path: '/tmp/session-new.jsonl',
            id: 'session-new',
            cwd: '/code/project',
            created: '2026-09-05T00:00:00.000Z',
            modified: '2026-09-05T00:00:01.000Z',
            messageCount: 2,
            firstMessage: 'describe'
          }
        ]),
        get: vi.fn().mockResolvedValue({
          sessionId: 'session-new',
          filePath: '/tmp/session-new.jsonl',
          info: { id: 'session-new', name: 'Demo' },
          leafId: 'leaf-2',
          totalActiveMs: 0,
          context: {
            messages: [{ role: 'user', content: 'describe' }, finalAssistant],
            entryIds: ['leaf-1', 'leaf-2'],
            entryParents: { 'leaf-1': null, 'leaf-2': 'leaf-1' },
            thinkingLevel: 'medium',
            model: null
          }
        })
      },
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockImplementation((_id: string, input: { type: string }) => {
          if (input.type === 'get_tools') return []
          if (input.type === 'get_session_stats') return {}
          return null
        })
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'describe', preset: 'default' })

    onAgentEvent?.({
      sessionId: 'session-new',
      event: { type: 'prompt_done', success: true }
    })

    await vi.waitFor(() => expect(agent.messages.at(-1)).toEqual(finalAssistant))
    expect(agent.completionCount).toBe(1)
  })

  it('surfaces failed prompt completion even when message_end was missed', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: { list: vi.fn().mockResolvedValue([]) },
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null)
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'describe', preset: 'default' })

    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'prompt_done',
        success: false,
        errorMessage: 'Model only supports text input'
      }
    })

    expect(agent.error).toBe('Model only supports text input')
    expect(agent.completionCount).toBe(0)
  })

  it('keeps streamed assistant text when message_end arrives empty', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })

    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_start',
        message: { role: 'assistant', model: 'm', provider: 'p', content: [] }
      }
    })
    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_update',
        assistantMessageEvent: { type: 'text_start', contentIndex: 0 }
      }
    })
    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: '项目说明' }
      }
    })
    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_end',
        message: { role: 'assistant', model: 'm', provider: 'p', content: [] }
      }
    })

    expect(agent.messages.at(-1)).toMatchObject({
      role: 'assistant',
      content: [{ type: 'text', text: '项目说明' }]
    })
  })

  it('applies coalesced event batches in delivery order', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })

    onAgentEvent?.([
      { sessionId: 'session-new', event: { type: 'agent_start' } },
      {
        sessionId: 'session-new',
        event: {
          type: 'message_start',
          message: { role: 'assistant', model: 'm', provider: 'p', content: [] }
        }
      },
      {
        sessionId: 'session-new',
        event: {
          type: 'message_update',
          assistantMessageEvent: { type: 'text_start', contentIndex: 0 }
        }
      },
      {
        sessionId: 'session-new',
        event: {
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: '批量' }
        }
      },
      {
        sessionId: 'session-new',
        event: {
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: '事件' }
        }
      },
      {
        sessionId: 'session-new',
        event: { type: 'prompt_done', success: true }
      }
    ])

    expect(agent.streaming.streamingMessage?.content).toEqual([{ type: 'text', text: '批量事件' }])
    expect(agent.completionCount).toBe(1)
  })

  it.each([false, true])(
    'restores a persisted length warning only while idle (running: %s)',
    async (running) => {
      const detail = sessionDetail('high')
      Object.assign(detail.context, {
        messages: [
          { role: 'user', content: 'continue', timestamp: 1 },
          {
            role: 'assistant',
            content: [{ type: 'thinking', thinking: 'Let' }],
            stopReason: 'length'
          }
        ]
      })
      window.piSwitch = {
        sessions: { get: vi.fn().mockResolvedValue(detail) },
        agent: {
          state: vi.fn().mockResolvedValue({ isPromptRunning: running, isStreaming: running }),
          running: vi.fn().mockResolvedValue(running ? ['session-1'] : []),
          command: vi.fn().mockResolvedValue([])
        }
      } as unknown as PiSwitchAPI
      const agent = useAgentStore()
      await agent.load('session-1')
      if (running) expect(agent.error).toBeNull()
      else expect(agent.error).toContain('Compact this conversation')
    }
  )

  it('keeps a recovery failure when a pending history refresh finds an earlier length stop', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    const detail = sessionDetail('high')
    Object.assign(detail.context, {
      messages: [{ role: 'assistant', content: [], stopReason: 'length' }]
    })
    const state = vi.fn().mockResolvedValue({ isPromptRunning: false, isStreaming: false })
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: { get: vi.fn().mockResolvedValue(detail) },
      agent: {
        state,
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('session-1')
    let resume!: (snapshot: { isPromptRunning: boolean; isStreaming: boolean }) => void
    state.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resume = resolve
        })
    )
    const refreshing = agent.load('session-1')
    await vi.waitFor(() => expect(resume).toBeTypeOf('function'))
    onAgentEvent?.({
      sessionId: 'session-1',
      event: { type: 'prompt_error', errorMessage: 'Context overflow recovery failed' }
    })
    resume({ isPromptRunning: false, isStreaming: false })
    await refreshing
    expect(agent.error).toBe('Context overflow recovery failed')
  })

  it('surfaces assistant stopReason errors from message_end', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      agent: {
        start: vi.fn().mockResolvedValue({ sessionId: 'session-new', cwd: '/code/project' }),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([])
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.send({ sessionId: null, cwd: '/code/project', message: 'hello', preset: 'default' })

    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_end',
        message: {
          role: 'assistant',
          model: 'glm-5.3',
          provider: 'volcengine',
          content: [],
          stopReason: 'error',
          errorMessage: '404 status code (no body)'
        }
      }
    })

    expect(agent.error).toBe('404 status code (no body)')
    expect(agent.messages.at(-1)).toMatchObject({
      role: 'assistant',
      errorMessage: '404 status code (no body)'
    })
  })

  it('drops the previous session transcript as soon as another session is selected', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    let resolveOther!: (detail: unknown) => void
    const firstUser: AgentMessage = { role: 'user', content: 'first session' }
    const reply = (text: string): AgentMessage => ({
      role: 'assistant',
      model: 'm',
      provider: 'p',
      content: [{ type: 'text', text }]
    })
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: {
        get: vi.fn().mockImplementation((id: string) => {
          if (id === 'session-1')
            return Promise.resolve({
              ...sessionDetail('medium'),
              context: {
                ...sessionDetail('medium').context,
                messages: [firstUser],
                entryIds: ['e1']
              }
            })
          return new Promise((resolve) => {
            resolveOther = resolve
          })
        })
      },
      agent: {
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue(['session-1']),
        command: vi.fn().mockResolvedValue(null)
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    await agent.load('session-1')
    onAgentEvent?.({
      sessionId: 'session-1',
      event: { type: 'message_end', message: reply('running reply') }
    })
    expect(agent.messages).toEqual([firstUser, reply('running reply')])

    const switching = agent.load('session-2')
    expect(agent.messages).toEqual([])
    onAgentEvent?.({
      sessionId: 'session-1',
      event: { type: 'message_end', message: reply('later reply') }
    })
    expect(agent.messages).toEqual([])

    resolveOther({
      ...sessionDetail('medium'),
      sessionId: 'session-2',
      context: {
        ...sessionDetail('medium').context,
        messages: [{ role: 'user', content: 'second session' }]
      }
    })
    await switching
    expect(agent.messages).toEqual([{ role: 'user', content: 'second session' }])
  })

  it('reports a session as loading until its history has arrived', async () => {
    const pending: ((detail: unknown) => void)[] = []
    window.piSwitch = {
      sessions: {
        get: vi.fn(
          () =>
            new Promise((resolve) => {
              pending.push(resolve)
            })
        )
      },
      agent: {
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockResolvedValue(null)
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    const older = agent.load('session-1')
    expect(agent.loadingSession).toBe(true)
    const newer = agent.load('session-1')
    pending[0](sessionDetail('medium'))
    await older
    expect(agent.loadingSession).toBe(true)
    pending[1](sessionDetail('medium'))
    await newer
    expect(agent.loadingSession).toBe(false)

    await agent.load(null)
    expect(agent.loadingSession).toBe(false)
  })

  it.each(['send', 'sendImage'] as const)(
    'does not add a %s message to another session opened while the composer was unlocking',
    async (method) => {
      const otherUser: AgentMessage = { role: 'user', content: 'other session' }
      window.piSwitch = {
        sessions: {
          list: vi.fn().mockResolvedValue([]),
          get: vi.fn().mockResolvedValue({
            ...sessionDetail('medium'),
            context: { ...sessionDetail('medium').context, messages: [otherUser] }
          })
        },
        models: { invokeImage: vi.fn().mockResolvedValue(null) },
        agent: {
          start: vi.fn().mockResolvedValue({ sessionId: 'session-2', cwd: '/code/project' }),
          prompt: vi.fn().mockResolvedValue(null),
          state: vi.fn().mockResolvedValue(null),
          running: vi.fn().mockResolvedValue([]),
          command: vi.fn().mockResolvedValue(null)
        }
      } as unknown as PiSwitchAPI

      const agent = useAgentStore()
      await agent.load('session-1')
      await (method === 'send'
        ? agent.send({
            sessionId: 'session-2',
            cwd: '/code/project',
            message: 'hello',
            preset: 'default'
          })
        : agent.sendImage('session-2', '/code/project', 'draw a lighthouse', 'default', {
            providerKey: 'step-plan',
            modelId: 'step-image-edit-2'
          }))
      expect(agent.messages).toEqual([otherUser])
    }
  )

  it('keeps the selected session when a new session finishes starting after the user switched away', async () => {
    let onAgentEvent: ((payload: unknown) => void) | undefined
    let resolveStart!: (started: { sessionId: string; cwd: string }) => void
    const otherUser: AgentMessage = { role: 'user', content: 'other session' }
    window.piSwitch = {
      on: vi.fn((name: string, listener: (payload: unknown) => void) => {
        if (name === 'agent-event') onAgentEvent = listener
        return () => undefined
      }),
      sessions: {
        get: vi.fn().mockResolvedValue({
          ...sessionDetail('medium'),
          context: { ...sessionDetail('medium').context, messages: [otherUser] }
        })
      },
      agent: {
        start: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveStart = resolve
            })
        ),
        prompt: vi.fn().mockResolvedValue(null),
        state: vi.fn().mockResolvedValue(null),
        running: vi.fn().mockResolvedValue([]),
        command: vi.fn().mockResolvedValue(null)
      }
    } as unknown as PiSwitchAPI

    const agent = useAgentStore()
    agent.setupListeners()
    const sending = agent.send({
      sessionId: null,
      cwd: '/code/project',
      message: 'hello',
      preset: 'read-only'
    })
    await agent.load('session-1')
    resolveStart({ sessionId: 'session-new', cwd: '/code/project' })
    await sending
    expect(agent.isSessionLoaded('session-1')).toBe(true)
    onAgentEvent?.({
      sessionId: 'session-new',
      event: {
        type: 'message_end',
        message: {
          role: 'assistant',
          model: 'm',
          provider: 'p',
          content: [{ type: 'text', text: 'new session reply' }]
        }
      }
    })
    expect(agent.messages).toEqual([otherUser])
    expect(agent.toolPreset).toBe('full')
  })

  it.each(['finishes', 'fails'])(
    'keeps another session untouched when image generation %s after the user switched away',
    async (outcome) => {
      let settleImage!: () => void
      const secondUser: AgentMessage = { role: 'user', content: 'second session' }
      window.piSwitch = {
        models: {
          // The result is only delivered once the other session is on screen.
          invokeImage: vi.fn(
            () =>
              new Promise((resolve, reject) => {
                settleImage = () => {
                  if (outcome === 'fails') reject(new Error('image model unavailable'))
                  else resolve({ mimeType: 'image/png', base64: 'TQ==', revisedPrompt: null })
                }
              })
          )
        },
        sessions: {
          list: vi.fn().mockResolvedValue([]),
          get: vi.fn().mockImplementation((id: string) =>
            Promise.resolve(
              id === 'session-1'
                ? sessionDetail('medium')
                : {
                    ...sessionDetail('medium'),
                    sessionId: 'session-2',
                    context: {
                      ...sessionDetail('medium').context,
                      messages: [secondUser],
                      entryIds: ['e2']
                    }
                  }
            )
          )
        },
        agent: {
          state: vi.fn().mockResolvedValue(null),
          running: vi.fn().mockResolvedValue([]),
          command: vi.fn().mockResolvedValue({
            userEntryId: 'user-image-entry',
            assistantEntryId: 'assistant-image-entry'
          })
        }
      } as unknown as PiSwitchAPI

      const agent = useAgentStore()
      await agent.load('session-1')
      const generating = agent.sendImage(
        'session-1',
        '/code/project',
        'draw a lighthouse',
        'default',
        { providerKey: 'step-plan', modelId: 'step-image-edit-2' }
      )
      await agent.load('session-2')
      settleImage()
      await generating

      expect(agent.messages).toEqual([secondUser])
      expect(agent.entryIds).toEqual(['e2'])
    }
  )
})

describe('chat image validation error copy', () => {
  const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'ru-RU'] as const
  const maxMb = MAX_ATTACHED_IMAGE_BYTES / 1024 / 1024
  const cases = [
    {
      code: IMAGE_ERROR_CODES.imagesNotArray,
      details: {},
      message: 'images must be an array'
    },
    {
      code: IMAGE_ERROR_CODES.tooManyImages,
      details: { limit: MAX_ATTACHED_IMAGES },
      message: `A message can include at most ${MAX_ATTACHED_IMAGES} images`
    },
    {
      code: IMAGE_ERROR_CODES.notAnImage,
      details: {},
      message: 'Each attachment must be an image'
    },
    {
      code: IMAGE_ERROR_CODES.invalidImageData,
      details: { maxMb },
      message: `Each image must be valid base64 image data of ${maxMb}MB or smaller`
    },
    {
      code: IMAGE_ERROR_CODES.modelUnsupported,
      details: { modelId: 'provider/unlisted-vision-model' },
      message: 'Model does not support image input: provider/unlisted-vision-model'
    }
  ] satisfies Array<{
    code: ImageErrorCode
    details: { limit?: number; maxMb?: number; modelId?: string }
    message: string
  }>

  const codedFailure = (entry: (typeof cases)[number]) => ({
    code: 'AGENT_ERROR',
    message: entry.message,
    recoverable: true,
    details: { imageError: entry.code, ...entry.details }
  })

  const localizedCopy = (entry: (typeof cases)[number], model: string) =>
    i18n.global.t(`imageOptions.${entry.code}`, {
      model: entry.details.modelId ?? model,
      status: '',
      detail: '',
      limit: entry.details.limit ?? '',
      maxMb: entry.details.maxMb ?? ''
    })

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
    setActivePinia(createPinia())
  })

  afterEach(() => {
    delete window.piSwitch
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-US'
  })

  async function errorFromChatSend(entry: (typeof cases)[number]) {
    window.piSwitch = {
      agent: {
        state: vi.fn().mockResolvedValue(agentState('provider', 'gpt-4o')),
        start: vi.fn().mockResolvedValue({ sessionId: 'session-1', cwd: '/code/project' }),
        prompt: vi.fn().mockRejectedValue(codedFailure(entry))
      }
    } as unknown as PiSwitchAPI
    const agent = useAgentStore()
    await agent.send({ sessionId: 'session-1', cwd: '/code/project', message: 'hello', preset: 'default' })
    return agent.error
  }

  async function errorFromImageWriteBack(entry: (typeof cases)[number]) {
    window.piSwitch = {
      models: {
        invokeImage: vi.fn().mockResolvedValue({
          mimeType: 'image/png',
          base64: 'TQ==',
          revisedPrompt: null
        })
      },
      agent: { command: vi.fn().mockRejectedValue(codedFailure(entry)) }
    } as unknown as PiSwitchAPI
    vi.spyOn(useImageStudio(), 'keep').mockResolvedValue(undefined)
    const agent = useAgentStore()
    await agent.sendImage('session-1', '/code/project', 'draw a lighthouse', 'default', {
      providerKey: 'step-plan',
      modelId: 'step-image-edit-2'
    })
    return agent.error
  }

  it.each(locales)('localizes every validation code through chat send in %s', async (locale) => {
    i18n.global.locale.value = locale
    for (const entry of cases) {
      const text = await errorFromChatSend(entry)
      expect(text).toBe(
        locale === 'en-US' ? entry.message : localizedCopy(entry, '')
      )
      if (entry.details.modelId) expect(text).toContain(entry.details.modelId)
      if (locale !== 'en-US') expect(text).not.toBe(entry.message)
    }
  })

  it.each(locales)(
    'localizes every validation code through image result write-back in %s',
    async (locale) => {
      i18n.global.locale.value = locale
      for (const entry of cases) {
        const text = await errorFromImageWriteBack(entry)
        expect(text).toBe(
          locale === 'en-US' ? entry.message : localizedCopy(entry, 'step-image-edit-2')
        )
        if (locale !== 'en-US') expect(text).not.toBe(entry.message)
      }
    }
  )
})

function sessionDetail(thinkingLevel: string) {
  return {
    sessionId: 'session-1',
    filePath: '/tmp/session-1.jsonl',
    info: { id: 'session-1', name: 'Demo' },
    leafId: 'leaf-1',
    totalActiveMs: 0,
    context: {
      messages: [],
      entryIds: [],
      entryParents: {},
      thinkingLevel,
      model: null
    }
  }
}

function toolEntries(activeNames: string[]) {
  const active = new Set(activeNames)
  return ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls'].map((name) => ({
    name,
    description: name,
    active: active.has(name)
  }))
}

function agentState(provider: string, id: string) {
  return {
    sessionId: 'session-1',
    sessionFile: '/tmp/session-1.jsonl',
    status: 'idle',
    isStreaming: false,
    isPromptRunning: false,
    isBashRunning: false,
    isCompacting: false,
    autoCompactionEnabled: true,
    model: { provider, id },
    thinkingLevel: 'medium',
    contextUsage: null,
    pendingMessageCount: 0,
    queuedMessages: { steering: [], followUp: [] }
  }
}
