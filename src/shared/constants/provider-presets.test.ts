import { describe, expect, it } from 'vitest'
import { PROTOCOL_IDS } from '@shared/constants/protocols'
import { CODEX_RECOMMENDED_MODELS } from '@shared/providers/account-management'
import {
  findProviderPreset,
  findProviderEndpoint,
  getProviderEndpointPresets,
  findModelPreset,
  resolveModelDefaults,
  suggestedModelPresets,
  PROVIDER_PRESETS,
  presetReasoningFields,
  resolveModelInput
} from '@shared/constants/provider-presets'

describe('provider preset catalog', () => {
  it('covers the supported hosted, local and compatible provider families', () => {
    const ids = [
      'openai',
      'anthropic',
      'google',
      'deepseek',
      'moonshot',
      'zhipuai',
      'minimax',
      'qwen',
      'openrouter',
      'siliconflow',
      'groq',
      'together-ai',
      'fireworks',
      'xai',
      'mistral-ai',
      'ollama',
      'lm-studio',
      'openai-compatible',
      'anthropic-compatible'
    ]
    expect(PROVIDER_PRESETS.map(({ id }) => id)).toEqual(expect.arrayContaining(ids))
    expect(findProviderPreset({ baseUrl: 'http://127.0.0.1:11434/v1/' })?.id).toBe('ollama')
  })
  it('contains the merged Pi-compatible provider/model catalog', () => {
    const imported = PROVIDER_PRESETS.filter((preset) => !preset.sources.includes('Pi-Harness'))
    const modelCount = imported.reduce((total, preset) => total + preset.models.length, 0)

    expect(imported.length).toBeGreaterThanOrEqual(50)
    expect(modelCount).toBeGreaterThan(2_000)
    expect(new Set(PROVIDER_PRESETS.map((preset) => preset.id)).size).toBe(PROVIDER_PRESETS.length)
    expect(PROVIDER_PRESETS.every((preset) => PROTOCOL_IDS.includes(preset.protocol))).toBe(true)
    expect(
      imported.every(
        (preset) =>
          !preset.defaultModelId ||
          preset.models.some((model) => model.id === preset.defaultModelId)
      )
    ).toBe(true)
  })

  it('provides editable Pi defaults for representative providers', () => {
    expect(findProviderPreset({ key: 'deepseek' })).toMatchObject({
      protocol: 'openai-completions',
      defaultBaseUrl: 'https://api.deepseek.com',
      defaultModelId: 'deepseek-flash'
    })
    expect(findProviderPreset({ key: 'anthropic' })).toMatchObject({
      protocol: 'anthropic-messages',
      defaultBaseUrl: 'https://api.anthropic.com'
    })
    expect(findProviderPreset({ key: 'google' })).toMatchObject({
      protocol: 'google-generative-ai',
      defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta'
    })
  })

  it('matches an existing provider by normalized endpoint', () => {
    expect(
      findProviderPreset({
        key: 'custom-name',
        protocol: 'openai-completions',
        baseUrl: 'https://api.deepseek.com/'
      })?.id
    ).toBe('deepseek')
  })

  it.each([
    ['deepseek', 'https://api.deepseek.com/anthropic', 'anthropic-messages', 'deepseek'],
    [
      'google',
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'openai-completions',
      'google'
    ],
    [
      'qwen',
      'https://dashscope-intl.aliyuncs.com/apps/anthropic',
      'anthropic-messages',
      'qwen-international'
    ],
    ['stepfun', 'https://api.stepfun.com/step_plan', 'anthropic-messages', 'step-plan'],
    ['siliconflow', 'https://api.siliconflow.com/v1', 'openai-completions', 'siliconflow-com']
  ] as const)('links %s to %s', (key, baseUrl, protocol, id) => {
    const endpoints = getProviderEndpointPresets(key)
    const endpoint = findProviderEndpoint(endpoints, baseUrl)
    expect(endpoint).toMatchObject({ id, protocol, defaultBaseUrl: baseUrl })
    expect(findProviderPreset({ key, baseUrl, protocol })).toBe(endpoint)
  })

  it('uses one shared URL for OpenAI protocols and preserves plan identity at shared endpoints', () => {
    const openAiEndpoints = getProviderEndpointPresets('openai')
    expect(new Set(openAiEndpoints.map(({ defaultBaseUrl }) => defaultBaseUrl)).size).toBe(1)
    expect(
      findProviderEndpoint(openAiEndpoints, 'https://api.openai.com/v1', 'openai-responses')?.id
    ).toBe('openai-responses')
    expect(
      findProviderEndpoint(
        getProviderEndpointPresets('minimax-coding-plan'),
        'https://api.minimax.io/anthropic'
      )?.id
    ).toBe('minimax-coding-plan')
    expect(getProviderEndpointPresets('anthropic')).toHaveLength(1)
    expect(getProviderEndpointPresets('openai-compatible')).toHaveLength(0)
  })

  it.each(['openai-completions', 'anthropic-messages'] as const)(
    'selects the Ark Agent Plan models for %s, even under the doubao key',
    (protocol) => {
      const baseUrl =
        'https://ark.cn-beijing.volces.com/api/plan' +
        (protocol === 'openai-completions' ? '/v3' : '')
      const preset = findProviderPreset({ key: 'doubao', protocol, baseUrl: baseUrl + '/' })
      expect(preset).toMatchObject({ id: 'ark-agent-plan', protocol, defaultBaseUrl: baseUrl })
      expect(suggestedModelPresets(preset).map((model) => model.id)).toEqual([
        'ark-code-latest',
        'minimax-m4',
        'glm-5.4',
        'glm-5.3',
        'glm-5.3-flash',
        'kimi-k3.1-pro',
        'kimi-k2.8-preview',
        'deepseek-v4.1-flash',
        'deepseek-v4.1-flash-economy',
        'deepseek-v4-pro',
        'deepseek-v4-flash',
        'doubao-seed-evolving',
        'doubao-seed-2.1-pro',
        'doubao-seed-2.1-lite',
        'doubao-seed-2.0-mini'
      ])
      expect(resolveModelDefaults('minimax-m4', preset)).toMatchObject({
        contextWindow: 1_049_000,
        maxOutputTokens: 256_000,
        input: ['text', 'image'],
        reasoning: true,
        thinkingLevels: { off: null }
      })
      expect(findModelPreset('minimax-m4', findProviderPreset({ key: 'ark-code' }))).toBeUndefined()
      expect(findModelPreset('minimax-m4', findProviderPreset({ key: 'doubao' }))).toBeUndefined()
      expect(findModelPreset('minimax-m4')).toBeUndefined()
      expect(preset?.defaultModelId).toBe('ark-code-latest')
      expect(resolveModelDefaults('glm-5.4', preset)).toMatchObject({
        input: ['text', 'image'],
        contextWindow: 1_024_000
      })
      expect(findProviderPreset({ key: 'doubao' })?.defaultModelId).toBe(
        'doubao-seed-2-1-pro-260915'
      )
    }
  )

  it.each([
    'minimax',
    'minimax-anthropic',
    'minimax-cn',
    'minimax-coding-plan',
    'minimax-cn-coding-plan'
  ])('uses the official M4 model ID and reasoning levels on %s', (key) => {
    const preset = findProviderPreset({ key })
    expect(preset?.defaultModelId).toBe('MiniMax-M4')
    expect(findModelPreset('MiniMax-M4', preset)).toMatchObject({
      contextWindow: 1_000_000,
      maxOutputTokens: 262_144,
      thinkingLevels: { off: null, low: 'low', max: 'max' }
    })
    expect(findModelPreset('MiniMax-M2.7', preset)).toBeDefined()
  })

  it('uses the cloud catalog and limits for each MiniMax M4 endpoint', () => {
    const qwen = findProviderPreset({ key: 'qwen' })
    expect(findModelPreset('MiniMax/MiniMax-M4', qwen)).toMatchObject({
      contextWindow: 1_048_576,
      // Bailian documents a recommended completion budget, without a separate hard cap.
      maxOutputTokens: 131_072,
      thinkingLevels: { off: null, max: 'max' }
    })
    const plan = findProviderPreset({ key: 'bailian-token-plan' })
    expect(suggestedModelPresets(plan).map(({ id }) => id)).toContain('qwen3.8-flash')
    expect(findModelPreset('MiniMax/MiniMax-M4', plan)).toBeUndefined()
    expect(findModelPreset('qwen4-35b-a3b', plan)).toBeUndefined()
    expect(
      findModelPreset('minimax-m4', findProviderPreset({ key: 'tencent-tokenhub' }))
    ).toMatchObject({ contextWindow: 1_000_000, maxOutputTokens: 262_144 })
  })

  it('keeps recommendations unique and uses the same limits on selection and direct input', () => {
    for (const preset of PROVIDER_PRESETS) {
      if (preset.id.endsWith('-compatible')) continue
      const models = suggestedModelPresets(preset)
      expect(new Set(models.map(({ id }) => id.toLowerCase())).size, preset.id).toBe(models.length)
      for (const model of models) {
        const label = preset.id + '/' + model.id
        expect(model.sources?.[0], label).toMatch(/^https:\/\//)
        const resolved = resolveModelDefaults(model.id, preset)
        for (const key of ['contextWindow', 'maxOutputTokens'] as const) {
          expect(Number.isSafeInteger(resolved[key]), label).toBe(true)
          expect(resolved[key], label).toBeGreaterThan(0)
          if (model[key] !== undefined) expect(resolved[key], label).toBe(model[key])
        }
        if (model.contextWindow && model.maxOutputTokens)
          expect(model.maxOutputTokens, label).toBeLessThanOrEqual(model.contextWindow)
      }
    }
  })

  it('only leaves local servers, self-hosted New API and retired GitHub Models without a fixed list', () => {
    expect(
      PROVIDER_PRESETS.filter((preset) => !suggestedModelPresets(preset).length)
        .map(({ id }) => id)
        .sort()
    ).toEqual(['github', 'lm-studio', 'new-api', 'omlx'])
    const github = findProviderPreset({ key: 'github' })
    expect(github?.defaultModelId).toBe('')
    expect(findModelPreset('xai/grok-3-mini', github)?.contextWindow).toBe(128000)
  })

  it('excludes media-only and utility model APIs', () => {
    const modelIds = PROVIDER_PRESETS.flatMap((preset) => preset.models.map((model) => model.id))
    expect(modelIds).not.toContain('chatgpt-image-latest')
    expect(modelIds).not.toContain('gpt-realtime-2.1')
    expect(modelIds).not.toContain('gemini-2.5-pro-preview-tts')
  })

  it('imports multimodal capabilities from the Pi model catalog generically', () => {
    const declared = PROVIDER_PRESETS.flatMap((preset) => preset.models).filter(
      (model) => model.input
    )
    const multimodal = declared.filter((model) => model.input?.includes('image'))

    expect(declared.length).toBeGreaterThan(1_000)
    expect(multimodal.length).toBeGreaterThan(500)
    expect(
      findProviderPreset({ key: 'stepfun' })?.models.find((model) => model.id === 'step-3.7-flash')
        ?.input
    ).toEqual(['text', 'image'])
    expect(findModelPreset('gpt-4o', findProviderPreset({ key: 'openai' }))?.input).toEqual([
      'text',
      'image'
    ])
    expect(
      findModelPreset('claude-sonnet-4-5-20250929', findProviderPreset({ key: 'anthropic' }))?.input
    ).toEqual(['text', 'image'])
  })

  it('keeps GLM Flash as a multimodal choice on the BigModel API and Coding Plan', () => {
    const api = findProviderPreset({ key: 'zhipuai' })
    expect(api?.defaultModelId).toBe('glm-5.4')
    const plan = findProviderPreset({ key: 'zhipuai-coding-plan' })
    expect(plan?.defaultModelId).toBe('glm-5.4')
    expect(findModelPreset('glm-5.3-flash', api)?.input).toEqual(['text', 'image'])
    expect(findModelPreset('glm-5.3-flash', plan)?.input).toEqual(['text', 'image'])
  })

  it('uses current catalog input modes before stale local model metadata', () => {
    expect(
      resolveModelInput({
        providerKey: 'zhipuai-coding-plan',
        modelId: 'glm-5.3-flash',
        configuredInput: ['text']
      })
    ).toEqual(['text', 'image'])
    expect(
      resolveModelInput({
        providerKey: 'stepfun',
        modelId: 'step-3.7-flash',
        configuredInput: ['text']
      })
    ).toEqual(['text', 'image'])
    expect(
      resolveModelInput({
        providerKey: 'custom-provider',
        modelId: 'custom-vision',
        configuredInput: ['text', 'image']
      })
    ).toEqual(['text', 'image'])
  })

  it('suggests current models and resolves older typed ids without recommending them', () => {
    const openai = findProviderPreset({ key: 'openai' })!
    const responses = findProviderPreset({ key: 'openai-responses' })!
    const recommended = [
      'gpt-6.3-astra',
      'gpt-6.2-sol',
      'gpt-6.2-astra',
      'gpt-6.1-terra',
      'gpt-6.1-sol',
      'gpt-6-astra',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-5.6-luna'
    ]
    expect(CODEX_RECOMMENDED_MODELS).toEqual(recommended)
    expect(suggestedModelPresets(openai).map((m) => m.id)).toEqual(recommended)
    expect(suggestedModelPresets(responses).map((m) => m.id)).toEqual(recommended)
    expect(openai.defaultModelId).toBe('gpt-6.2-sol')
    expect(responses.defaultModelId).toBe('gpt-6.2-sol')
    expect(findModelPreset('gpt-5.6-sol', openai)?.recommended).toBe(false)
    expect(findModelPreset('gpt-5.6-terra', openai)?.recommended).toBe(false)
    expect(findModelPreset('gpt-6-sol', openai)?.thinkingLevels?.off).toBe('none')
    expect(findModelPreset('gpt-6.3-astra', openai)).toMatchObject({
      contextWindow: 1050000,
      maxOutputTokens: 128000,
      reasoning: true,
      tools: true,
      streaming: true,
      input: ['text', 'image'],
      thinkingLevels: { off: null, minimal: null, low: 'low', max: 'max' }
    })
    expect(findModelPreset('gpt-6.3-astra', responses)).toMatchObject({
      contextWindow: 272000,
      maxOutputTokens: 128000,
      thinkingLevels: { off: null, minimal: null, low: 'low', max: 'max' }
    })
    const ark = findProviderPreset({ key: 'ark-code' })!
    expect(suggestedModelPresets(ark).map((m) => m.id)).not.toContain('kimi-k2.7-code')
    expect(findModelPreset('kimi-k2.7-code', ark)?.contextWindow).toBe(262144)
    expect(findModelPreset('KIMI-K3.1-PRO', ark)).toMatchObject({
      maxOutputTokens: 1048576,
      thinkingLevels: { off: null, medium: null, low: 'low', max: 'max' }
    })
    expect(findModelPreset('glm-5.3', ark)?.thinkingLevels).toMatchObject({
      off: null,
      medium: null,
      low: 'low',
      high: 'high',
      max: 'max'
    })
    expect(
      findModelPreset('deepseek-v4.1-flash', findProviderPreset({ key: 'deepseek' }))?.id
    ).toBe('deepseek-flash')
    expect(findModelPreset('unknown-model')).toBeUndefined()
    expect(findModelPreset('kimi-k3.1-pro', findProviderPreset({ key: 'moonshot' }))).toMatchObject(
      {
        name: 'Kimi K3.1 Pro',
        thinkingLevels: { off: null, medium: null, max: 'max' }
      }
    )
    expect(
      findModelPreset('kimi-k3.1-pro', findProviderPreset({ key: 'kimi-for-coding' }))
    ).toBeUndefined()
    expect(findModelPreset('kimi-k3.1-pro')).toBeUndefined()
    expect(
      suggestedModelPresets(findProviderPreset({ key: 'ollama' })).map(({ id }) => id)
    ).toEqual(['qwen4:35b-a3b', 'qwen3-coder:30b', 'qwen3.8:27b'])
  })

  it.each([
    ['stepfun-global', 'step-5'],
    ['step-plan', 'step-5'],
    ['step-plan-global', 'step-5'],
    ['qwen-international', 'qwen4-max'],
    ['bailian-token-plan', 'qwen4-max'],
    ['xiaomi-api', 'mimo-v2.6-pro'],
    ['xiaomi-token-plan-sgp', 'mimo-v2.6-pro'],
    ['moonshot-ai', 'kimi-k3.1-pro'],
    ['kimi-code-global', 'k3.1-pro'],
    ['zai-coding-plan', 'glm-5.4'],
    ['mistral-ai', 'mistral-large-4-0'],
    ['groq', 'openai/gpt-oss-120b'],
    ['doubao', 'doubao-seed-2-1-pro-260915']
  ])('offers the current model for %s through its preset', (key, id) => {
    const preset = findProviderPreset({ key })
    expect(preset?.defaultModelId).toBe(id)
    expect(suggestedModelPresets(preset)[0]?.id).toBe(id)
    expect(findModelPreset(id, preset)?.sources?.[0]).toMatch(/^https:\/\//)
  })

  it('keeps Gemini 4 Argon and Claude Fable 5.1 available as typed IDs', () => {
    const google = findProviderPreset({ key: 'google' })
    expect(suggestedModelPresets(google).map(({ id }) => id)).toEqual([
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash'
    ])
    expect(findModelPreset('gemini-4-argon', google)?.recommended).toBe(false)
    expect(findModelPreset('gemini-4-carbon', google)).toMatchObject({
      maxOutputTokens: 65_536,
      thinkingLevels: { off: null, xhigh: null }
    })
    const anthropic = findProviderPreset({ key: 'anthropic' })
    expect(anthropic?.defaultModelId).toBe('claude-fable-5-2')
    expect(findModelPreset('claude-fable-5-1', anthropic)?.recommended).toBe(false)
  })
})

it('supplies complete compatible defaults for common and unlisted models', () => {
  expect(resolveModelDefaults('private-future-model')).toMatchObject({
    contextWindow: 128000,
    maxOutputTokens: 8192,
    thinkingLevels: { low: 'low', medium: 'medium', high: 'high' }
  })
  expect(resolveModelDefaults('o3', findProviderPreset({ key: 'openai' }))).toMatchObject({
    contextWindow: 200000,
    maxOutputTokens: 100000,
    reasoning: true
  })
  expect(resolveModelDefaults('gpt-oss:20b', findProviderPreset({ key: 'ollama' }))).toMatchObject({
    contextWindow: 131072,
    thinkingLevels: { off: null, low: 'low', medium: 'medium', high: 'high', max: null }
  })
})

it('gives every current OpenAI reasoning model, its snapshots and Pro variants thinking levels', () => {
  const openai = findProviderPreset({ key: 'openai' })
  for (const id of [
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'gpt-6-astra',
    'gpt-6-sol',
    'gpt-6-luna',
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-5.6-luna',
    'gpt-5.5-pro',
    'gpt-5.4-pro',
    'gpt-5.2-pro',
    'gpt-5-pro',
    'gpt-5-2025-08-07',
    'gpt-5.4-pro-2026-03-05',
    'o3-2025-04-16'
  ]) {
    const fields = presetReasoningFields(id, openai)
    expect(fields, id).not.toBeNull()
    expect(
      Object.values(fields!.thinkingLevelMap ?? {}).some((value) => typeof value === 'string'),
      id
    ).toBe(true)
  }
  expect(findModelPreset('gpt-5-2025-08-07', openai)?.id).toBe('gpt-5')
  expect(presetReasoningFields('gpt-4.1-2025-04-14', openai)).toBeNull()
  expect(presetReasoningFields('whisper-1', openai)).toBeNull()
  expect(presetReasoningFields('gpt-6.2-sol-preview', openai)).toBeNull()
})
