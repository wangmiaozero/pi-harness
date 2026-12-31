// @vitest-environment jsdom
import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { Gauge } from '@lucide/vue'
import { CHAT_VIEW_ACTIVE } from '@renderer/composables/chat-view-activity'
import { i18n } from '@renderer/i18n'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import { useAgentStore } from '@renderer/stores/agent'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { useComposerQueueStore } from '@renderer/stores/composer-queue'
import ChatWindow from './ChatWindow.vue'
import ChatComposer from './ChatComposer.vue'
import MessageHistory from './MessageHistory.vue'
import type { ToolPreset } from '@shared/workspace/tool-presets'
import type { AgentStateSnapshot } from '@shared/types/workspace'

afterEach(() => {
  delete window.piSwitch
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ['planning', 'full', 'read-only', false],
  ['planning', 'none', 'none', false],
  [null, 'none', 'none', false],
  [null, 'read-only', 'read-only', false],
  ['planning', 'full', 'read-only', true],
  ['planning', 'none', 'none', true]
] as const)(
  'uses the displayed planning tools for session %s (%s → %s, with images: %s)',
  async (sessionId, selected: ToolPreset, effective, queued) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    )
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
    window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
    setActivePinia(createPinia())
    const agent = useAgentStore()
    const sessions = useSessionStore()
    const workspace = useWorkspaceStore()
    if (sessionId) sessions.addTransientSession(sessionId, '/project', 'Plan')
    sessions.selectSession(sessionId)
    workspace.draft = 'Inspect this project'
    agent.toolPreset = selected
    const send = vi.spyOn(agent, 'send').mockResolvedValue(sessionId)
    const wrapper = shallowMount(ChatWindow, { global: { plugins: [i18n] } })
    try {
      const images = queued
        ? [{ type: 'image' as const, data: 'fixture', mimeType: 'image/png' }]
        : []
      const composer = wrapper.getComponent<typeof ChatComposer>(ChatComposer)
      if (queued) {
        agent.runningIds = [sessionId!]
        workspace.addDraftImages(
          images.map((image) => ({
            ...image,
            id: 'fixture-image',
            name: 'fixture.png',
            size: 7
          }))
        )
      }
      composer.vm.$emit('send', null, 'plan')
      await flushPromises()
      expect(send).toHaveBeenCalledWith({
        sessionId,
        cwd: null,
        message: expect.stringContaining('[Mode: plan]'),
        preset: effective,
        images,
        displayMessage: 'Inspect this project',
        permissionMode: 'auto',
        busyBehavior: 'steer'
      })
    } finally {
      wrapper.unmount()
    }
  }
)

it('queues the draft while a task runs and sends it after the task finishes', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
  setActivePinia(createPinia())
  const agent = useAgentStore()
  const sessions = useSessionStore()
  const workspace = useWorkspaceStore()
  const queue = useComposerQueueStore()
  sessions.addTransientSession('session-1', '/project', 'Plan')
  sessions.selectSession('session-1')
  agent.toolPreset = 'full'
  agent.runningIds = ['session-1']
  workspace.draft = 'Then update the docs'
  const send = vi.spyOn(agent, 'send').mockResolvedValue('session-1')
  const wrapper = shallowMount(ChatWindow, { global: { plugins: [i18n] } })
  try {
    wrapper.getComponent<typeof ChatComposer>(ChatComposer).vm.$emit('queue', 'plan')
    await flushPromises()
    expect(send).not.toHaveBeenCalled()
    expect(workspace.draft).toBe('')
    expect(queue.itemsFor('session-1')).toEqual([
      expect.objectContaining({
        draft: expect.objectContaining({ text: 'Then update the docs', mode: 'plan' })
      })
    ])

    agent.runningIds = []
    await flushPromises()
    expect(send).toHaveBeenCalledWith({
      sessionId: 'session-1',
      cwd: null,
      message: expect.stringContaining('[Mode: plan]'),
      preset: 'read-only',
      images: [],
      displayMessage: 'Then update the docs',
      permissionMode: 'auto',
      busyBehavior: 'followUp'
    })
    expect(queue.itemsFor('session-1')).toEqual([])

    send.mockResolvedValueOnce(null)
    const failed = queue.enqueue('session-1', { text: 'fix', skill: null, images: [], mode: 'plan' },
      { runtimeText: 'fix', displayText: 'fix', images: [], preset: 'read-only' })
    await flushPromises()
    queue.remove('session-1', failed.id, 'edit')
    workspace.draft = 'corrected'
    wrapper.getComponent<typeof ChatComposer>(ChatComposer).vm.$emit('send', null, 'plan')
    await flushPromises()
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ displayMessage: 'corrected' }))
    expect(queue.isEditing('session-1')).toBe(false)
  } finally {
    wrapper.unmount()
  }
})

it.each([
  ['message', false],
  ['message', true],
  ['image', false],
  ['image', true]
] as const)(
  'unlocks the composer after %s submission settles (failure: %s)',
  async (kind, failure) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    )
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
    window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
    setActivePinia(createPinia())
    const agent = useAgentStore()
    const sessions = useSessionStore()
    const workspace = useWorkspaceStore()
    sessions.addTransientSession('current', '/project', 'Original')
    sessions.selectSession('current')
    workspace.draft = 'Original'
    let finish!: (value: string | null) => void
    const send = vi.spyOn(agent, kind === 'image' ? 'sendImage' : 'send').mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          finish = resolve
        })
    )
    const wrapper = shallowMount(ChatWindow, { global: { plugins: [i18n] } })
    try {
      const composer = wrapper.getComponent<typeof ChatComposer>(ChatComposer)
      const target = kind === 'image' ? { providerKey: 'fixture', modelId: 'gpt-image-2' } : null
      composer.vm.$emit('send', target)
      composer.vm.$emit('send', target)
      await flushPromises()
      expect(composer.props('submitting')).toBe(true)
      expect(wrapper.findComponent(MessageHistory).props('running')).toBe(true)
      expect(wrapper.findComponent(MessageHistory).props('generatingImage')).toBe(kind === 'image')
      expect(send).toHaveBeenCalledTimes(1)
      expect(workspace.draft).toBe('Original')
      agent.error = failure ? null : 'Unrelated error'
      finish(failure ? null : 'current')
      await flushPromises()
      expect(composer.props('submitting')).toBe(false)
      expect(wrapper.findComponent(MessageHistory).props('running')).toBe(false)
      expect(wrapper.findComponent(MessageHistory).props('generatingImage')).toBe(false)
      expect(workspace.draft).toBe(failure ? 'Original' : '')
    } finally {
      wrapper.unmount()
    }
  }
)

it.each(['unlock', 'round trip', 'text', 'skill', 'image'])(
  'preserves the replacement draft after an image send during %s',
  async (change) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    )
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
    window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
    setActivePinia(createPinia())
    const agent = useAgentStore()
    const workspace = useWorkspaceStore()
    workspace.pickedCwd = '/a'
    workspace.draft = 'Original'
    const consume = vi.spyOn(workspace, 'consumeDraftSession')
    let finish!: () => void
    const send = vi.spyOn(agent, 'sendImage').mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finish = () => resolve('created')
        })
    )
    const wrapper = shallowMount(ChatWindow, { global: { plugins: [i18n] } })
    try {
      wrapper.getComponent<typeof ChatComposer>(ChatComposer).vm.$emit('send', {
        providerKey: 'fixture',
        modelId: 'gpt-image-2'
      })
      if (change !== 'unlock') {
        await flushPromises()
        expect(send).toHaveBeenCalledOnce()
      }
      if (change === 'unlock' || change === 'round trip') {
        workspace.pickedCwd = '/b'
        agent.error = 'B failed'
        workspace.pickedCwd = '/a'
      } else if (change === 'text') workspace.draft = 'Next message'
      else if (change === 'skill') workspace.draftSkill = 'next'
      else {
        workspace.addDraftImages([
          { type: 'image', id: 'next', name: 'x.png', size: 1, mimeType: 'image/png', data: 'TQ==' }
        ])
      }
      if (change !== 'unlock') finish()
      await flushPromises()
      if (change === 'unlock') expect(send).not.toHaveBeenCalled()
      expect(workspace.draft).toBe(change === 'text' ? 'Next message' : 'Original')
      if (change === 'skill') expect(workspace.draftSkill).toBe('next')
      if (change === 'image') expect(workspace.draftImages).toHaveLength(1)
      expect(consume).not.toHaveBeenCalled()
      expect(useSessionStore().currentId).toBeNull()
    } finally {
      wrapper.unmount()
    }
  }
)

it('persists the first sent session before asynchronous workspace restoration finishes', async () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value)
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  window.piSwitch = {
    on: vi.fn(() => () => undefined),
    workspace: {
      getDefaultRoots: async () => [],
      getDefaultRoot: async () => '/managed',
      listSessionBindings: async () => ({}),
      sync: async () => ({ folders: [], name: '' })
    }
  } as unknown as PiSwitchAPI
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  setActivePinia(createPinia())
  const agent = useAgentStore()
  const sessions = useSessionStore()
  const workspace = useWorkspaceStore()
  await workspace.restore({ restoreTabs: true, autoOpenLastProject: true })
  workspace.draft = 'First message'
  vi.spyOn(agent, 'send').mockImplementation(async () => {
    sessions.addTransientSession('first-session', '/project', 'First message')
    return 'first-session'
  })
  const wrapper = shallowMount(ChatWindow, { global: { plugins: [i18n] } })
  try {
    wrapper.getComponent<typeof ChatComposer>(ChatComposer).vm.$emit('send', null)
    await flushPromises()
    expect(sessions.currentId).toBe('first-session')
    const snapshot = [...saved.values()]
      .map((value) => {
        try {
          return JSON.parse(value)
        } catch {
          return null
        }
      })
      .find((value) => value?.activeTabId === 'chat:first-session')
    expect(snapshot?.tabs).toContainEqual(expect.objectContaining({ sessionId: 'first-session' }))
  } finally {
    wrapper.unmount()
  }
})

it('suspends hidden transcript presentation and resumes from the current store without losing tokens', async () => {
  window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
  setActivePinia(createPinia())
  const agent = useAgentStore()
  const active = ref(true)
  agent.messages = [{ role: 'user', content: 'Original' }]
  const wrapper = shallowMount(ChatWindow, {
    global: { plugins: [i18n], provide: { [CHAT_VIEW_ACTIVE as symbol]: active } }
  })
  await flushPromises()
  const history = () => wrapper.findComponent(MessageHistory)
  const original = history().props('items')
  active.value = false
  await flushPromises()
  agent.messages = [...agent.messages, { role: 'user', content: 'Background persisted message' }]
  agent.streaming = {
    ...agent.streaming,
    isStreaming: true,
    streamingMessage: {
      role: 'assistant',
      model: 'fixture',
      provider: 'fixture',
      content: [{ type: 'text', text: 'Complete background stream' }]
    }
  }
  await flushPromises()
  expect(history().props('items')).toBe(original)
  expect(history().props('liveMessage')).toBeNull()
  expect(agent.messages).toHaveLength(2)
  active.value = true
  await flushPromises()
  expect(history().props('items')).toHaveLength(2)
  expect(history().props('liveMessage')).toMatchObject({
    content: [{ text: 'Complete background stream' }]
  })
  wrapper.unmount()
})

it('hides unknown context usage and colors the icon only above 80%', async () => {
  window.piSwitch = { on: vi.fn(() => () => undefined) } as unknown as PiSwitchAPI
  setActivePinia(createPinia())
  const agent = useAgentStore()
  const state: AgentStateSnapshot = {
    sessionId: 'context-fixture',
    sessionFile: '',
    status: 'idle',
    isStreaming: false,
    isPromptRunning: false,
    isBashRunning: false,
    isCompacting: false,
    autoCompactionEnabled: true,
    thinkingLevel: 'off',
    contextUsage: null,
    pendingMessageCount: 0,
    queuedMessages: { steering: [], followUp: [] }
  }
  const wrapper = shallowMount(ChatWindow, {
    global: {
      plugins: [i18n],
      stubs: { ChatComposer: { template: '<div><slot name="session-actions" /></div>' } }
    }
  })
  try {
    expect(wrapper.find('[data-testid="composer-context-usage"]').exists()).toBe(false)
    for (const percent of [0, 70, 80, 80.5, null]) {
      agent.state = {
        ...state,
        contextUsage: {
          percent,
          tokens: percent === null ? null : percent * 100,
          contextWindow: 10000
        }
      }
      await wrapper.vm.$nextTick()
      const usage = wrapper.find('[data-testid="composer-context-usage"]')
      if (percent === null) {
        expect(usage.exists()).toBe(false)
        continue
      }
      expect(usage.text()).toBe(`${percent.toLocaleString(i18n.global.locale.value)}%`)
      expect(usage.getComponent(Gauge).classes().includes('text-[var(--danger)]')).toBe(
        percent > 80
      )
      expect(usage.classes()).not.toContain('text-[var(--danger)]')
    }
  } finally {
    wrapper.unmount()
  }
})
