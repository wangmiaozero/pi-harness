import { describe, expect, it, vi } from 'vitest'
import type { PiProviderConfig } from '@shared/types/pi'
import type { AppMetadata } from './metadata-store'
import { ModelService, mergeMediaMeta } from './model-service'

describe('current model defaults and saved overrides', () => {
  it('preserves explicit limits and capabilities, unknown config, and an explicit thinking map', async () => {
    const providers: Record<string, PiProviderConfig> = {
      acme: {
        api: 'openai-completions',
        baseUrl: 'https://api.acme.test/v1',
        vendorOption: { keep: true },
        models: [{ id: 'old', vendorModelOption: true }]
      }
    }
    let meta = {
      providers: {},
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    } as AppMetadata
    const config = {
      read: async () => ({ models: { providers }, settings: {} }),
      patchProvider: async (
        key: string,
        update: (current: PiProviderConfig) => PiProviderConfig
      ) => {
        providers[key] = update(providers[key])
      }
    }
    const metadata = {
      read: async () => meta,
      write: async (next: AppMetadata) => {
        meta = next
      }
    }
    const service = new ModelService(config as never, metadata as never)
    const model = await service.create({
      providerId: 'acme',
      modelId: 'gpt-6-astra',
      displayName: 'Custom name',
      protocol: 'openai-completions',
      enabled: true,
      reasoning: true,
      vision: true,
      tools: false,
      streaming: false,
      contextWindow: 64000,
      maxOutputTokens: 512,
      thinkingLevels: { low: 'low', off: null }
    })
    expect(model).toMatchObject({
      contextWindow: 64000,
      maxOutputTokens: 512,
      tools: false,
      streaming: false,
      thinkingLevels: { low: 'low', off: null }
    })
    expect(providers.acme.vendorOption).toEqual({ keep: true })
    expect(providers.acme.models?.[0].vendorModelOption).toBe(true)
    const fallback = await service.create({
      providerId: 'acme',
      modelId: 'gpt-6.1-sol',
      displayName: 'Sol',
      protocol: 'openai-completions',
      enabled: true,
      reasoning: true,
      vision: true,
      tools: true,
      streaming: true,
      contextWindow: null,
      maxOutputTokens: null
    })
    expect(fallback).toMatchObject({
      contextWindow: 1050000,
      maxOutputTokens: 128000,
      thinkingLevels: { off: null, minimal: null, low: 'low', max: 'max' }
    })
  })
})

it('shows and hides models without touching Pi config or other model metadata', async () => {
  const providers: Record<string, PiProviderConfig> = {
    openai: {
      api: 'openai-completions',
      baseUrl: 'https://api.openai.com/v1',
      models: [{ id: 'gpt-6.2-sol' }, { id: 'gpt-4.1' }]
    }
  }
  const before = JSON.stringify(providers)
  let meta = {
    providers: {},
    models: { 'openai::gpt-6.2-sol': { displayName: 'Sol', enabled: false, createdAt: 1 } },
    capabilities: {},
    builtinSkills: { schemaVersion: 1, installed: {} }
  } as AppMetadata
  const service = new ModelService(
    { read: async () => ({ models: { providers }, settings: {} }) } as never,
    {
      read: async () => meta,
      mutate: async ({ apply }: { apply: (current: AppMetadata) => AppMetadata }) =>
        (meta = apply(meta))
    } as never
  )

  await expect(service.setVisibility([{ id: 'openai::missing', enabled: true }])).rejects.toThrow(
    'Model not found'
  )
  const listed = await service.setVisibility([
    { id: 'openai::gpt-6.2-sol', enabled: true },
    { id: 'openai::gpt-4.1', enabled: false }
  ])
  expect(listed.map(({ modelId, enabled }) => [modelId, enabled])).toEqual([
    ['gpt-6.2-sol', true],
    ['gpt-4.1', false]
  ])
  expect(meta.models['openai::gpt-6.2-sol']).toMatchObject({
    displayName: 'Sol',
    enabled: true,
    createdAt: 1
  })
  expect(JSON.stringify(providers)).toBe(before)
})

it('fills preset thinking levels only for imported models that never declared reasoning', async () => {
  let models = {
    providers: {
      openai: {
        api: 'openai-completions',
        baseUrl: 'https://api.openai.com/v1',
        vendorOption: { keep: true },
        models: [
          { id: 'gpt-6.2-sol', name: 'gpt-6.2-sol', vendorModelOption: true },
          { id: 'gpt-5-2025-08-07' },
          { id: 'gpt-5.5', reasoning: false },
          { id: 'gpt-6.1-terra', thinkingLevelMap: { high: 'high' } },
          { id: 'gpt-4.1' },
          { id: 'whisper-1' }
        ]
      }
    } as Record<string, PiProviderConfig>
  }
  const patchModels = vi.fn(
    async (mutate: (current: typeof models) => typeof models, options: { reason?: string }) => {
      expect(options.reason).toBeTruthy()
      models = mutate(models)
    }
  )
  const meta = {
    providers: {},
    models: {},
    capabilities: {},
    builtinSkills: { schemaVersion: 1, installed: {} }
  } as AppMetadata
  const service = new ModelService(
    { read: async () => ({ models, settings: {} }), patchModels } as never,
    { read: async () => meta } as never
  )

  expect(await service.fillPresetReasoning()).toBe(2)
  const [sol, snapshot, explicitOff, explicitMap, chat, audio] = models.providers.openai.models!
  expect(sol).toEqual({
    id: 'gpt-6.2-sol',
    name: 'gpt-6.2-sol',
    vendorModelOption: true,
    reasoning: true,
    thinkingLevelMap: {
      off: null,
      minimal: null,
      low: 'low',
      medium: 'medium',
      high: 'high',
      xhigh: 'xhigh',
      max: 'max'
    }
  })
  expect(snapshot).toMatchObject({ reasoning: true, thinkingLevelMap: { minimal: 'minimal' } })
  expect(explicitOff).toEqual({ id: 'gpt-5.5', reasoning: false })
  expect(explicitMap).toEqual({ id: 'gpt-6.1-terra', thinkingLevelMap: { high: 'high' } })
  expect(chat).toEqual({ id: 'gpt-4.1' })
  expect(audio).toEqual({ id: 'whisper-1' })
  expect(models.providers.openai.vendorOption).toEqual({ keep: true })

  const listed = await service.list()
  expect(listed.find((model) => model.modelId === 'gpt-6.2-sol')?.reasoning).toBe(true)
  expect(listed.find((model) => model.modelId === 'gpt-5.5')?.reasoning).toBe(false)

  patchModels.mockClear()
  expect(await service.fillPresetReasoning()).toBe(0)
  expect(patchModels).not.toHaveBeenCalled()
})

describe('media metadata merge', () => {
  const form = (media?: Record<string, unknown>) =>
    ({
      providerId: 'acme',
      modelId: 'sora-2',
      displayName: 'Sora',
      protocol: 'openai-completions',
      enabled: true,
      reasoning: false,
      vision: false,
      tools: false,
      streaming: true,
      contextWindow: null,
      maxOutputTokens: null,
      ...(media ? { media } : {})
    }) as never

  it('keeps media flags and unknown capability keys the form does not control', () => {
    const merged = mergeMediaMeta(
      {
        capabilities: {
          text: true,
          image: true,
          audio: true,
          video: { t2v: true, i2v: false }
        },
        media: { protocol: 'google', parameterFormat: 'standard' }
      },
      form()
    )
    expect(merged.capabilities).toMatchObject({
      image: true,
      audio: true,
      video: { t2v: true, i2v: false }
    })
    expect(merged.media).toEqual({ protocol: 'google', parameterFormat: 'standard' })
  })

  it('applies explicit media changes and keeps routing fields left undefined', () => {
    const merged = mergeMediaMeta(
      { capabilities: { image: true }, media: { protocol: 'dashscope', customJson: { createPath: '/x' } as never } },
      form({ image: false, video: { t2v: false, i2v: true }, protocol: null })
    )
    expect(merged.capabilities?.image).toBe(false)
    expect(merged.capabilities?.video).toEqual({ t2v: false, i2v: true })
    expect(merged.media?.protocol).toBeUndefined()
    expect(merged.media?.customJson).toEqual({ createPath: '/x' })

    const cleared = mergeMediaMeta(
      { media: { customJson: { createPath: '/x' } as never } },
      form({ customJson: null })
    )
    expect(cleared.media?.customJson).toBeUndefined()
  })

  it('applies explicit parameter defaults and overrides, and clears them on null', () => {
    const merged = mergeMediaMeta(
      {
        media: {
          protocol: 'openai-videos',
          generationDefaults: { duration: 5 },
          overrides: { size: { mode: 'omit' } }
        }
      },
      form({
        generationDefaults: { duration: 10, resolution: '720p' },
        overrides: { seed: { mode: 'override', value: 7 } }
      })
    )
    expect(merged.media?.generationDefaults).toEqual({ duration: 10, resolution: '720p' })
    expect(merged.media?.overrides).toEqual({ seed: { mode: 'override', value: 7 } })

    const cleared = mergeMediaMeta(
      {
        media: {
          generationDefaults: { duration: 5 },
          overrides: { size: { mode: 'omit' } }
        }
      },
      form({ generationDefaults: null, overrides: null })
    )
    expect(cleared.media?.generationDefaults).toBeUndefined()
    expect(cleared.media?.overrides).toBeUndefined()
  })

  it('keeps parameter defaults and overrides the form left undefined', () => {
    const merged = mergeMediaMeta(
      {
        media: {
          generationDefaults: { duration: 5 },
          overrides: { size: { mode: 'omit' } }
        }
      },
      form({ image: true })
    )
    expect(merged.media?.generationDefaults).toEqual({ duration: 5 })
    expect(merged.media?.overrides).toEqual({ size: { mode: 'omit' } })
  })
})
