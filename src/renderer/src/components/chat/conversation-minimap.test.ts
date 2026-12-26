// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentMessage } from '@shared/types/workspace'
import { i18n } from '@renderer/i18n'
import {
  CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS,
  buildConversationMinimapTurns,
  messageTextContent,
  shouldRenderConversationMinimap,
  type MinimapMessage
} from './conversation-minimap'
import ConversationMinimap from './ConversationMinimap.vue'

it('removes delivery markers from navigation text', () => {
  const text = 'hello\n<!--pi-delivery:12345678-1234-1234-1234-123456789abc-->'
  for (const content of [text, [{ type: 'text' as const, text }]])
    expect(messageTextContent({ role: 'user', content, timestamp: 1 })).toBe('hello')
})

enableAutoUnmount(afterEach)

function entry(key: string, message: AgentMessage): MinimapMessage {
  return { key, message }
}

function user(key: string, content: unknown): MinimapMessage {
  return entry(key, { role: 'user', content } as AgentMessage)
}

function assistant(key: string, text: string): MinimapMessage {
  return entry(key, {
    role: 'assistant',
    content: text ? [{ type: 'text', text }] : [],
    model: 'model',
    provider: 'provider'
  } as AgentMessage)
}

function toolResult(key: string): MinimapMessage {
  return entry(key, {
    role: 'toolResult',
    content: [{ type: 'text', text: 'tool output' }],
    toolCallId: 'call-1',
    toolName: 'read'
  } as AgentMessage)
}

describe('conversation minimap turns', () => {
  it('requires overflow and at least two navigation destinations', () => {
    const turns = buildConversationMinimapTurns([user('u1', 'question'), assistant('a1', 'answer')])
    const promptOnly = buildConversationMinimapTurns([user('u1', 'question')])
    expect(shouldRenderConversationMinimap({ turns: promptOnly, overflows: true })).toBe(false)
    expect(shouldRenderConversationMinimap({ turns, overflows: false })).toBe(false)
    expect(shouldRenderConversationMinimap({ turns, overflows: true })).toBe(true)
  })

  it('extracts plain text from strings and text blocks only', () => {
    expect(
      messageTextContent({
        role: 'user',
        content: [
          { type: 'image', data: 'img', mimeType: 'image/png' },
          { type: 'text', text: ' look at this ' }
        ]
      } as AgentMessage)
    ).toBe('look at this')
    expect(
      messageTextContent({
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'hidden reasoning' },
          { type: 'text', text: 'answer' },
          { type: 'toolCall', toolCallId: 'c', toolName: 'read', input: {} }
        ]
      } as AgentMessage)
    ).toBe('answer')
    expect(messageTextContent({ role: 'user', content: '  hi  ' } as AgentMessage)).toBe('hi')
    expect(messageTextContent({ role: 'user', content: [] } as AgentMessage)).toBe('')
  })

  it('pairs a prompt with its public reply and keeps both jump targets', () => {
    const turns = buildConversationMinimapTurns([
      user('u1', 'first question'),
      toolResult('t1'),
      assistant('a1', 'first answer'),
      assistant('a2', ' continued'),
      user('u2', 'second question'),
      assistant('a3', 'second answer')
    ])

    expect(turns.map((turn) => turn.id)).toEqual(['u1', 'u2'])
    expect(turns[0].entries).toEqual([
      { id: 'u1', role: 'user', preview: 'first question' },
      { id: 'a1', role: 'assistant', preview: 'first answer\n\ncontinued' }
    ])
    expect(turns[1].entries.map(({ id }) => id)).toEqual(['u2', 'a3'])
  })

  it('skips assistant turns without text and caps previews', () => {
    const long = 'x'.repeat(CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS + 40)
    const [turn] = buildConversationMinimapTurns([
      user('u1', 'question'),
      assistant('t1', ''),
      assistant('a1', long),
      assistant('a2', ' never appended')
    ])

    expect(turn.entries.map(({ id }) => id)).toEqual(['u1', 'a1'])
    expect(turn.entries[1].preview).toHaveLength(CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS)
  })

  it('returns empty markers for tool-only transcripts', () => {
    expect(buildConversationMinimapTurns([toolResult('t1'), toolResult('t2')])).toEqual([])
  })

  it('keeps standalone replies and unanswered prompts navigable', () => {
    const turns = buildConversationMinimapTurns([assistant('a1', 'welcome'), user('u1', [])])
    expect(turns.map(({ entries }) => entries)).toEqual([
      [{ id: 'a1', role: 'assistant', preview: 'welcome' }],
      [{ id: 'u1', role: 'user', preview: '' }]
    ])
  })
})

describe('ConversationMinimap component', () => {
  function stubScroller(): HTMLElement {
    const el = document.createElement('div')
    const content = document.createElement('div')
    for (const [index, id] of ['u1', 'a1'].entries()) {
      const row = document.createElement('article')
      row.dataset.minimapId = id
      row.getBoundingClientRect = () => new DOMRect(0, index * 200 - el.scrollTop, 300, 50)
      content.appendChild(row)
    }
    el.appendChild(content)
    Object.defineProperty(el, 'scrollHeight', { value: 800, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: 300, configurable: true })
    return el
  }

  function mountMinimap(
    target: HTMLElement,
    messages = [user('u1', 'hello there'), assistant('a1', 'hi, ready to help')]
  ) {
    return mount(ConversationMinimap, {
      props: { target, messages },
      attachTo: document.body,
      global: { plugins: [i18n] }
    })
  }

  it('renders one marker per exchange and previews both parts on hover', async () => {
    const wrapper = mountMinimap(stubScroller())
    await new Promise(requestAnimationFrame)
    const rail = wrapper.get('[data-testid="minimap-rail"]')
    expect(rail.findAll('[data-minimap-target]')).toHaveLength(1)
    await rail.get('[data-minimap-target="u1"]').trigger('pointerenter')
    const card = wrapper.get('[data-testid="minimap-preview"]')
    expect(card.get('[data-minimap-role="user"]').text()).toContain('hello there')
    expect(card.get('[data-minimap-role="assistant"]').text()).toContain('hi, ready to help')

    await rail.trigger('pointerleave')
    expect(wrapper.find('[data-testid="minimap-preview"]').exists()).toBe(false)
  })

  it('jumps to a turn and asks the transcript to release follow mode', async () => {
    const target = stubScroller()
    target.scrollTop = 100
    const wrapper = mountMinimap(target)
    await new Promise(requestAnimationFrame)

    const marker = wrapper.get('[data-minimap-target="u1"]')
    await marker.trigger('click')
    expect(wrapper.emitted('releaseFollow')).toHaveLength(1)
    expect(target.scrollTop).toBe(0)

    await marker.trigger('pointerenter')
    await wrapper.get('[data-minimap-role="assistant"]').trigger('click')
    expect(wrapper.emitted('releaseFollow')).toHaveLength(2)
    expect(target.scrollTop).toBe(200)
    expect(marker.attributes('aria-current')).toBe('location')
  })

  it('uses one tab stop for markers and supports keyboard preview navigation', async () => {
    const wrapper = mountMinimap(stubScroller(), [
      user('u1', 'hello there'),
      assistant('a1', 'hi, ready to help'),
      user('u2', 'next question')
    ])
    await new Promise(requestAnimationFrame)
    const first = wrapper.get<HTMLButtonElement>('[data-minimap-target="u1"]')
    const last = wrapper.get<HTMLButtonElement>('[data-minimap-target="u2"]')
    expect(first.attributes('tabindex')).toBe('0')
    expect(last.attributes('tabindex')).toBe('-1')
    first.element.focus()
    await first.trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(last.element)
    await last.trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(first.element)
    await first.trigger('keydown', { key: 'ArrowRight' })
    const prompt = wrapper.get('[data-minimap-role="user"]')
    expect(document.activeElement).toBe(prompt.element)
    await prompt.trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(first.element)
    expect(wrapper.find('[data-testid="minimap-preview"]').exists()).toBe(false)
  })

  it('stays hidden when the transcript does not overflow', async () => {
    const target = stubScroller()
    Object.defineProperty(target, 'scrollHeight', { value: 300, configurable: true })
    Object.defineProperty(target, 'clientHeight', { value: 800, configurable: true })
    const wrapper = mountMinimap(target)
    expect(wrapper.find('[data-testid="minimap-rail"]').exists()).toBe(false)
  })

  it('retains dash elements while detached and resumes without duplicating them', async () => {
    const target = stubScroller()
    const wrapper = mountMinimap(target)
    await new Promise(requestAnimationFrame)
    await wrapper.vm.$nextTick()
    const marker = wrapper.get('[data-minimap-target="u1"]').element
    const rail = wrapper.get<HTMLElement>('[data-testid="minimap-rail"]').element
    await wrapper.setProps({ target: null })
    expect(rail.style.display).toBe('none')
    await wrapper.setProps({ target })
    await new Promise(requestAnimationFrame)
    expect(rail.style.display).not.toBe('none')
    expect(wrapper.get('[data-minimap-target="u1"]').element).toBe(marker)
    expect(wrapper.findAll('[data-minimap-target]')).toHaveLength(1)
  })
})
