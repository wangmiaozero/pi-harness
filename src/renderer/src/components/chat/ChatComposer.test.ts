import {
  DOMWrapper,
  enableAutoUnmount,
  flushPromises,
  mount,
  type VueWrapper
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@renderer/i18n'
import { useAgentStore } from '@renderer/stores/agent'
import {
  useComposerQueueStore,
  type QueuedComposerDraft,
  type QueuedComposerRequest
} from '@renderer/stores/composer-queue'
import { useCompactionStore } from '@renderer/stores/compaction'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { useSessionStore } from '@renderer/stores/sessions'
import { useSettingsStore } from '@renderer/stores/settings'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { useSkillsStore } from '@renderer/stores/skills'
import type { ModelDefinition, PiSwitchAPI, ProviderProfile } from '@shared/ipc/api-types'
import ChatComposer from './ChatComposer.vue'
vi.mock('@renderer/features/agent-settings/WorkspaceVoiceControl.vue', () => ({
  default: { template: '<button aria-label="Realtime voice" />' }
}))

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  window.piSwitch = {
    on: vi.fn(() => () => undefined),
    skills: {
      list: vi.fn(() => Promise.resolve([...useSkillsStore().skills]))
    }
  } as unknown as PiSwitchAPI
})

afterEach(() => {
  delete window.piSwitch
  vi.restoreAllMocks()
})

describe('ChatComposer references', () => {
  function mountComposer() {
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  function useProject() {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    workspace.fileChildren = {
      '/code/test': [
        { name: 'src', path: '/code/test/src', isDirectory: true },
        { name: 'README.md', path: '/code/test/README.md', isDirectory: false }
      ],
      '/code/test/src': [
        { name: 'main', path: '/code/test/src/main', isDirectory: true },
        { name: 'app.ts', path: '/code/test/src/app.ts', isDirectory: false }
      ],
      '/code/test/src/main': [
        { name: 'app.ts', path: '/code/test/src/main/app.ts', isDirectory: false }
      ]
    }
    return workspace
  }

  function useChat(store: ReturnType<typeof useSessionStore>) {
    store.items = [
      {
        path: '/sessions/older.jsonl',
        id: 'chat-1',
        cwd: '/code/test',
        name: 'Design the parser',
        created: '2026-02-01T00:00:00.000Z',
        modified: '2026-02-01T00:00:00.000Z',
        messageCount: 6,
        firstMessage: 'Design the parser'
      }
    ]
  }

  function referenceMenu(): Element | null {
    return document.body.querySelector('[data-testid="composer-reference-menu"]')
  }

  async function typeReference(wrapper: VueWrapper, text: string) {
    if (text.includes('@')) {
      await openAddMenu(wrapper)
      await addMenuItem('composer-reference-trigger').trigger('click')
      await flushPromises()
    }
    const input = wrapper.get('[data-testid="composer-editor"]')
    input.element.textContent = text
    setContentSelection(input.element, text.length)
    await input.trigger('input')
    return input
  }

  it('lists folders and files after @ without earlier chats', async () => {
    useProject()
    useChat(useSessionStore())
    const wrapper = mountComposer()
    await typeReference(wrapper, 'Please @')

    const menu = referenceMenu()
    expect(menu?.textContent).toContain(i18n.global.t('workspace.referenceFiles'))
    expect(menu?.textContent).toContain('src/')
    expect(menu?.textContent).toContain('README.md')
    expect(menu?.textContent).not.toContain('app.ts')
    expect(menu?.textContent).not.toContain(i18n.global.t('workspace.referenceChats'))
    expect(menu?.textContent).not.toContain('Design the parser')
  })

  it('lists earlier chats after # and nothing else', async () => {
    useProject()
    useChat(useSessionStore())
    const wrapper = mountComposer()
    await typeReference(wrapper, 'Please #')

    const menu = document.body.querySelector('[data-testid="composer-chat-reference-menu"]')
    expect(menu?.textContent).toContain(i18n.global.t('workspace.referenceChats'))
    expect(menu?.textContent).toContain('Design the parser')
    expect(menu?.textContent).not.toContain('src/')
    expect(menu?.textContent).not.toContain('README.md')
    expect(referenceMenu()).toBeNull()
  })

  it('opens the next level with Tab on a folder and inserts the file there', async () => {
    const workspace = useProject()
    useChat(useSessionStore())
    const wrapper = mountComposer()
    const input = await typeReference(wrapper, 'Please @')

    await input.trigger('keydown', { key: 'Tab' })
    expect(workspace.draft).toBe('Please @src/')
    expect(referenceMenu()?.textContent).toContain('app.ts')
    expect(referenceMenu()?.textContent).not.toContain('README.md')

    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter', keyCode: 13 })
    expect(workspace.draft).toBe('Please @src/app.ts ')
    expect(referenceMenu()).toBeNull()
  })

  it('lists the next level as soon as the typed path ends with a slash', async () => {
    useProject()
    const wrapper = mountComposer()
    await typeReference(wrapper, 'Please @src/')

    const labels = [...(referenceMenu()?.querySelectorAll('[role="option"]') ?? [])].map(
      (option) => option.textContent
    )
    expect(labels).toHaveLength(2)
    expect(labels[0]).toContain('main')
    expect(labels[1]).toContain('app.ts')
  })

  it('enters a folder from the jump button at the end of its row', async () => {
    const workspace = useProject()
    const wrapper = mountComposer()
    await typeReference(wrapper, 'Please @')

    const open = referenceMenu()?.querySelector<HTMLElement>(
      '[data-testid="composer-reference-open"]'
    )
    expect(open).not.toBeNull()
    open!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()

    expect(workspace.draft).toBe('Please @src/')
    expect(referenceMenu()?.textContent).toContain('app.ts')
  })

  it('adds the selected chat as a reference chip and removes it again', async () => {
    const workspace = useProject()
    useChat(useSessionStore())
    const wrapper = mountComposer()
    const input = wrapper.get('[data-testid="composer-editor"]')
    input.element.textContent = 'Please #'
    setContentSelection(input.element, 8)
    await input.trigger('input')

    await input.trigger('keydown', { key: 'Enter', keyCode: 13 })

    expect(workspace.draft).toBe('Please')
    expect(workspace.draftChatRef).toEqual({
      id: 'chat-1',
      title: 'Design the parser',
      path: '/sessions/older.jsonl'
    })
    const chip = wrapper.get('[data-testid="composer-chat-reference"]')
    expect(chip.text()).toContain('#Design the parser')
    expect(document.body.querySelector('[data-testid="composer-chat-reference-menu"]')).toBeNull()

    await chip.get('button').trigger('click')
    expect(workspace.draftChatRef).toBeNull()
    expect(wrapper.find('[data-testid="composer-chat-reference"]').exists()).toBe(false)
  })

  it('removes the chat reference with Backspace at the start of the prompt', async () => {
    const workspace = useWorkspaceStore()
    workspace.draftChatRef = { id: 'chat-1', title: 'Older chat', path: '/sessions/older.jsonl' }

    const wrapper = mountComposer()
    const input = wrapper.get('[data-testid="composer-editor"]')
    setContentSelection(input.element, 0)
    await input.trigger('keydown', { key: 'Backspace' })

    expect(workspace.draftChatRef).toBeNull()
  })

  it('searches the workspace and inserts the selected file path', async () => {
    vi.useFakeTimers()
    try {
      const workspace = useProject()
      const search = vi.fn(async () => [
        {
          workspaceFolderId: 'test',
          workspaceFolderName: 'test',
          relativePath: 'src/main/app.ts',
          absolutePath: '/code/test/src/main/app.ts'
        }
      ])
      window.piSwitch = {
        ...window.piSwitch,
        workspace: { search }
      } as unknown as PiSwitchAPI
      const wrapper = mountComposer()
      await typeReference(wrapper, 'review @src')

      await vi.advanceTimersByTimeAsync(200)
      await flushPromises()
      expect(search).toHaveBeenCalledWith('src', 'workspace', undefined)
      const menu = document.body.querySelector('[data-testid="composer-reference-menu"]')
      expect(menu?.textContent).toContain(i18n.global.t('workspace.referenceMatches'))
      const match = [...(menu?.querySelectorAll('[role="option"]') ?? [])].find((option) =>
        option.textContent?.includes('src/main/app.ts')
      )
      expect(match).toBeDefined()
      match!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      await flushPromises()
      expect(workspace.draft).toBe('review @src/main/app.ts ')
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the reference menu from the toolbar button at the current caret', async () => {
    useProject()
    const workspace = useWorkspaceStore()
    workspace.draft = 'Review this'

    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()
    const input = wrapper.get('[data-testid="composer-editor"]')
    setContentSelection(input.element, 11)
    await openAddMenu(wrapper)
    await addMenuItem('composer-reference-trigger').trigger('click')
    await flushPromises()

    expect(workspace.draft).toBe('Review this @')
    expect(document.body.querySelector('[data-testid="composer-reference-menu"]')).not.toBeNull()
  })

  it('opens the slash menu from the toolbar button', async () => {
    useProject()
    const workspace = useWorkspaceStore()
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    await openAddMenu(wrapper)
    await addMenuItem('composer-slash-trigger').trigger('click')
    await flushPromises()

    expect(workspace.draft).toBe('/')
    expect(document.body.querySelector('[data-testid="composer-slash-menu"]')).not.toBeNull()
  })

  it('keeps a draft when the slash menu is opened from the toolbar button', async () => {
    useProject()
    const workspace = useWorkspaceStore()
    workspace.draft = 'Summarize this'
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    await openAddMenu(wrapper)
    await addMenuItem('composer-slash-trigger').trigger('click')
    await flushPromises()

    expect(workspace.draft).toBe('Summarize this')
    expect(document.body.querySelector('[data-testid="composer-slash-menu"]')).not.toBeNull()
  })
})

describe('ChatComposer skill mentions', () => {
  it('filters installed Skills after @ and selects with the keyboard', async () => {
    const skills = useSkillsStore()
    const workspace = useWorkspaceStore()
    skills.skills = [
      skill('apple-design', 'Apple platform design guidance'),
      skill('backend-review', 'Review backend services')
    ]

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    const input = wrapper.get('[data-testid="composer-editor"]')
    input.element.textContent = 'Please use @apple'
    setContentSelection(input.element, 17)
    await input.trigger('input')

    const menu = document.body.querySelector('[data-testid="composer-skill-menu"]')
    expect(menu?.textContent).toContain('@apple-design')
    expect(menu?.textContent).not.toContain('backend-review')

    await input.trigger('keydown', { key: 'Enter', keyCode: 13 })
    expect(workspace.draft).toBe('Please use')
    expect(workspace.draftSkill).toBe('apple-design')
    expect(wrapper.get('[data-testid="composer-skill-chip"]').text()).toContain('@apple-design')
    expect(document.body.querySelector('[data-testid="composer-skill-menu"]')).toBeNull()

    await wrapper.get('[data-testid="composer-skill-chip"] button').trigger('click')
    expect(workspace.draftSkill).toBeNull()
    expect(wrapper.find('[data-testid="composer-skill-chip"]').exists()).toBe(false)
  })

  it('removes the selected Skill chip with Backspace at the start of the prompt', async () => {
    const workspace = useWorkspaceStore()
    workspace.draftSkill = 'demo-skill'

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    const input = wrapper.get('[data-testid="composer-editor"]')
    setContentSelection(input.element, 0)
    await input.trigger('keydown', { key: 'Backspace' })

    expect(workspace.draftSkill).toBeNull()
  })

  it('opens the Skill menu from the toolbar button at the current caret', async () => {
    const skills = useSkillsStore()
    const workspace = useWorkspaceStore()
    skills.skills = [skill('demo-skill', 'Demo')]
    workspace.draft = 'Review this'

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await wrapper.vm.$nextTick()
    const input = wrapper.get('[data-testid="composer-editor"]')
    setContentSelection(input.element, 11)
    await openAddMenu(wrapper)
    await addMenuItem('composer-skill-trigger').trigger('click')
    await flushPromises()

    expect(workspace.draft).toBe('Review this @')
    expect(document.body.querySelector('[data-testid="composer-skill-menu"]')).not.toBeNull()
  })
})

function setContentSelection(element: Element, offset: number) {
  const node = element.firstChild ?? element.appendChild(document.createTextNode(''))
  const range = document.createRange()
  range.setStart(node, offset)
  range.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

async function openAddMenu(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="composer-add"]').trigger('keydown', { key: 'Enter' })
  await flushPromises()
}

function addMenuItem(testId: string) {
  return new DOMWrapper(document.body).get(`[data-testid="${testId}"]`)
}

describe('ChatComposer Add menu', () => {
  it('keeps editor focus after selecting or canceling an image attachment', async () => {
    const models = useModelsStore()
    useProvidersStore().items = [provider()]
    models.items = [model('vision', true)]
    models.active = { providerKey: 'provider', modelId: 'vision' }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const wrapper = mount(ChatComposer, {
        attachTo: document.body,
        props: { soundEnabled: false },
        global: { plugins: [i18n] }
      })
      const editor = wrapper.get('[data-testid="composer-editor"]')
      const picker = wrapper.get<HTMLInputElement>('input[type="file"]')
      const pickerClick = vi.spyOn(picker.element, 'click').mockImplementation(() => {})
      await openAddMenu(wrapper)
      await addMenuItem('composer-add-image').trigger('click')
      expect(pickerClick).toHaveBeenCalledOnce()
      const file = new File(['fixture'], 'fixture.png', { type: 'image/png' })
      Object.defineProperty(picker.element, 'files', { value: [file] })
      await picker.trigger('change')
      expect(document.activeElement).toBe(editor.element)
      await vi.runOnlyPendingTimersAsync()
      expect(document.activeElement).toBe(editor.element)

      await openAddMenu(wrapper)
      await addMenuItem('composer-add-image').trigger('click')
      await vi.runOnlyPendingTimersAsync()
      await picker.trigger('cancel')
      expect(document.activeElement).toBe(editor.element)
    } finally {
      vi.useRealTimers()
    }
  })

  it('applies and clears Goal and Plan choices for the normal send action', async () => {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    workspace.draft = 'Inspect this'
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    for (const mode of ['goal', 'plan'] as const) {
      await openAddMenu(wrapper)
      const choice = addMenuItem(`composer-mode-${mode}`)
      expect(choice.attributes('aria-checked')).toBe('false')
      await choice.trigger('click')
      await wrapper.get('.command-execute-button').trigger('click')
      expect(wrapper.emitted('send')?.at(-1)).toEqual([null, mode])

      await openAddMenu(wrapper)
      const selected = addMenuItem(`composer-mode-${mode}`)
      expect(selected.attributes('aria-checked')).toBe('true')
      await selected.trigger('click')
      await wrapper.get('.command-execute-button').trigger('click')
      expect(wrapper.emitted('send')?.at(-1)).toEqual([null, 'agent'])
    }
  })
})

describe('ChatComposer model capabilities', () => {
  it('only enables image input for models that declare vision support', async () => {
    const models = useModelsStore()
    const providers = useProvidersStore()
    const workspace = useWorkspaceStore()
    providers.items = [provider()]
    models.items = [model('text-only', false), model('vision', true)]
    models.active = { providerKey: 'provider', modelId: 'text-only' }
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await openAddMenu(wrapper)
    const attach = addMenuItem('composer-add-image')
    expect(attach.attributes('data-disabled')).toBeDefined()

    models.active = { providerKey: 'provider', modelId: 'vision' }
    await wrapper.vm.$nextTick()
    expect(attach.attributes('data-disabled')).toBeUndefined()

    workspace.addDraftImages([
      {
        id: 'image-1',
        name: 'image.png',
        size: 1,
        type: 'image',
        data: 'TQ==',
        mimeType: 'image/png'
      }
    ])
    await wrapper.vm.$nextTick()
    expect(wrapper.get('.command-execute-button').attributes('disabled')).toBeUndefined()

    models.active = { providerKey: 'provider', modelId: 'text-only' }
    await wrapper.vm.$nextTick()
    expect(wrapper.get('.command-execute-button').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(String(i18n.global.t('workspace.imageUnsupported')))
  })

  it('routes dedicated image models as image requests from the composer', async () => {
    const models = useModelsStore()
    const providers = useProvidersStore()
    const workspace = useWorkspaceStore()
    providers.items = [provider()]
    models.items = [model('step-image-edit-2', false)]
    models.active = { providerKey: 'provider', modelId: 'step-image-edit-2' }
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    workspace.draft = 'draw a lighthouse'

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await openAddMenu(wrapper)
    const attach = addMenuItem('composer-add-image')
    expect(attach.attributes('data-disabled')).toBeUndefined()

    await wrapper.get('.command-execute-button').trigger('click')

    expect(wrapper.emitted('send')).toEqual([
      [{ providerKey: 'provider', modelId: 'step-image-edit-2' }, 'agent']
    ])
  })
})

describe('ChatComposer manual compaction', () => {
  it('compacts the current session from the Add menu', async () => {
    const sessions = useSessionStore()
    const compaction = useCompactionStore()
    const request = vi.spyOn(compaction, 'requestSmartCompaction').mockResolvedValue({
      status: 'compacted'
    })
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await openAddMenu(wrapper)
    const button = addMenuItem('composer-compact')
    expect(button.attributes('data-disabled')).toBeDefined()

    sessions.addTransientSession('session-1', '/code/project', 'hello')
    sessions.selectSession('session-1')
    await wrapper.vm.$nextTick()
    expect(button.attributes('data-disabled')).toBeUndefined()
    await button.trigger('click')
    expect(request).toHaveBeenCalledExactlyOnceWith({ sessionId: 'session-1', force: true })
  })

  it('disables manual compaction while the current task is running', async () => {
    const sessions = useSessionStore()
    const agent = useAgentStore()
    sessions.addTransientSession('session-1', '/code/project', 'hello')
    sessions.selectSession('session-1')
    agent.sending = true
    agent.sendingSessionId = 'session-1'
    agent.runningIds = ['session-1']
    agent.streaming = { ...agent.streaming, isStreaming: true }

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await openAddMenu(wrapper)
    expect(addMenuItem('composer-compact').attributes('data-disabled')).toBeDefined()
    await wrapper.get('[data-testid="composer-abort"]').trigger('click')
    expect(wrapper.emitted('abort')).toHaveLength(1)
  })
})

describe('ChatComposer submission lock', () => {
  it('blocks editing, paste and duplicate sends until submission settles', async () => {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    workspace.draft = 'Original message'
    const wrapper = mount(ChatComposer, {
      props: { soundEnabled: false, submitting: true },
      global: { plugins: [i18n] }
    })
    const editor = wrapper.get('[data-testid="composer-editor"]')
    expect(editor.attributes('contenteditable')).toBe('false')
    expect(editor.attributes('aria-disabled')).toBe('true')
    expect(wrapper.get('.command-execute-button').attributes('disabled')).toBeDefined()
    await editor.trigger('keydown', { key: 'Enter' })
    await editor.trigger('paste', { clipboardData: { items: [], getData: () => 'late edit' } })
    expect(workspace.draft).toBe('Original message')
    expect(wrapper.emitted('send')).toBeUndefined()
    await wrapper.setProps({ submitting: false })
    expect(editor.attributes('contenteditable')).toBe('plaintext-only')
    expect(wrapper.get('.command-execute-button').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('scopes a pending agent submission to its conversation', async () => {
    const sessions = useSessionStore()
    const agent = useAgentStore()
    sessions.addTransientSession('sending-chat', '/code/a', 'A')
    sessions.addTransientSession('other-chat', '/code/b', 'B')
    sessions.selectSession('sending-chat')
    agent.sending = true
    agent.sendingSessionId = 'sending-chat'
    const wrapper = mount(ChatComposer, {
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    expect(wrapper.get('[data-testid="composer-editor"]').attributes('contenteditable')).toBe(
      'false'
    )
    sessions.selectSession('other-chat')
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="composer-editor"]').attributes('contenteditable')).toBe(
      'plaintext-only'
    )
    wrapper.unmount()
  })

  it('keeps text typed into the focused editor across a session switch', async () => {
    const sessions = useSessionStore()
    const workspace = useWorkspaceStore()
    sessions.addTransientSession('chat-a', '/code/a', 'A')
    sessions.addTransientSession('chat-b', '/code/b', 'B')
    sessions.selectSession('chat-a')
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    const editor = wrapper.get('[data-testid="composer-editor"]')
    ;(editor.element as HTMLElement).focus()
    editor.element.textContent = 'Check the first message'
    sessions.selectSession('chat-b')
    sessions.selectSession('chat-a')
    await wrapper.vm.$nextTick()
    expect(editor.element.textContent).toBe('Check the first message')
    workspace.draft = 'from the store'
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(editor.element.textContent).toBe('from the store')
    wrapper.unmount()
  })
})

describe('ChatComposer ultra fire border', () => {
  it('puts BURNING BORDER on the input box only in ultra', async () => {
    const agent = useAgentStore()
    const settings = useSettingsStore()
    settings.settings = { composerFireEnabled: true } as NonNullable<typeof settings.settings>
    const wrapper = mount(ChatComposer, {
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    expect(wrapper.find('[data-testid="agent-aura-fire-border"]').exists()).toBe(false)

    agent.thinkingLevel = 'ultra'
    await wrapper.vm.$nextTick()
    const fire = wrapper.get('[data-testid="agent-aura-fire-border"]')
    expect(wrapper.get('.command-console-input').classes()).toContain(
      'command-console-input--ultra'
    )
    expect(wrapper.get('[data-testid="chat-composer"]').classes()).toContain(
      'command-console--ultra'
    )
    expect(fire.element.parentElement?.querySelector('.command-console-input')).toBeTruthy()
  })

  it('keeps the flame off by default in ultra', () => {
    const agent = useAgentStore()
    agent.thinkingLevel = 'ultra'
    const wrapper = mount(ChatComposer, {
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    expect(wrapper.find('[data-testid="agent-aura-fire-border"]').exists()).toBe(false)
    expect(wrapper.get('.command-console-input').classes()).not.toContain(
      'command-console-input--ultra'
    )
  })

  it('removes the flame and restores the normal input style when disabled', async () => {
    const agent = useAgentStore()
    const settings = useSettingsStore()
    agent.thinkingLevel = 'ultra'
    settings.settings = { composerFireEnabled: true } as NonNullable<typeof settings.settings>
    const wrapper = mount(ChatComposer, {
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    expect(wrapper.find('[data-testid="agent-aura-fire-border"]').exists()).toBe(true)

    settings.settings.composerFireEnabled = false
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="agent-aura-fire-border"]').exists()).toBe(false)
    expect(wrapper.get('.command-console-input').classes()).not.toContain(
      'command-console-input--ultra'
    )
    expect(wrapper.get('[data-testid="chat-composer"]').classes()).not.toContain(
      'command-console--ultra'
    )
    expect(agent.thinkingLevel).toBe('ultra')

    settings.settings.composerFireEnabled = true
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="agent-aura-fire-border"]').exists()).toBe(true)
  })
})

function provider(): ProviderProfile {
  return {
    id: 'provider-id',
    key: 'provider',
    name: 'Provider',
    displayName: 'Provider',
    enabled: true,
    protocol: 'openai-completions',
    baseUrl: 'https://example.com',
    apiKeyRef: null,
    apiKey: null,
    headers: {},
    authHeader: true,
    timeout: null,
    defaultModelId: null,
    modelCount: 2,
    createdAt: 0,
    updatedAt: 0
  }
}

function model(modelId: string, vision: boolean): ModelDefinition {
  return {
    id: `provider-id:${modelId}`,
    providerId: 'provider-id',
    modelId,
    displayName: modelId,
    protocol: 'openai-completions',
    enabled: true,
    capabilities: { text: true, vision },
    contextWindow: 128_000,
    maxOutputTokens: 8_192,
    reasoning: false,
    vision,
    tools: true,
    streaming: true,
    thinkingLevels: null,
    metadata: {},
    createdAt: 0,
    updatedAt: 0
  }
}

function skill(name: string, description: string) {
  return {
    name,
    description,
    path: `/skills/${name}`,
    source: '/skills',
    isValid: true,
    issues: [],
    lastModified: null,
    hasReadme: true,
    origin: 'local' as const,
    scope: 'global' as const
  }
}

describe('ChatComposer image drafts', () => {
  beforeEach(() => {
    const models = useModelsStore()
    const providers = useProvidersStore()
    const workspace = useWorkspaceStore()
    providers.items = [provider()]
    models.items = [model('vision', true)]
    models.active = { providerKey: 'provider', modelId: 'vision' }
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(() => undefined)
  })

  async function selectImage(wrapper: VueWrapper) {
    const input = wrapper.get('input[type="file"]')
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'shot.png', {
      type: 'image/png'
    })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
  }

  async function finishReading() {
    const reader = vi.mocked(FileReader.prototype.readAsDataURL).mock.contexts[0] as FileReader
    Object.defineProperty(reader, 'result', { value: 'data:image/png;base64,iVBORw==' })
    reader.dispatchEvent(new ProgressEvent('load'))
    await flushPromises()
  }

  function mountComposer() {
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  function startRunning() {
    const sessions = useSessionStore()
    sessions.addTransientSession('session-1', '/code/project', 'hello')
    sessions.selectSession('session-1')
    useAgentStore().runningIds = ['session-1']
    return sessions
  }

  it.each(['Please review the screenshot', ''])(
    'keeps the image in the draft during a run until Enter submits it with %j',
    async (text) => {
      startRunning()
      const workspace = useWorkspaceStore()
      const wrapper = mountComposer()
      const editor = wrapper.get('[data-testid="composer-editor"]')
      await selectImage(wrapper)
      expect(document.activeElement).toBe(editor.element)
      editor.element.textContent = text
      await editor.trigger('input')
      expect(workspace.draft).toBe(text)
      await editor.trigger('keydown', { key: 'Enter' })
      expect(wrapper.emitted('send')).toBeUndefined()

      await finishReading()
      expect(workspace.draftImages).toHaveLength(1)
      expect(wrapper.emitted('send')).toBeUndefined()
      expect(wrapper.find('[data-testid="composer-follow-up-queue"]').exists()).toBe(false)

      await editor.trigger('keydown', { key: 'Enter' })
      expect(wrapper.emitted('send')).toEqual([[null, 'agent']])
    }
  )

  it('keeps attachments with the original chat if the user switches chats during the read', async () => {
    const sessions = startRunning()
    const workspace = useWorkspaceStore()
    const wrapper = mountComposer()
    await selectImage(wrapper)

    sessions.addTransientSession('session-2', '/code/project', 'second chat')
    sessions.selectSession('session-2')
    await finishReading()
    expect(workspace.draftImages).toHaveLength(0)

    sessions.selectSession('session-1')
    await flushPromises()
    expect(workspace.draftImages.map((image) => image.name)).toEqual(['shot.png'])
    await wrapper
      .get(`button[aria-label="${i18n.global.t('workspace.removeImage')}"]`)
      .trigger('click')
    expect(workspace.draftImages).toHaveLength(0)
  })
})

describe('ChatComposer task queue', () => {
  beforeEach(() => {
    const models = useModelsStore()
    const workspace = useWorkspaceStore()
    useProvidersStore().items = [provider()]
    models.items = [model('vision', true)]
    models.active = { providerKey: 'provider', modelId: 'vision' }
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    const sessions = useSessionStore()
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
  })

  function mountComposer() {
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  async function typeDraft(wrapper: VueWrapper, text: string) {
    const editor = wrapper.get('[data-testid="composer-editor"]')
    editor.element.textContent = text
    await editor.trigger('input')
    return editor
  }

  function queueEntry(text: string): [QueuedComposerDraft, QueuedComposerRequest] {
    return [
      { text, skill: 'demo-skill', chatRef: null, images: [], mode: 'plan' },
      { runtimeText: text, displayText: text, images: [], preset: 'full' }
    ]
  }

  it.each([
    ['Cmd', { metaKey: true }],
    ['Ctrl', { ctrlKey: true }]
  ])('queues with %s+Enter while a task runs and steers with Enter', async (_label, modifier) => {
    useAgentStore().runningIds = ['session-1']
    const wrapper = mountComposer()
    const editor = await typeDraft(wrapper, 'Then update the docs')

    await editor.trigger('keydown', { key: 'Enter', keyCode: 13, ...modifier })
    expect(wrapper.emitted('queue')).toEqual([['agent']])
    expect(wrapper.emitted('send')).toBeUndefined()

    await editor.trigger('keydown', { key: 'Enter', keyCode: 13 })
    expect(wrapper.emitted('send')).toEqual([[null, 'agent']])
    expect(wrapper.text()).toContain('+Enter')
  })

  it('sends with Cmd+Enter when nothing is running and the queue is empty', async () => {
    const wrapper = mountComposer()
    const editor = await typeDraft(wrapper, 'Start now')
    await editor.trigger('keydown', { key: 'Enter', keyCode: 13, metaKey: true })
    expect(wrapper.emitted('send')).toEqual([[null, 'agent']])
    expect(wrapper.emitted('queue')).toBeUndefined()
  })

  it('pages queued items two at a time with send now, edit and remove actions', async () => {
    const agent = useAgentStore()
    const workspace = useWorkspaceStore()
    const queue = useComposerQueueStore()
    agent.runningIds = ['session-1']
    const first = queue.enqueue('session-1', ...queueEntry('Write the changelog'))
    queue.enqueue('session-1', ...queueEntry('Run the release checks'))
    queue.enqueue('session-1', ...queueEntry('Tidy the README'))
    const runNow = vi.spyOn(queue, 'runNow').mockResolvedValue(true)
    const wrapper = mountComposer()
    await flushPromises()

    const items = () => wrapper.findAll('[data-testid="composer-queue-item"]')
    const page = () => wrapper.find('[data-testid="composer-queue-page"]')
    expect(page().text()).toBe('1/2')
    expect(wrapper.get('[data-testid="composer-queue-prev"]').attributes('disabled')).toBeDefined()
    expect(items().map((item) => item.text())).toEqual([
      expect.stringContaining('Write the changelog'),
      expect.stringContaining('Run the release checks')
    ])

    await items()[1].get('[data-testid="composer-queue-run"]').trigger('click')
    expect(runNow).toHaveBeenCalledWith('session-1', queue.itemsFor('session-1')[1].id)

    await wrapper.get('[data-testid="composer-queue-next"]').trigger('click')
    expect(page().text()).toBe('2/2')
    expect(wrapper.get('[data-testid="composer-queue-next"]').attributes('disabled')).toBeDefined()
    expect(items()).toHaveLength(1)
    expect(items()[0].text()).toContain('3')
    expect(items()[0].text()).toContain('Tidy the README')

    await items()[0].get('[data-testid="composer-queue-remove"]').trigger('click')
    expect(queue.itemsFor('session-1').map((item) => item.draft.text)).toEqual([
      'Write the changelog',
      'Run the release checks'
    ])
    expect(page().exists()).toBe(false)
    expect(items()).toHaveLength(2)

    queue.enqueue('session-1', ...queueEntry('Ship the build'))
    await flushPromises()
    expect(page().text()).toBe('2/2')
    expect(items().map((item) => item.text())).toEqual([expect.stringContaining('Ship the build')])

    await wrapper.get('[data-testid="composer-queue-prev"]').trigger('click')
    await items()[0].get('[data-testid="composer-queue-edit"]').trigger('click')
    expect(queue.itemsFor('session-1').map((item) => item.id)).not.toContain(first.id)
    expect(workspace.draft).toBe('Write the changelog')
    expect(workspace.draftSkill).toBe('demo-skill')
    expect(wrapper.get('[data-testid="composer-editor"]').element.textContent).toBe(
      'Write the changelog'
    )
  })
  it('shows messages already handed to Pi without item actions', async () => {
    useAgentStore().runningIds = ['session-1']
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false, pendingQueue: { steering: ['Use the new API'], followUp: [] } },
      global: { plugins: [i18n] }
    })
    const pending = wrapper.get('[data-testid="composer-pending-item"]')
    expect(pending.text()).toContain('Use the new API')
    expect(pending.find('button').exists()).toBe(false)
  })
})

describe('ChatComposer missing project folder', () => {
  it('explains a session whose folder was deleted and blocks sending and model switching', async () => {
    const missingRoots = vi.fn(async (roots: string[]) =>
      roots.filter((root) => root === '/code/gone')
    )
    window.piSwitch = {
      ...window.piSwitch,
      workspace: { missingRoots }
    } as unknown as PiSwitchAPI
    const models = useModelsStore()
    const workspace = useWorkspaceStore()
    useProvidersStore().items = [provider()]
    models.items = [model('vision', true)]
    models.active = { providerKey: 'provider', modelId: 'vision' }
    workspace.projectRoots = ['/code/gone']
    workspace.pickedCwd = '/code/gone'
    const sessions = useSessionStore()
    sessions.addTransientSession('session-gone', '/code/gone', 'hello')
    sessions.selectSession('session-gone')
    const setModel = vi.spyOn(useAgentStore(), 'setModel')

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await flushPromises()
    const editor = wrapper.get('[data-testid="composer-editor"]')
    editor.element.textContent = 'Still there?'
    await editor.trigger('input')

    expect(missingRoots).toHaveBeenCalledWith(expect.arrayContaining(['/code/gone']))
    expect(wrapper.get('[data-testid="composer-folder-missing"]').text()).toContain('/code/gone')
    expect(
      wrapper.get(`button[aria-label="${i18n.global.t('workspace.send')}"]`).attributes()
    ).toHaveProperty('disabled')
    await editor.trigger('keydown', { key: 'Enter', keyCode: 13 })
    expect(wrapper.emitted('send')).toBeUndefined()
    expect(setModel).not.toHaveBeenCalled()
  })
})

describe('ChatComposer empty draft continue', () => {
  function conversationWithHistory(history: 'loaded' | 'empty') {
    const sessions = useSessionStore()
    const workspace = useWorkspaceStore()
    const agent = useAgentStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
    agent.messages = history === 'loaded' ? [{ role: 'user', content: 'hello' }] : []
    return { sessions, workspace, agent }
  }

  it('sends continue from the send button when the conversation has history', async () => {
    conversationWithHistory('loaded')
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    const button = wrapper.get('.command-execute-button')
    expect(button.attributes('disabled')).toBeUndefined()

    await button.trigger('click')

    expect(wrapper.emitted('send')).toEqual([[null, 'agent', false, 'continue']])
  })

  it('sends continue from the keyboard when the conversation has history', async () => {
    conversationWithHistory('loaded')
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })

    await wrapper.get('[data-testid="composer-editor"]').trigger('keydown', {
      key: 'Enter',
      keyCode: 13
    })

    expect(wrapper.emitted('send')).toEqual([[null, 'agent', false, 'continue']])
  })

  it('keeps the send button disabled without history', async () => {
    conversationWithHistory('empty')
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })

    expect(wrapper.get('.command-execute-button').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="composer-editor"]').trigger('keydown', {
      key: 'Enter',
      keyCode: 13
    })
    expect(wrapper.emitted('send')).toBeUndefined()
  })

  it('keeps the typed text instead of continue', async () => {
    const { workspace } = conversationWithHistory('loaded')
    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    const editor = wrapper.get('[data-testid="composer-editor"]')
    editor.element.textContent = 'carry on'
    await editor.trigger('input')
    expect(workspace.draft).toBe('carry on')

    await wrapper.get('.command-execute-button').trigger('click')

    expect(wrapper.emitted('send')).toEqual([[null, 'agent']])
  })
})

describe('ChatComposer continue while a task runs', () => {
  it('sends continue instead of queueing an empty composer', async () => {
    const sessions = useSessionStore()
    const workspace = useWorkspaceStore()
    const agent = useAgentStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
    agent.messages = [{ role: 'user', content: 'hello' }]
    agent.runningIds = ['session-1']

    const wrapper = mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
    await wrapper.get('[data-testid="composer-editor"]').trigger('keydown', {
      key: 'Enter',
      code: 'KeyQ',
      ctrlKey: true,
      keyCode: 13
    })

    expect(wrapper.emitted('queue')).toBeUndefined()
    expect(wrapper.emitted('send')).toEqual([[null, 'agent', false, 'continue']])
  })
})

describe('ChatComposer newline insertion', () => {
  function mountComposer() {
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  it('inserts a newline at the caret without rewriting the editor content', async () => {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    const wrapper = mountComposer()
    const editor = wrapper.get('[data-testid="composer-editor"]')
    editor.element.textContent = 'hello world'
    await editor.trigger('input')

    const field = editor.element as HTMLElement
    field.focus()
    setContentSelection(field, 5)
    await editor.trigger('keydown', { key: 'Enter', shiftKey: true, keyCode: 13 })

    expect(workspace.draft).toBe('hello\n world')
    expect(editor.element.textContent).toBe('hello\n world')
    const selection = window.getSelection()
    expect(selection?.anchorNode?.textContent).toBe('hello\n world')
    expect(selection?.anchorOffset).toBe(6)
  })
})

describe('ChatComposer text paste', () => {
  function mountComposer() {
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  function dispatchPaste(element: Element, text: string): Event {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { items: [], getData: () => text }
    })
    element.dispatchEvent(event)
    return event
  }

  it('leaves plain text to the browser instead of rewriting the editor', async () => {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    const wrapper = mountComposer()
    const editor = wrapper.get('[data-testid="composer-editor"]')

    // The browser inserts the clipboard text itself; writing it by hand here is
    // what used to leave the caret in front of the pasted text.
    expect(dispatchPaste(editor.element, 'line one\r\nline two').defaultPrevented).toBe(false)
    const pasted = document.createTextNode('line one\nline two')
    editor.element.replaceChildren(pasted)
    editor.element.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    expect(workspace.draft).toBe('line one\nline two')
    expect(editor.element.firstChild).toBe(pasted)
  })

  it('keeps the editor text when the draft only differs by line endings', async () => {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    const wrapper = mountComposer()
    const editor = wrapper.get('[data-testid="composer-editor"]')
    const typed = document.createTextNode('line one\r\nline twoX')
    editor.element.replaceChildren(typed)
    ;(editor.element as HTMLElement).focus()

    editor.element.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()

    expect(workspace.draft).toBe('line one\nline twoX')
    // Rewriting textContent here moved the caret to the start, so the next
    // typed character landed before the first character.
    expect(editor.element.firstChild).toBe(typed)
  })
})

describe('ChatComposer MCP tools', () => {
  function mountWithMcpTools() {
    const workspace = useWorkspaceStore()
    const sessions = useSessionStore()
    const agent = useAgentStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
    agent.toolsKnown = true
    agent.tools = [
      {
        name: 'mcp__github__search_issues',
        description: 'Search GitHub issues',
        active: true,
        source: 'mcp'
      },
      { name: 'bash', description: 'Run a command', active: true, source: 'builtin' }
    ]
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  it('lists active MCP tools in the slash menu with their server', async () => {
    mountWithMcpTools()
    const editor = new DOMWrapper(document.body).get('[data-testid="composer-editor"]')
    editor.element.textContent = '/git'
    setContentSelection(editor.element, 4)
    await editor.trigger('input')

    const menu = document.body.querySelector('[data-testid="composer-slash-menu"]')
    expect(menu?.textContent).toContain('/github:search_issues')
    expect(menu?.textContent).toContain(i18n.global.t('workspace.slashSource.mcp'))
  })

  it('inserts a prompt that asks Pi to call the chosen MCP tool', async () => {
    const workspace = useWorkspaceStore()
    mountWithMcpTools()
    const editor = new DOMWrapper(document.body).get('[data-testid="composer-editor"]')
    editor.element.textContent = '/git'
    setContentSelection(editor.element, 4)
    await editor.trigger('input')
    await editor.trigger('keydown', { key: 'Enter', keyCode: 13 })

    const instruction = i18n.global.t('workspace.mcpToolInstruction', {
      tool: 'mcp__github__search_issues'
    })
    expect(workspace.draft).toBe(`${instruction} `)
  })

  it('re-reads the tool list when the menu opens, so late MCP tools can appear', async () => {
    const workspace = useWorkspaceStore()
    const sessions = useSessionStore()
    const agent = useAgentStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
    // The session loaded before the MCP server connected, so the first read had no MCP tools.
    agent.toolsKnown = true
    agent.tools = []
    const command = vi.fn((_sessionId: string, input: { type: string }) =>
      Promise.resolve(input.type === 'get_tools' ? [] : null)
    )
    window.piSwitch = {
      ...(window.piSwitch as PiSwitchAPI),
      on: vi.fn(() => () => undefined),
      skills: { list: vi.fn(() => Promise.resolve([...useSkillsStore().skills])) },
      agent: { command }
    } as unknown as PiSwitchAPI
    mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })

    const editor = new DOMWrapper(document.body).get('[data-testid="composer-editor"]')
    editor.element.textContent = '/mcp'
    setContentSelection(editor.element, 4)
    await editor.trigger('input')
    await flushPromises()

    expect(command).toHaveBeenCalledWith('session-1', { type: 'get_tools' })
  })
})

describe('ChatComposer slash command autocomplete', () => {
  function mountComposer() {
    const workspace = useWorkspaceStore()
    workspace.projectRoots = ['/code/test']
    workspace.pickedCwd = '/code/test'
    const sessions = useSessionStore()
    sessions.addTransientSession('session-1', '/code/test', 'hello')
    sessions.selectSession('session-1')
    return mount(ChatComposer, {
      attachTo: document.body,
      props: { soundEnabled: false },
      global: { plugins: [i18n] }
    })
  }

  async function typeDraft(wrapper: VueWrapper, text: string) {
    const editor = wrapper.get('[data-testid="composer-editor"]')
    editor.element.textContent = text
    setContentSelection(editor.element, text.length)
    await editor.trigger('input')
    return editor
  }

  function menu() {
    return document.body.querySelector('[data-testid="composer-slash-menu"]')
  }

  it('filters the list and shows the completion for the best match while typing', async () => {
    const wrapper = mountComposer()
    await typeDraft(wrapper, '/na')

    expect(menu()?.textContent).toContain('/name')
    expect(menu()?.textContent).not.toContain('/session')
    expect(wrapper.get('[data-testid="composer-slash-ghost-text"]').text()).toBe('me')
  })

  it('accepts the completion into the input with Tab and closes the menu', async () => {
    const wrapper = mountComposer()
    const workspace = useWorkspaceStore()
    const editor = await typeDraft(wrapper, '/na')

    await editor.trigger('keydown', { key: 'Tab', keyCode: 9 })

    expect(workspace.draft).toBe('/name ')
    expect(menu()).toBeNull()
  })

  it('shows the argument hint for the selected command that takes arguments', async () => {
    const wrapper = mountComposer()
    await typeDraft(wrapper, '/ren')

    expect(document.body.querySelector('[data-testid="composer-slash-hint"]')?.textContent).toContain(
      i18n.global.t('workspace.slashRenameHint')
    )
  })

  it('keeps the argument hint visible after the command is accepted', async () => {
    const wrapper = mountComposer()
    await typeDraft(wrapper, '/name ')

    expect(
      wrapper.get('[data-testid="composer-slash-ghost-text"]').text().trim()
    ).toBe(i18n.global.t('workspace.slashRenameHint'))
  })

  it('does not hint at arguments for a command that takes none', async () => {
    const wrapper = mountComposer()
    await typeDraft(wrapper, '/session ')

    expect(wrapper.find('[data-testid="composer-slash-ghost"]').exists()).toBe(false)
  })

  it('keeps Skill entries listed and selectable in the slash menu', async () => {
    const skills = useSkillsStore()
    const workspace = useWorkspaceStore()
    skills.skills = [skill('apple-design', 'Apple platform design guidance')]
    const wrapper = mountComposer()
    const editor = await typeDraft(wrapper, '/skill')

    expect(menu()?.textContent).toContain('/skill:apple-design')

    await editor.trigger('keydown', { key: 'Tab', keyCode: 9 })
    expect(workspace.draft).toBe('/skill:apple-design ')
  })
})
