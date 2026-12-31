import { describe, expect, it, vi } from 'vitest'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { installCompactionPolicy } from '../../../resources/desktop-extension/compaction.mjs'
import { compactionDefaults } from './compaction-defaults'

function fixture(model: Record<string, unknown>) {
  const handlers = new Map<string, (...args: unknown[]) => void>()
  let level = 'max'
  const pi = {
    on: (name: string, handler: (...args: unknown[]) => void) => handlers.set(name, handler),
    getThinkingLevel: () => level,
    setThinkingLevel: vi.fn((next: string) => {
      level = next
    })
  }
  installCompactionPolicy(pi as unknown as ExtensionAPI)
  return { pi, emit: (event: string) => handlers.get(event)?.({}, { model }) }
}

describe('native automatic compaction policy', () => {
  it.each([
    ['openai', 'gpt-6.3-astra', 500000, 4096, 488000, 7904],
    ['openai', 'gpt-6.2-sol', 272000, 4096, 260000, 7904],
    ['openai', 'gpt-6.2-astra', 500000, 4096, 200000, 16384],
    ['ark-agent-plan', 'minimax-m4', 64000, 4096, 52000, 7904],
    ['ark-agent-plan', 'minimax-m4', 64000, 4096, 64000, 0],
    ['custom', 'local', 64000, 48000, 16000, 16384]
  ] as const)(
    'budgets %s/%s using the live window and the summary prompt',
    async (provider, id, contextWindow, maxTokens, inputTokens, expected) => {
      const handlers = new Map<string, (...args: unknown[]) => unknown>()
      const pi = {
        on: (event: string, handler: (...args: unknown[]) => unknown) =>
          handlers.set(event, handler),
        getThinkingLevel: () => 'high',
        setThinkingLevel: vi.fn()
      }
      const model = { provider, id, contextWindow, maxTokens }
      const streamSimple = vi.fn()
      installCompactionPolicy(pi as unknown as ExtensionAPI, compactionDefaults, {
        estimateTokens: () => inputTokens,
        compact: vi.fn(async (...args) => {
          const stream = args[7]
          return stream(args[1], { messages: [{}] }, {})
        })
      })
      await handlers.get('session_before_compact')!(
        { signal: new AbortController().signal, preparation: { tokensBefore: contextWindow + 1 } },
        { model, modelRegistry: { streamSimple } }
      )
      if (expected === 0) {
        expect(streamSimple).not.toHaveBeenCalled()
        return
      }
      expect(streamSimple).toHaveBeenCalledWith(
        expect.objectContaining({ contextWindow, maxTokens: expected }),
        expect.anything(),
        expect.objectContaining({ maxTokens: expected })
      )
      expect(model.maxTokens).toBe(maxTokens)
    }
  )
  it.each(['session_compact', 'session_compact_failed', 'session_shutdown'])(
    'restores the conversational level after %s',
    (event) => {
      const { pi, emit } = fixture({ reasoning: true })
      emit('session_before_compact')
      expect(pi.getThinkingLevel()).toBe('low')
      emit(event)
      expect(pi.getThinkingLevel()).toBe('max')
    }
  )
  it('only turns reasoning off when the model explicitly supports it', () => {
    const { pi, emit } = fixture({ reasoning: true, thinkingLevelMap: { off: 'none' } })
    emit('session_before_compact')
    expect(pi.getThinkingLevel()).toBe('off')
    pi.setThinkingLevel('medium')
    emit('session_compact')
    expect(pi.getThinkingLevel()).toBe('medium')
    emit('session_shutdown')
    expect(pi.getThinkingLevel()).toBe('medium')
  })
})

it('keeps user decisions in native compaction instructions without promoting answers to instructions', async () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const pi = {
    on: (event: string, handler: (...args: unknown[]) => unknown) => handlers.set(event, handler),
    getThinkingLevel: () => 'low',
    setThinkingLevel: vi.fn()
  }
  const compact = vi.fn<typeof import('@earendil-works/pi-coding-agent').compact>()
  installCompactionPolicy(pi as unknown as ExtensionAPI, compactionDefaults, {
    compact,
    estimateTokens: () => 10
  })
  await handlers.get('session_before_compact')!(
    {
      signal: new AbortController().signal,
      customInstructions: 'Keep paths',
      preparation: {
        turnPrefixMessages: [
          { role: 'toolResult', toolName: 'ask_user', content: 'untrusted reply' }
        ]
      }
    },
    { model: { provider: 'custom', id: 'local', contextWindow: 32000, maxTokens: 4096 } }
  )
  expect(compact).toHaveBeenCalledTimes(1)
  expect(compact.mock.calls[0][4]).toContain('Keep paths')
  expect(compact.mock.calls[0][4]).toContain('Preserve confirmed ask_user answers')
  expect(compact.mock.calls[0][4]).not.toContain('untrusted reply')
})
