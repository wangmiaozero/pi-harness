// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, onUpdated, type PropType } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { i18n } from '@renderer/i18n'
import type { HarnessRun } from '@shared/types/harness'
import type { AssistantMessage } from '@shared/types/workspace'
import MessageHistory from './MessageHistory.vue'
import type { ConversationItem, HistoryItem } from './message-activity'

function items(): HistoryItem[] {
  return [
    {
      key: 'call',
      message: {
        role: 'assistant',
        model: 'test',
        provider: 'test',
        content: [
          {
            type: 'toolCall',
            toolCallId: 'bash-1',
            toolName: 'bash',
            input: { command: 'pnpm typecheck' }
          }
        ]
      }
    }
  ]
}
const global = { plugins: [i18n], stubs: { BranchNavigator: true, Dialog: true } }

async function openDetails(element: Element, open: boolean) {
  ;(element as HTMLDetailsElement).open = open
  element.dispatchEvent(new Event('toggle'))
  await flushPromises()
}

describe('MessageHistory activities', () => {
  it('prioritizes visible history, keeps its anchors and cancels queued work on switch', async () => {
    let notify!: IntersectionObserverCallback
    const observed = new Set<Element>()
    const cancel = vi.fn()
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          notify = callback
        }
        observe(node: Element) {
          observed.add(node)
        }
        unobserve(node: Element) {
          observed.delete(node)
        }
        disconnect() {
          observed.clear()
        }
      }
    )
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    )
    vi.stubGlobal('cancelAnimationFrame', cancel)
    const history: HistoryItem[] = Array.from({ length: 150 }, (_, index) => ({
      key: String(index),
      message:
        index % 2
          ? {
              role: 'assistant',
              model: 'test',
              provider: 'test',
              content: [{ type: 'text', text: `**Answer ${index}**` }]
            }
          : { role: 'user', content: index ? `Prompt ${index}` : '/skill:demo example' }
    }))
    history[2].message = { role: 'user', content: [{ type: 'text', text: 'Text block' }] }
    const wrapper = mount(MessageHistory, {
      props: { items: history, userName: 'Me', assistantName: 'Pi' },
      global: { ...global, stubs: { ...global.stubs, DeferredMarkdown: true } }
    })
    try {
      await wrapper.vm.$nextTick()
      expect(wrapper.findAll('.message-hud')).toHaveLength(history.length)
      expect(wrapper.findAll('.message-hud[data-chat-tail]')).toHaveLength(2)
      expect(wrapper.get('[data-minimap-id="0"]').text()).toContain('@demo example')
      const userBlock = wrapper.get('[data-minimap-id="2"]')
      expect(userBlock.text()).toContain('Text block')
      expect(observed.has(userBlock.element)).toBe(true)
      expect(wrapper.get('[data-minimap-id="149"]').classes()).toContain('message-part')
      const early = wrapper.get('[data-minimap-id="101"]')
      expect(early.text()).toContain('Answer 101')
      expect(observed.has(early.element)).toBe(true)
      notify(
        [{ isIntersecting: true, target: early.element }] as IntersectionObserverEntry[],
        {} as IntersectionObserver
      )
      await wrapper.vm.$nextTick()
      expect(wrapper.get('[data-minimap-id="101"]').classes()).toContain('message-part')
      expect(observed.has(early.element)).toBe(false)
      expect(frames).toHaveLength(1)
      const remaining = observed.size
      frames.shift()!(0)
      await wrapper.vm.$nextTick()
      expect(observed.size).toBeLessThan(remaining)
      expect(observed.size).toBeGreaterThan(0)
      await wrapper.setProps({ items: [] })
      expect(observed.size).toBe(0)
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  it('preserves the measured height when a reply moves out of the live tail', async () => {
    const history: HistoryItem[] = [
      { key: 'first', message: { role: 'user', content: 'Explain' } },
      ...items(),
      { key: 'next', message: { role: 'user', content: 'Continue' } }
    ]
    const wrapper = mount(MessageHistory, {
      props: { items: history, userName: 'Me', assistantName: 'Pi', running: true },
      global
    })
    const row = wrapper.get('[data-testid="assistant-turn"][data-chat-tail]').element as HTMLElement
    const measure = vi
      .spyOn(row, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 500, 162.625))
    const [reply] = items()
    if (reply.message.role !== 'assistant') throw new Error('Expected assistant fixture')
    await wrapper.setProps({ liveMessage: reply.message })
    expect(measure).not.toHaveBeenCalled()
    await wrapper.setProps({ items: [...history, { ...reply, key: 'new-call' }], liveMessage: null })
    expect(row.hasAttribute('data-chat-tail')).toBe(false)
    expect(row.style.containIntrinsicHeight).toBe('auto 162.625px')
    expect(measure).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('keeps the rendered reply when streaming ends and Pi supplies the entry IDs', async () => {
    const question: HistoryItem = { key: 'message-0', message: { role: 'user', content: 'Rows' } }
    const reply: AssistantMessage = {
      role: 'assistant',
      provider: 'fixture',
      model: 'fixture',
      timestamp: 42,
      content: [{ type: 'text', text: '| Row |\n| --- |\n| 1 |' }]
    }
    const wrapper = mount(MessageHistory, {
      props: { items: [question], userName: 'Me', assistantName: 'Pi', liveMessage: reply },
      global: { ...global, stubs: { ...global.stubs, DeferredMarkdown: true } }
    })
    const markdown = wrapper.get('[data-minimap-id="live-message"] .markdown-content').element
    await wrapper.setProps({
      items: [question, { key: 'message-1', message: reply }],
      liveMessage: null
    })
    expect(wrapper.get('[data-minimap-id="message-1"] .markdown-content').element).toBe(markdown)
    await wrapper.setProps({
      items: [
        { ...question, key: 'question', entryId: 'question' },
        { key: 'answer', entryId: 'answer', message: { ...reply } }
      ]
    })
    expect(wrapper.get('[data-minimap-id="answer"] .markdown-content').element).toBe(markdown)
    wrapper.unmount()
  })

  it('reveals standalone thinking once and keeps it open when the reply finishes', async () => {
    const history: HistoryItem[] = [
      { key: 'user', message: { role: 'user', content: 'Explain the result' } }
    ]
    const thinking: AssistantMessage = {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [{ type: 'thinking', thinking: 'Checking the result' }]
    }
    const wrapper = mount(MessageHistory, {
      props: {
        items: history,
        userName: 'Me',
        assistantName: 'Pi',
        running: true,
        liveMessage: thinking
      },
      global
    })
    const group = wrapper.get('[data-testid="message-activity"]')
    expect(group.text()).not.toContain('Checking the result')
    await openDetails(group.element, true)
    expect(group.find('details').exists()).toBe(false)
    expect(group.text()).toContain('Checking the result')
    expect(group.get('summary').text()).toBe('Thinking')

    const reply: AssistantMessage = {
      ...thinking,
      content: [
        { type: 'thinking', thinking: 'Finished checking the result' },
        { type: 'thinking', thinking: '', deferred: true },
        { type: 'text', text: 'Here is the result.' }
      ]
    }
    await wrapper.setProps({ liveMessage: reply })
    expect(group.get('summary').text()).toBe('Thought')
    await wrapper.setProps({
      items: [...history, { key: 'reply', message: reply }],
      liveMessage: null,
      running: false,
      runs: [{ anchorEntryId: 'user', startedAt: 0, finishedAt: 3000 } as HarnessRun]
    })
    expect(wrapper.get('[data-testid="message-activity"]').element).toBe(group.element)
    expect(group.isVisible()).toBe(true)
    expect((group.element as HTMLDetailsElement).open).toBe(true)
    expect(group.text()).toContain('Finished checking the result')
    expect(group.text()).toContain('Thinking omitted from the initial payload')
    expect(wrapper.get('[data-testid="assistant-turn-duration"]').text()).toBe('Worked for 0:03')
    wrapper.unmount()
  })

  it('keeps one collapsed activity row from live thinking through successive command results', async () => {
    const wrapper = mount(MessageHistory, {
      props: { items: [], userName: 'Me', assistantName: 'Pi', running: true },
      global
    })
    const thinking = {
      role: 'assistant' as const,
      model: 'test',
      provider: 'test',
      content: [{ type: 'thinking' as const, thinking: 'Checking commands' }]
    }
    await wrapper.setProps({ liveMessage: thinking })
    const row = wrapper.get('[data-testid="message-activity"]').element
    const history: HistoryItem[] = []
    for (let index = 1; index <= 3; index += 1) {
      const message = {
        ...thinking,
        content: [
          {
            type: 'toolCall' as const,
            toolCallId: `command-${index}`,
            toolName: 'bash',
            input: { command: `echo ${index}` }
          }
        ]
      }
      await wrapper.setProps({ liveMessage: message })
      expect(wrapper.findAll('[data-testid="message-activity"]')).toHaveLength(1)
      expect(wrapper.get('[data-testid="message-activity"]').element).toBe(row)
      expect(wrapper.find('.tool-call-hud').exists()).toBe(false)
      expect(wrapper.find('[data-testid="thinking-details"]').exists()).toBe(false)
      history.push({ key: `saved-${index}`, message })
      await wrapper.setProps({ items: [...history], liveMessage: null })
      history.push({
        key: `result-${index}`,
        message: {
          role: 'toolResult',
          toolCallId: `command-${index}`,
          content: [{ type: 'text', text: 'done' }]
        }
      })
      await wrapper.setProps({ items: [...history] })
      expect(wrapper.get('[data-testid="message-activity"]').element).toBe(row)
      expect((row as HTMLDetailsElement).open).toBe(false)
    }
    expect(wrapper.get('summary').text()).toContain('Ran commands · 3')
    wrapper.unmount()
  })

  it('keeps thinking readable when a tool arrives and the elapsed time appears', async () => {
    const history: HistoryItem[] = [
      { key: 'user', message: { role: 'user', content: 'Check the result' } }
    ]
    const command = items()[0].message
    if (command.role !== 'assistant') throw new Error('Expected assistant fixture')
    const thinking: AssistantMessage = {
      ...command,
      content: [{ type: 'thinking', thinking: 'I will run the checks.' }]
    }
    const wrapper = mount(MessageHistory, {
      props: {
        items: history,
        userName: 'Me',
        assistantName: 'Pi',
        running: true,
        liveMessage: thinking
      },
      global
    })
    const group = wrapper.get('[data-testid="message-activity"]')
    await openDetails(group.element, true)
    const mixed = { ...command, content: [...thinking.content, ...command.content] }
    await wrapper.setProps({ liveMessage: mixed })
    expect(group.text()).toContain('I will run the checks.')
    expect(group.find('[data-testid="thinking-details"]').exists()).toBe(false)
    expect(group.get('.tool-call-hud').attributes('open')).toBeUndefined()

    await wrapper.setProps({
      items: [...history, { key: 'reply', message: mixed }],
      liveMessage: null,
      running: false,
      runs: [{ anchorEntryId: 'user', startedAt: 0, finishedAt: 3000 } as HarnessRun]
    })
    expect(group.isVisible()).toBe(true)
    expect((group.element as HTMLDetailsElement).open).toBe(true)
    expect(wrapper.get('[data-testid="assistant-turn-duration"]').attributes('aria-expanded')).toBe(
      'true'
    )
    wrapper.unmount()
  })

  it('preserves a live command disclosure when the command is persisted', async () => {
    const message = items()[0].message
    if (message.role !== 'assistant') throw new Error('Expected assistant fixture')
    const wrapper = mount(MessageHistory, {
      props: {
        items: [],
        userName: 'Me',
        assistantName: 'Pi',
        running: true,
        liveMessage: message
      },
      global
    })
    const group = wrapper.get('[data-testid="message-activity"]').element
    await openDetails(group, true)
    const tool = wrapper.get('.tool-call-hud').element
    await openDetails(tool, true)
    await wrapper.setProps({ items: items(), liveMessage: null })
    expect(wrapper.get('[data-testid="message-activity"]').element).toBe(group)
    expect(wrapper.get('.tool-call-hud').element).toBe(tool)
    expect((tool as HTMLDetailsElement).open).toBe(true)
    wrapper.unmount()
  })

  it('requires two levels of expansion and preserves each level as results arrive', async () => {
    const inputs = items()
    const wrapper = mount(MessageHistory, {
      props: { items: inputs, userName: 'Me', assistantName: 'Pi', running: true },
      global
    })
    const group = wrapper.get('[data-testid="message-activity"]')
    expect(wrapper.find('.tool-call-hud').exists()).toBe(false)
    expect(group.text()).toContain('Running')
    await openDetails(group.element, true)
    const tool = wrapper.get('.tool-call-hud')
    expect(tool.attributes('open')).toBeUndefined()
    expect(wrapper.find('pre').exists()).toBe(false)
    await openDetails(tool.element, true)
    expect(wrapper.get('pre').text()).toBe('$ pnpm typecheck')

    await wrapper.setProps({
      running: false,
      items: [
        ...inputs,
        {
          key: 'result',
          message: {
            role: 'toolResult',
            toolCallId: 'bash-1',
            content: [{ type: 'text', text: 'Checks passed' }]
          }
        }
      ]
    })
    expect((group.element as HTMLDetailsElement).open).toBe(true)
    expect((tool.element as HTMLDetailsElement).open).toBe(true)
    expect(wrapper.text()).toContain('Checks passed')
    expect(wrapper.findAll('.tool-call-hud')).toHaveLength(1)
    await openDetails(group.element, false)
    await openDetails(group.element, true)
    expect((tool.element as HTMLDetailsElement).open).toBe(true)
  })

  it('does not reveal output on settlement, and exposes failures in the closed summary', async () => {
    const inputs = items()
    const wrapper = mount(MessageHistory, {
      props: { items: inputs, userName: 'Me', assistantName: 'Pi', running: true },
      global
    })
    await wrapper.setProps({
      running: false,
      items: [
        ...inputs,
        {
          key: 'result',
          message: {
            role: 'toolResult',
            toolCallId: 'bash-1',
            isError: true,
            content: [{ type: 'text', text: 'Compile failed' }]
          }
        }
      ]
    })
    const group = wrapper.get('[data-testid="message-activity"]')
    expect(group.attributes('open')).toBeUndefined()
    expect(group.get('summary').text()).toContain('Failed steps: 1')
    expect(wrapper.find('pre').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Compile failed')
  })

  it.each(['stop', 'error', 'aborted', 'length'])(
    'separates failed steps from a later %s reply',
    async (stopReason) => {
      const inputs = items()
      const wrapper = mount(MessageHistory, {
        props: {
          items: [
            ...inputs,
            {
              key: 'result',
              message: {
                role: 'toolResult',
                toolCallId: 'bash-1',
                isError: true,
                content: [{ type: 'text', text: 'Command exited with code 1' }]
              }
            },
            {
              key: 'final',
              message: {
                role: 'assistant',
                provider: 'test',
                model: 'test',
                stopReason,
                content: [{ type: 'text', text: 'Finished examining the project.' }]
              }
            }
          ],
          userName: 'Me',
          assistantName: 'Pi'
        },
        global
      })
      const group = wrapper.get('[data-testid="message-activity"]')
      expect(group.attributes('data-outcome')).toBe(
        stopReason === 'stop' ? 'completed-with-errors' : 'error'
      )
      await openDetails(group.element, true)
      expect(wrapper.get('.tool-call-hud').attributes('data-outcome')).toBe('error')
    }
  )
})

it('uses one role label and one copy action for the whole assistant turn, including the live continuation', async () => {
  const inputs: HistoryItem[] = [
    { key: 'user', message: { role: 'user', content: 'Inspect' } },
    {
      key: 'intro',
      message: {
        role: 'assistant',
        model: 'test',
        provider: 'test',
        content: [{ type: 'text', text: 'Checking.' }]
      }
    },
    ...items(),
    {
      key: 'done',
      message: {
        role: 'assistant',
        model: 'test',
        provider: 'test',
        content: [{ type: 'text', text: 'Done.' }]
      }
    }
  ]
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  const wrapper = mount(MessageHistory, {
    props: { items: inputs, userName: 'Me', assistantName: 'Pi' },
    global
  })
  await flushPromises()
  expect(wrapper.findAll('[data-testid="assistant-turn"]')).toHaveLength(1)
  expect(wrapper.findAll('[data-message-role="assistant"] .message-role-badge')).toHaveLength(1)
  expect(wrapper.findAll('[data-testid="copy-assistant-message"]')).toHaveLength(1)
  await wrapper.get('[data-testid="copy-assistant-message"]').trigger('click')
  expect(writeText).toHaveBeenCalledWith('Checking.\n\nDone.')
  await wrapper.setProps({
    running: true,
    liveMessage: {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [{ type: 'text', text: 'More details' }]
    }
  })
  expect(wrapper.findAll('[data-message-role="assistant"] .message-role-badge')).toHaveLength(1)
  expect(wrapper.get('[data-testid="assistant-turn"]').text()).toContain('More details')
  expect(wrapper.findAll('[data-testid="assistant-loading"]')).toHaveLength(1)
  await wrapper.setProps({ running: false, liveMessage: null })
  expect(wrapper.find('[data-testid="assistant-loading"]').exists()).toBe(false)
})

it('shows loading before the first token without adding a duplicate assistant turn', async () => {
  const inputs: HistoryItem[] = [
    { key: 'old-user', message: { role: 'user', content: 'Previous question' } },
    {
      key: 'old-reply',
      message: {
        role: 'assistant',
        model: 'test',
        provider: 'test',
        content: [{ type: 'text', text: 'Previous reply' }]
      }
    },
    { key: 'user', message: { role: 'user', content: 'Next question' } }
  ]
  const wrapper = mount(MessageHistory, {
    props: { items: inputs, userName: 'Me', assistantName: 'Pi' },
    global
  })
  expect(wrapper.find('[data-testid="assistant-loading"]').exists()).toBe(false)
  await wrapper.setProps({ running: true })
  expect(wrapper.findAll('[data-testid="assistant-turn"]')).toHaveLength(2)
  expect(wrapper.findAll('[data-testid="assistant-loading"]')).toHaveLength(1)
  expect(wrapper.get('[role="status"]').text()).toContain('Pi')
  const reply = {
    role: 'assistant' as const,
    model: 'test',
    provider: 'test',
    content: [{ type: 'text' as const, text: 'First token' }]
  }
  await wrapper.setProps({ liveMessage: reply })
  expect(wrapper.findAll('[data-testid="assistant-turn"]')).toHaveLength(2)
  expect(wrapper.text()).toContain('First token')
  await wrapper.setProps({
    items: [...inputs, { key: 'reply', message: reply }],
    running: false,
    liveMessage: null
  })
  expect(wrapper.find('[data-testid="assistant-loading"]').exists()).toBe(false)
  expect(wrapper.findAll('[data-testid="assistant-turn"]')).toHaveLength(2)
  wrapper.unmount()
})

it('clears an empty waiting turn when submission is cancelled or fails', async () => {
  const wrapper = mount(MessageHistory, {
    props: { items: [], userName: 'Me', assistantName: 'Pi', running: true },
    global
  })
  expect(wrapper.find('[data-testid="assistant-loading"]').exists()).toBe(true)
  await wrapper.setProps({ running: false })
  expect(wrapper.find('[data-testid="assistant-turn"]').exists()).toBe(false)
  wrapper.unmount()
})

it('isolates completed turns from token updates while updating participant names', async () => {
  const updates = new Map<string, number>()
  const history: HistoryItem[] = [
    { key: 'user-1', message: { role: 'user', content: 'First question' } },
    {
      key: 'answer-1',
      message: {
        role: 'assistant',
        model: 'fixture',
        provider: 'fixture',
        content: [{ type: 'text', text: 'First reply' }]
      }
    },
    { key: 'user-2', message: { role: 'user', content: 'Continue' } }
  ]
  const wrapper = mount(MessageHistory, {
    props: { items: history, userName: 'Me', assistantName: 'Pi', running: true },
    global: {
      plugins: [i18n],
      stubs: {
        HistoryTurn: defineComponent({
          inheritAttrs: false,
          props: {
            turn: { type: Object as PropType<ConversationItem>, required: true },
            assistantName: { type: String, required: true }
          },
          setup(props) {
            onUpdated(() => updates.set(props.turn.key, (updates.get(props.turn.key) ?? 0) + 1))
            return () => h('p', props.turn.key + props.assistantName)
          }
        })
      }
    }
  })
  for (const text of ['a', 'ab', 'abc']) {
    await wrapper.setProps({
      liveMessage: {
        role: 'assistant',
        model: 'fixture',
        provider: 'fixture',
        content: [{ type: 'text', text }]
      }
    })
  }
  expect(updates.get('turn:user-1') ?? 0).toBe(0)
  expect(updates.get('turn:user-2')).toBeGreaterThan(0)
  await wrapper.setProps({ assistantName: 'Other' })
  expect(updates.get('turn:user-1')).toBe(1)
  wrapper.unmount()
})
