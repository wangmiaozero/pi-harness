import { describe, expect, it, vi } from 'vitest'
import {
  PromptStudioService,
  assertImageInput,
  buildAdjustUser,
  buildPromptSystem,
  createModelCompleter,
  parsePromptOutput,
  type PromptCompleter,
  type PromptCompletionRequest
} from './prompt-studio-service'
import { PROMPT_STUDIO_SPECS, findPromptSpec, resolvePromptSpec } from '@shared/prompt-studio/specs'
import type { PromptStudioDraft } from '@shared/prompt-studio/types'

const sdk = vi.hoisted(() => ({ load: vi.fn(), completeSimple: vi.fn() }))
vi.mock('../../agent/pi-sdk', () => ({ loadPiCodingAgent: sdk.load }))
vi.mock('../../pi/managed-provider-keys', () => ({
  loadManagedProviderKeys: vi.fn(async () => new Set<string>())
}))

const draft: PromptStudioDraft = {
  prompt: 'a lone cyclist on a wet street',
  translation: '雨湿街道上的独行骑手',
  negative: 'blurry',
  params: '--ar 16:9',
  note: '补充了雨天光线',
  reply: ''
}

function completerOf(answers: string[]) {
  const calls: PromptCompletionRequest[] = []
  const fn = vi.fn<PromptCompleter>(async (request) => {
    calls.push(request)
    return {
      text: answers[calls.length - 1] ?? answers[answers.length - 1] ?? '',
      providerKey: 'openai',
      modelId: 'gpt-5'
    }
  })
  return { fn, calls }
}

const config = { getActiveModel: async () => ({ providerKey: 'openai', modelId: 'gpt-5' }) }

describe('PromptStudioService', () => {
  it('writes the selected model spec into the system prompt and returns the parsed result', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)

    const result = await service.generate({
      modelSlug: 'mj',
      description: '雨夜街道上骑车的独行者',
      targetLanguage: 'zh-CN'
    })

    expect(fn).toHaveBeenCalledTimes(1)
    expect(calls[0]!.system).toContain('Midjourney')
    expect(calls[0]!.system).toContain('--ar W:H')
    expect(calls[0]!.user).toContain('雨夜街道上骑车的独行者')
    expect(result).toMatchObject({
      prompt: draft.prompt,
      translation: draft.translation,
      negative: draft.negative,
      spec: { slug: 'midjourney', name: 'Midjourney', kind: 'image' },
      model: { providerKey: 'openai', modelId: 'gpt-5' }
    })
  })

  it('falls back to the generic rules for an unknown model', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)

    const result = await service.generate({
      modelSlug: 'no-such-model',
      description: 'a cat',
      targetLanguage: 'en-US'
    })

    expect(calls[0]!.system).toContain('Generic')
    expect(result.spec.slug).toBe('generic')
  })

  it('keeps the current result and history in an adjustment request', async () => {
    const { fn, calls } = completerOf([
      JSON.stringify({ ...draft, prompt: 'a lone cyclist at night', reply: '把光线改成夜景' })
    ])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)

    const result = await service.adjust({
      modelSlug: 'midjourney',
      description: '雨夜街道上骑车的独行者',
      targetLanguage: 'zh-CN',
      result: draft,
      instruction: '背景换成夜晚',
      history: [
        { role: 'user', text: '第一版' },
        { role: 'assistant', text: '已生成' }
      ]
    })

    expect(calls[0]!.system).toContain('本轮是修改')
    expect(calls[0]!.user).toContain(draft.prompt)
    expect(calls[0]!.user).toContain('背景换成夜晚')
    expect(calls[0]!.user).toContain('用户：第一版')
    expect(result.prompt).toBe('a lone cyclist at night')
    expect(result.reply).toBe('把光线改成夜景')
  })

  it('passes reference images to the writer model with the reference rules', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)
    const images = [{ data: 'iVBORw0KGgo=', mimeType: 'image/png' as const }]

    await service.generate({
      modelSlug: 'flux',
      description: '按这张参考图的风格写',
      targetLanguage: 'zh-CN',
      images
    })

    expect(calls[0]!.images).toEqual(images)
    expect(calls[0]!.system).toContain('参考图')
    expect(buildPromptSystem(resolvePromptSpec('flux'), '简体中文')).not.toContain('### 参考图')
  })

  it('reports an empty answer instead of returning a blank prompt', async () => {
    const service = new PromptStudioService(
      { ...config, modelsPath: () => '' } as never,
      async () => ({ text: 'not json at all', providerKey: 'openai', modelId: 'gpt-5' })
    )
    await expect(
      service.generate({ modelSlug: 'flux', description: 'x', targetLanguage: 'zh-CN' })
    ).rejects.toThrow('did not return a usable prompt')
  })

  it('forwards the selected writer model to the completion request', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)
    const writer = { providerKey: 'anthropic', modelId: 'claude-sonnet-4' }

    await service.generate({
      modelSlug: 'flux',
      description: 'a cat',
      targetLanguage: 'zh-CN',
      writer
    })
    await service.adjust({
      modelSlug: 'flux',
      description: 'a cat',
      targetLanguage: 'zh-CN',
      result: draft,
      instruction: 'shorter',
      writer
    })

    expect(calls[0]!.model).toEqual(writer)
    expect(calls[1]!.model).toEqual(writer)
  })

  it('leaves the writer unset so main uses the active chat model', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)

    await service.generate({ modelSlug: 'flux', description: 'a cat', targetLanguage: 'zh-CN' })

    expect(calls[0]!.model).toBeUndefined()
  })
})

describe('createModelCompleter', () => {
  function stubRuntime(getModel: (providerKey: string, modelId: string) => unknown) {
    sdk.load.mockResolvedValue({
      createAgentSessionServices: async () => ({
        modelRuntime: {
          getModel,
          refresh: vi.fn(async () => undefined),
          completeSimple: sdk.completeSimple
        }
      })
    })
  }

  it('calls the writer model from the request instead of the active one', async () => {
    const getModel = vi.fn((providerKey: string) =>
      providerKey === 'anthropic' ? { input: ['text'], reasoning: false } : null
    )
    stubRuntime(getModel)
    sdk.completeSimple.mockResolvedValue({ content: [{ type: 'text', text: '{"prompt":"a cat"}' }] })
    const complete = createModelCompleter({
      getActiveModel: async () => ({ providerKey: 'openai', modelId: 'gpt-5' }),
      modelsPath: () => ''
    })

    const result = await complete({
      system: 's',
      user: 'u',
      images: [],
      model: { providerKey: 'anthropic', modelId: 'claude-sonnet-4' }
    })

    expect(getModel).toHaveBeenCalledWith('anthropic', 'claude-sonnet-4')
    expect(result).toEqual({
      text: '{"prompt":"a cat"}',
      providerKey: 'anthropic',
      modelId: 'claude-sonnet-4'
    })
  })

  it('falls back to the active chat model when no writer is selected', async () => {
    const getModel = vi.fn(() => ({ input: ['text'], reasoning: false }))
    stubRuntime(getModel)
    sdk.completeSimple.mockResolvedValue({ content: [{ type: 'text', text: '{"prompt":"a cat"}' }] })
    const complete = createModelCompleter({
      getActiveModel: async () => ({ providerKey: 'openai', modelId: 'gpt-5' }),
      modelsPath: () => ''
    })

    const result = await complete({ system: 's', user: 'u', images: [] })

    expect(getModel).toHaveBeenCalledWith('openai', 'gpt-5')
    expect(result.providerKey).toBe('openai')
    expect(result.modelId).toBe('gpt-5')
  })
})

describe('parsePromptOutput', () => {
  it('reads fenced JSON and padded prose', () => {
    expect(parsePromptOutput('```json\n{"prompt":"a cat"}\n```')).toMatchObject({ prompt: 'a cat' })
    expect(parsePromptOutput('Sure:\n{"prompt":"a cat"}')).toMatchObject({ prompt: 'a cat' })
  })

  it('tolerates trailing commas and drops unknown fields', () => {
    const parsed = parsePromptOutput('{"prompt":"a cat","negative":"blurry",}')
    expect(parsed).toEqual({
      prompt: 'a cat',
      translation: '',
      negative: 'blurry',
      params: '',
      note: '',
      reply: ''
    })
  })

  it('rejects values that carry no prompt', () => {
    expect(() => parsePromptOutput('no braces here')).toThrow()
    expect(() => parsePromptOutput('{"translation":"只有译文"}')).toThrow()
    expect(() => parsePromptOutput('[1,2,3]')).toThrow()
  })
})

describe('prompt spec library', () => {
  it('keeps slugs and aliases unambiguous', () => {
    const seen = new Map<string, string>()
    for (const spec of PROMPT_STUDIO_SPECS) {
      for (const key of [spec.slug, ...spec.aliases]) {
        const normalized = key.toLowerCase()
        expect(seen.get(normalized), `${key} is claimed twice`).toBeUndefined()
        seen.set(normalized, spec.slug)
      }
    }
  })

  it('resolves aliases case-insensitively and falls back to generic', () => {
    expect(findPromptSpec('MJ')?.slug).toBe('midjourney')
    expect(findPromptSpec('  doubao  ')?.slug).toBe('seedream')
    expect(findPromptSpec('wan-2-2')?.slug).toBe('wan')
    expect(resolvePromptSpec('unknown-model').slug).toBe('generic')
  })

  it('documents every model with a style line and rules', () => {
    for (const spec of PROMPT_STUDIO_SPECS) {
      expect(spec.style.length).toBeGreaterThan(10)
      expect(spec.guidance).toContain('Structure')
    }
  })
})

describe('buildPromptSystem', () => {
  it('asks for one JSON object and forbids unsupported fields', () => {
    const system = buildPromptSystem(resolvePromptSpec('flux'), '简体中文')
    expect(system).toContain('"prompt"')
    expect(system).toContain('简体中文')
    expect(system).toContain('负')
  })
})

describe('assertImageInput', () => {
  const textOnly = { providerKey: 'openai', modelId: 'custom-text-model', configuredInput: ['text'] as const }
  const vision = { providerKey: 'openai', modelId: 'custom-vision-model', configuredInput: ['text', 'image'] as const }

  it('ignores requests without images', () => {
    expect(() => assertImageInput(textOnly, 0)).not.toThrow()
  })

  it('accepts a vision model and refuses a text-only one with the model name', () => {
    expect(() => assertImageInput(vision, 2)).not.toThrow()
    expect(() => assertImageInput(textOnly, 1)).toThrow(
      'openai/custom-text-model) cannot read images'
    )
  })
})

describe('buildAdjustUser', () => {
  it('clips long history turns', () => {
    const user = buildAdjustUser({
      modelSlug: 'flux',
      description: 'x',
      targetLanguage: 'zh-CN',
      result: draft,
      instruction: 'shorter',
      history: [{ role: 'user', text: 'y'.repeat(5_000) }]
    })
    expect(user).not.toContain('y'.repeat(2_001))
  })
})
