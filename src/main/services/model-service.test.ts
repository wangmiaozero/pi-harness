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
  const config = {
    read: async () => ({ models: { providers }, settings: {} }),
    patchModels: async (
      update: (current: { providers: Record<string, PiProviderConfig> }) => {
        providers: Record<string, PiProviderConfig>
      }
    ) => {
      const next = update({ providers })
      for (const key of Object.keys(providers)) delete providers[key]
      Object.assign(providers, next.providers)
    }
  }
  const service = new ModelService(config as never, {
    read: async () => meta,
    mutate: async ({ apply }: { apply: (current: AppMetadata) => AppMetadata }) =>
      (meta = apply(meta))
  } as never)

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
  const imageVisibility = await service.setVisibility([
    { id: 'openai::gpt-6.2-sol', showInImages: false },
    { id: 'openai::gpt-4.1', showInImages: true }
  ])
  expect(imageVisibility.map(({ enabled, showInImages }) => [enabled, showInImages])).toEqual([
    [true, false],
    [false, true]
  ])
  expect(JSON.stringify(providers)).toBe(before)
})

it('applies one capability patch to the selected models only', async () => {
  const providers: Record<string, PiProviderConfig> = {
    acme: {
      api: 'openai-completions',
      baseUrl: 'https://api.acme.test/v1',
      vendorOption: { keep: true },
      models: [
        { id: 'a', name: 'A', input: ['text'], vendorModelOption: true },
        { id: 'b', name: 'B', input: ['text', 'image'] },
        { id: 'c', name: 'C' }
      ]
    }
  }
  let meta = {
    providers: {},
    models: {
      'acme::b': {
        displayName: 'B renamed',
        enabled: false,
        capabilities: { tools: true },
        media: { protocol: 'openai-videos' },
        createdAt: 1
      }
    },
    capabilities: {},
    builtinSkills: { schemaVersion: 1, installed: {} }
  } as AppMetadata
  const config = {
    read: async () => ({ models: { providers }, settings: {} }),
    patchModels: async (
      update: (current: { providers: Record<string, PiProviderConfig> }) => {
        providers: Record<string, PiProviderConfig>
      }
    ) => {
      const next = update({ providers })
      for (const key of Object.keys(providers)) delete providers[key]
      Object.assign(providers, next.providers)
    }
  }
  const service = new ModelService(config as never, {
    read: async () => meta,
    mutate: async ({ apply }: { apply: (current: AppMetadata) => AppMetadata }) =>
      (meta = apply(meta))
  } as never)

  await expect(service.setCapabilities(['acme::missing'], { vision: true })).rejects.toThrow(
    'Model not found'
  )
  await expect(service.setCapabilities(['acme::a'], { nope: true })).rejects.toThrow(
    'Invalid capability patch'
  )

  await service.setCapabilities(['acme::a', 'acme::b'], {
    vision: true,
    tools: true,
    reasoning: false,
    streaming: true,
    image: true,
    video: { t2v: true },
    videoProtocol: 'openai-videos'
  })

  // Vision is the one capability Pi itself carries, so `input` follows.
  expect(providers.acme.models?.[0]).toMatchObject({ input: ['text', 'image'] })
  expect(providers.acme.models?.[0].vendorModelOption).toBe(true)
  expect(providers.acme.models?.[1]).toMatchObject({ input: ['text', 'image'] })
  // Unselected models and unknown provider-level config stay untouched.
  expect(providers.acme.models?.[2].input).toBeUndefined()
  expect(providers.acme.vendorOption).toEqual({ keep: true })

  expect(meta.models['acme::a']?.capabilities).toEqual({
    vision: true,
    tools: true,
    reasoning: false,
    streaming: true,
    image: true,
    video: { t2v: true, i2v: false }
  })
  // Existing metadata (name, visibility, media routing) survives the patch.
  expect(meta.models['acme::b']).toMatchObject({
    displayName: 'B renamed',
    enabled: false,
    createdAt: 1,
    media: { protocol: 'openai-videos' }
  })
  expect(meta.models['acme::c']).toBeUndefined()

  // Turning the media capabilities off removes them instead of storing false.
  await service.setCapabilities(['acme::b'], { image: false, video: null })
  expect(meta.models['acme::b']?.capabilities).toMatchObject({ image: false })
  expect(meta.models['acme::b']?.capabilities?.video).toBeUndefined()
  // Dropping video also drops its routing, so no orphan protocol is left.
  expect(meta.models['acme::b']?.media).toBeUndefined()
})

it('batch routing fills the video protocol and request format without touching defaults', async () => {
  const providers: Record<string, PiProviderConfig> = {
    acme: {
      api: 'openai-completions',
      baseUrl: 'https://api.acme.test/v1',
      models: [{ id: 'veo' }]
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
    patchModels: async (
      update: (current: { providers: Record<string, PiProviderConfig> }) => {
        providers: Record<string, PiProviderConfig>
      }
    ) => {
      const next = update({ providers })
      for (const key of Object.keys(providers)) delete providers[key]
      Object.assign(providers, next.providers)
    }
  }
  const service = new ModelService(config as never, {
    read: async () => meta,
    mutate: async ({ apply }: { apply: (current: AppMetadata) => AppMetadata }) =>
      (meta = apply(meta))
  } as never)

  await service.setCapabilities(['acme::veo'], {
    video: { t2v: true, i2v: true },
    videoProtocol: 'google'
  })
  expect(meta.models['acme::veo']).toMatchObject({
    capabilities: { video: { t2v: true, i2v: true } },
    media: { protocol: 'google' }
  })
  // The same routing is written to the model's own models.json entry.
  expect(providers.acme.models?.[0].video).toMatchObject({
    t2v: true,
    i2v: true,
    protocol: 'google'
  })

  // Routing-only request keeps the capability and any unrelated media fields.
  meta.models['acme::veo'] = {
    ...meta.models['acme::veo']!,
    media: {
      ...meta.models['acme::veo']!.media,
      generationDefaults: { duration: 8 },
      // A record written by an older build still carries a request format.
      parameterFormat: 'standard'
    } as never
  }
  await service.setCapabilities(['acme::veo'], { videoProtocol: 'dashscope' })
  expect(providers.acme.models?.[0].video).toMatchObject({
    t2v: true,
    i2v: true,
    protocol: 'dashscope'
  })
  expect(meta.models['acme::veo']?.capabilities?.video).toEqual({ t2v: true, i2v: true })
  expect(meta.models['acme::veo']?.media).toMatchObject({
    protocol: 'dashscope',
    generationDefaults: { duration: 8 }
  })
  // The protocol now decides the request shape, so the stale key is dropped.
  expect(meta.models['acme::veo']?.media).not.toHaveProperty('parameterFormat')
})

it('batches a media timeout and keeps it when video is cleared', async () => {
  const providers: Record<string, PiProviderConfig> = {
    acme: {
      api: 'openai-completions',
      baseUrl: 'https://api.acme.test/v1',
      models: [{ id: 'veo' }]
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
    patchModels: async (
      update: (current: { providers: Record<string, PiProviderConfig> }) => {
        providers: Record<string, PiProviderConfig>
      }
    ) => {
      const next = update({ providers })
      for (const key of Object.keys(providers)) delete providers[key]
      Object.assign(providers, next.providers)
    }
  }
  const service = new ModelService(config as never, {
    read: async () => meta,
    mutate: async ({ apply }: { apply: (current: AppMetadata) => AppMetadata }) =>
      (meta = apply(meta))
  } as never)

  await expect(service.setCapabilities(['acme::veo'], { timeoutMs: 100 })).rejects.toThrow(
    'Invalid capability patch'
  )

  await service.setCapabilities(['acme::veo'], {
    video: { t2v: true, i2v: false },
    videoProtocol: 'openai-videos',
    timeoutMs: 240_000
  })
  expect(meta.models['acme::veo']).toMatchObject({
    capabilities: { video: { t2v: true, i2v: false } },
    media: { protocol: 'openai-videos', timeoutMs: 240_000 }
  })

  // One paid-request timeout covers image models too, so dropping the video
  // routing must not take it with it.
  await service.setCapabilities(['acme::veo'], { image: true, video: null })
  expect(meta.models['acme::veo']?.capabilities?.video).toBeUndefined()
  expect(meta.models['acme::veo']?.media).toEqual({ timeoutMs: 240_000 })
  // Clearing the capability drops the model's video flags, and the timeout it
  // shares with image models stays in the models.json block.
  expect(providers.acme.models?.[0].video).toEqual({ timeoutMs: 240_000 })

  // Null restores the default (no stored value at all).
  await service.setCapabilities(['acme::veo'], { timeoutMs: null })
  expect(meta.models['acme::veo']?.media).toBeUndefined()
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
        media: { protocol: 'google' }
      },
      form()
    )
    expect(merged.capabilities).toMatchObject({
      image: true,
      audio: true,
      video: { t2v: true, i2v: false }
    })
    expect(merged.media).toEqual({ protocol: 'google' })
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

it('writes the video configuration onto the model entry in models.json', async () => {
  const providers: Record<string, PiProviderConfig> = {
    relay: {
      api: 'openai-completions',
      baseUrl: 'https://relay.test/v1',
      models: [{ id: 'manxue-2.5', name: 'manxue-2.5', input: ['text'] }]
    }
  }
  const config = {
    read: async () => ({ models: { providers }, settings: {} }),
    getActiveModel: async () => ({ providerKey: null, modelId: null }),
    patchProvider: async (
      key: string,
      update: (current: PiProviderConfig) => PiProviderConfig
    ) => {
      providers[key] = update(providers[key])
    },
    patchModels: async (
      update: (current: { providers: Record<string, PiProviderConfig> }) => {
        providers: Record<string, PiProviderConfig>
      }
    ) => {
      const next = update({ providers })
      for (const key of Object.keys(providers)) delete providers[key]
      Object.assign(providers, next.providers)
    }
  }
  let meta = {
    providers: {},
    models: {},
    capabilities: {},
    builtinSkills: { schemaVersion: 1, installed: {} }
  } as AppMetadata
  const service = new ModelService(config as never, {
    read: async () => meta,
    write: async (next: AppMetadata) => {
      meta = next
    }
  } as never)

  await service.update('relay::manxue-2.5', {
    providerId: 'relay',
    modelId: 'manxue-2.5',
    displayName: 'manxue-2.5',
    protocol: 'openai-completions',
    enabled: true,
    reasoning: false,
    vision: false,
    tools: false,
    streaming: false,
    contextWindow: null,
    maxOutputTokens: null,
    media: {
      video: { t2v: false, i2v: true },
      protocol: 'openai-videos',
      openaiReference: 'json',
      maxPromptLength: 1200,
      generationDefaults: { duration: 30, aspectRatio: '16:9' },
      constraints: {
        duration: { values: [30] },
        aspectRatio: { values: ['16:9', '9:16'] }
      }
    }
  })

  // The block is self-describing, so Pi and a hand edit read the same fields.
  expect(providers.relay.models?.[0]).toMatchObject({
    video: {
      t2v: false,
      i2v: true,
      protocol: 'openai-videos',
      openaiReference: 'json',
      maxPromptLength: 1200,
      generationDefaults: { duration: 30, aspectRatio: '16:9' },
      constraints: {
        duration: { values: [30] },
        aspectRatio: { values: ['16:9', '9:16'] }
      }
    }
  })

  // What the model list hands back is read from the same block.
  const listed = await service.list()
  expect(listed.find((model) => model.modelId === 'manxue-2.5')?.video).toMatchObject({
    t2v: false,
    i2v: true,
    constraints: { duration: { values: [30] } }
  })
})
