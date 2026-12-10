import { describe, expect, it, vi } from 'vitest'
import {
  PromptStudioService,
  PROMPT_MAX_TOKENS,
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

  it('passes the per-model prompt ceiling into the system prompt', async () => {
    const { fn, calls } = completerOf([JSON.stringify(draft)])
    const service = new PromptStudioService({ ...config, modelsPath: () => '' } as never, fn)

    await service.generate({
      modelSlug: 'flux',
      description: '一只猫',
      targetLanguage: 'zh-CN',
      maxPromptLength: 1600
    })
    expect(calls[0]!.system).toContain('提示词正文硬上限：1600 个字符')
    expect(calls[0]!.user).toContain('prompt 不能超过 1600 个字符')

    await service.adjust({
      modelSlug: 'flux',
      description: '一只猫',
      targetLanguage: 'zh-CN',
      result: draft,
      instruction: '再短一点',
      maxPromptLength: 900
    })
    expect(calls[1]!.system).toContain('提示词正文硬上限：900 个字符')
    expect(calls[1]!.user).toContain('prompt 不能超过 900 个字符')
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

  it('refuses an answer that the output limit cut in half', async () => {
    stubRuntime(vi.fn(() => ({ input: ['text'], reasoning: false })))
    sdk.completeSimple.mockResolvedValue({
      content: [{ type: 'text', text: '{"prompt":"a cat on the' }],
      stopReason: 'length'
    })
    const complete = createModelCompleter({
      getActiveModel: async () => ({ providerKey: 'openai', modelId: 'gpt-5' }),
      modelsPath: () => ''
    })

    await expect(complete({ system: 's', user: 'u', images: [] })).rejects.toThrow(
      'ran out of output tokens'
    )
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

  it('keeps the request parameters whether they arrive as an object or a line', () => {
    const nested = parsePromptOutput(
      '{"prompt":"a cat","params":{"aspect_ratio":"16:9","duration":5},"negative":["blurry"," watermark "]}'
    )
    expect(JSON.parse(nested.params)).toEqual({ aspect_ratio: '16:9', duration: 5 })
    expect(nested.negative).toBe('blurry, watermark')

    const line = parsePromptOutput('{"prompt":"a cat","params":"--ar 16:9 --raw"}')
    expect(line.params).toBe('--ar 16:9 --raw')
  })

  it('recovers a parameter object wrapped in a string without escaping', () => {
    // A real reply to a video target: the writer inlined the params object
    // inside the string and left its quotes unescaped.
    const parsed = parsePromptOutput(
      '{"prompt":"a cat","translation":"一只猫","negative":"","params":"{"aspect_ratio":"16:9","duration":10,"seed":12345}","note":"补全了场景"}'
    )
    expect(parsed.prompt).toBe('a cat')
    expect(parsed.translation).toBe('一只猫')
    expect(parsed.note).toBe('补全了场景')
    expect(JSON.parse(parsed.params)).toEqual({ aspect_ratio: '16:9', duration: 10, seed: 12345 })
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
      expect(spec.style.length).toBeGreaterThan(3)
      expect(spec.guidance).toContain('Structure')
    }
  })

  it('covers every model the source library routes', () => {
    const slugs = [
      'generic',
      'moss',
      'anima',
      'anima-38b',
      'kolors',
      'hunyuan-image',
      'flux',
      'qwen-image',
      'z-image',
      'hidream-i1',
      'sd3-5',
      'sdxl',
      'seedream',
      'nano-banana',
      'imagen',
      'midjourney',
      'recraft',
      'ideogram',
      'gpt-image',
      'seedance',
      'kling',
      'wan',
      'veo',
      'hailuo',
      'runway'
    ]
    for (const slug of slugs) {
      expect(findPromptSpec(slug)?.slug, slug).toBe(slug)
    }
  })

  it('resolves the aliases the source routing table lists', () => {
    const cases: Array<[string, string]> = [
      ['openmoss', 'moss'],
      ['circlestone-anima', 'anima'],
      ['anima-pro52', 'anima-38b'],
      ['可图', 'kolors'],
      ['混元', 'hunyuan-image'],
      ['flux1', 'flux'],
      ['z-image-turbo', 'z-image'],
      ['hidream-ai', 'hidream-i1'],
      ['sd3.5', 'sd3-5'],
      ['seedream-4.0', 'seedream'],
      ['recraftv3', 'recraft'],
      ['ideogram-2.0', 'ideogram'],
      ['gpt-image-2.5', 'gpt-image'],
      ['seedance-1-5-pro', 'seedance'],
      ['kling-2-6-pro', 'kling'],
      ['万相', 'wan'],
      ['veo3.1', 'veo'],
      ['hailuo2', 'hailuo'],
      ['runway-gen-4-5', 'runway'],
      ['gen4', 'runway']
    ]
    for (const [alias, slug] of cases) {
      expect(findPromptSpec(alias)?.slug, alias).toBe(slug)
    }
  })

  it('records a source level for every entry', () => {
    for (const spec of PROMPT_STUDIO_SPECS) {
      expect(spec.verification, spec.slug).toBeTruthy()
      expect(Array.isArray(spec.unverified)).toBe(true)
    }
    // No spec file exists for these two, so they must not read as official.
    expect(findPromptSpec('sora')?.verification).toBe('external')
    expect(findPromptSpec('h3')?.verification).toBe('external')
  })

  it('never states an unverified claim as a rule', () => {
    // The source marks Chinese support as unverified for these models.
    for (const slug of ['seedream', 'seedance', 'kling', 'hailuo']) {
      const spec = findPromptSpec(slug)!
      expect(spec.unverified.some((item) => item.includes('中文')), slug).toBe(true)
      expect(spec.guidance, slug).not.toMatch(/Chinese prompts work natively/i)
    }
    // Negative-prompt support is only described where the source confirms it.
    expect(findPromptSpec('imagen')?.guidance).toContain('Negative prompt is its own field')
    expect(findPromptSpec('kling')?.guidance).toContain('Negative prompt: not documented')
    expect(findPromptSpec('seedance')?.guidance).toContain('Negative prompt: not documented')
    // Qwen-Image officially recommends its quality tail.
    expect(findPromptSpec('qwen-image')?.guidance).toContain('Ultra HD, 4K, cinematic composition.')
    // Wan 2.2 is silent and capped at 800 characters.
    const wan = findPromptSpec('wan')!
    expect(wan.guidance).toContain('800 characters')
    expect(wan.guidance).toContain('silent video')
  })
})

describe('buildPromptSystem', () => {
  it('asks for one JSON object and forbids unsupported fields', () => {
    const system = buildPromptSystem(resolvePromptSpec('flux'), '简体中文')
    expect(system).toContain('"prompt"')
    expect(system).toContain('简体中文')
    expect(system).toContain('负')
  })

  it('passes the source level and the unverified list to the writer model', () => {
    const kling = buildPromptSystem(resolvePromptSpec('kling'), '简体中文')
    expect(kling).toContain('### 规范来源：platform')
    expect(kling).toContain('### 规范未确认的部分（不要当成规则）')

    const official = buildPromptSystem(resolvePromptSpec('anima-38b'), '简体中文')
    expect(official).toContain('### 规范来源：official')
    expect(official).not.toContain('规范未确认的部分')
  })

  it('asks every target model for params as an object, not a quoted string', () => {
    for (const spec of PROMPT_STUDIO_SPECS) {
      const system = buildPromptSystem(spec, '简体中文')
      expect(system, spec.slug).toContain('"params":{"aspect_ratio"')
      expect(system, spec.slug).toContain('params 必须是 JSON 对象')
    }
  })

  it('asks for an expanded prompt and one JSON with every field', () => {
    const system = buildPromptSystem(resolvePromptSpec('flux'), '简体中文')
    // Expansion is the default: sparse briefs still get a full frame.
    expect(system).toContain('扩写要求')
    // Density is bounded by the character ceiling, not by a word count.
    expect(system).not.toContain('400-500')
    expect(system).toContain('在上面的字符上限内写到接近上限')
    expect(system).toContain('枚举，不要概括')
    // The ceiling default is 2500 characters unless the user overrides it.
    expect(system).toContain('提示词正文硬上限：2500 个字符')
    const narrowed = buildPromptSystem(resolvePromptSpec('flux'), '简体中文', false, 1200)
    expect(narrowed).toContain('提示词正文硬上限：1200 个字符')
    expect(narrowed).not.toContain('提示词正文硬上限：2500 个字符')
    // Nothing may tell the writer to trim instead of completing.
    expect(system).not.toContain('必须补充的只补最小值')
    expect(system).not.toContain('不要硬加')
    expect(system).toContain('不要只补最小值')
    // Exactly one JSON object carrying all five fields.
    expect(system).toContain('只输出一个 JSON 对象')
    expect(system).toContain('"params"')
    expect(system).toContain('不能只给要点')
    // The answer budget has to fit a full prompt plus its translation.
    expect(PROMPT_MAX_TOKENS.plain).toBeGreaterThanOrEqual(4_000)
    expect(PROMPT_MAX_TOKENS.reasoning).toBeGreaterThanOrEqual(6_000)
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
