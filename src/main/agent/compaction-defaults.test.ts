import { describe, expect, it } from 'vitest'
import { compactionDefaults } from './compaction-defaults'

describe('compaction channel limits', () => {
  it('resolves the Coding Plan limits without changing the supplied chat model', () => {
    const model = { provider: 'ark-code', id: 'kimi-k3.1-pro', maxTokens: 4096 }
    expect(compactionDefaults(model)).toMatchObject({
      maxOutputTokens: 1048576,
      reasoning: true,
      thinkingLevels: { off: null, low: 'low' },
      forceEffort: true
    })
    expect(model.maxTokens).toBe(4096)
  })
  it('uses the limits of the MiniMax M4 channel selected by the configured base URL', () => {
    const model = { provider: 'doubao', id: 'minimax-m4', maxTokens: 4096 }
    expect(compactionDefaults(model)).toBeUndefined()
    expect(
      compactionDefaults({ ...model, baseUrl: 'https://ark.cn-beijing.volces.com/api/plan' })
    ).toMatchObject({ contextWindow: 1049000, maxOutputTokens: 256000, forceEffort: false })
    expect(compactionDefaults({ ...model, provider: 'tencent-tokenhub' })).toMatchObject({
      contextWindow: 1000000,
      maxOutputTokens: 262144
    })
  })
  it.each([
    ['openai', 'gpt-6.3-astra', 128000],
    ['openrouter', 'minimax/minimax-m4', 524288],
    ['vercel-ai-gateway', 'minimax/minimax-m4', 262144],
    ['minimax-cn', 'MiniMax-M4', 262144],
    ['moonshot', 'kimi-k3.1-pro', 1048576],
    ['groq', 'qwen/qwen3.8-27b', 16384]
  ] as const)('resolves the output allowance for %s/%s', (provider, id, expected) => {
    expect(compactionDefaults({ provider, id })?.maxOutputTokens).toBe(expected)
  })
  it.each([
    null,
    { provider: 'ark-code', id: 'unknown-model' },
    { provider: 'moonshot', id: 'k3.1-pro' },
    { provider: 'openai-compatible', id: 'gpt-6-astra' },
    { provider: 'private-relay', id: 'gpt-6-astra' }
  ])('does not invent an output allowance for %j', (model) => {
    expect(compactionDefaults(model)).toBeUndefined()
  })
})
