import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProviderService } from './provider-service'
import type { PiModelsConfig, PiProviderConfig, PiSettingsConfig } from '@shared/types/pi'
import { managedProviderApiKey, secretStore } from '../security/secret-store'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({
  app: {},
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => false)
  }
}))

const piProvider = {
  api: 'openai-completions' as const,
  models: []
}

it('rejects creation when the key was taken before the config write', async () => {
  const existing = { ...piProvider, baseUrl: 'https://api.example.test/v1', apiKey: '$FIRST_KEY' }
  const providers: Record<string, PiProviderConfig> = {}
  const config = {
    read: async () => ({ models: { providers } }),
    patchProvider: async (
      key: string,
      update: (current: PiProviderConfig | undefined) => PiProviderConfig
    ) => {
      providers[key] = existing
      providers[key] = update(providers[key])
    }
  }
  const metadata = {
    read: async () => ({ providers: {}, models: {} }),
    update: vi.fn()
  }
  const writeSecret = vi.spyOn(secretStore, 'setProviderSecret').mockResolvedValue(undefined)
  const removeSecret = vi.spyOn(secretStore, 'removeSecret').mockResolvedValue(undefined)
  try {
    const service = new ProviderService(config as never, metadata as never)
    await expect(
      service.create(
        {
          key: 'acme',
          name: 'acme',
          displayName: 'Acme',
          protocol: 'openai-completions',
          baseUrl: 'https://api.example.test/v1',
          apiKey: { kind: 'literal', literal: 'next-fixture-credential' },
          headers: {},
          authHeader: true,
          enabled: true,
          timeout: null
        },
        { overwrite: true }
      )
    ).rejects.toThrow('Provider key already exists: acme')
    expect(providers.acme).toBe(existing)
    expect(metadata.update).not.toHaveBeenCalled()
    expect(writeSecret).toHaveBeenCalledOnce()
    expect(removeSecret).toHaveBeenCalledExactlyOnceWith(writeSecret.mock.calls[0]?.[0], {
      strict: true
    })
  } finally {
    writeSecret.mockRestore()
    removeSecret.mockRestore()
  }
})

it('removes the retired OpenCode connection, its dedicated credentials and catalog', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-retired-provider-'))
  const file = path.join(directory, 'opencode-free.json')
  const id = '36f17357-d813-4e8f-8589-4dc81bc7316d'
  const service = new ProviderService(
    {
      read: async () => ({
        models: {
          providers: {
            'opencode-free': { ...piProvider, baseUrl: 'https://opencode.ai/inference/openai/v1' },
            'opencode-go': { ...piProvider, baseUrl: 'https://opencode.ai/inference/go/openai/v1' },
            'opencode-zen': { ...piProvider, baseUrl: 'https://opencode.ai/inference/v1' },
            custom: { ...piProvider, baseUrl: 'https://opencode.ai/inference/openai/v1' },
            'pi-harness-free': {
              ...piProvider,
              baseUrl: 'http://127.0.0.1:9/v1',
              apiKey: 'internal'
            }
          }
        }
      })
    } as never,
    {} as never
  )
  const removeProvider = vi.spyOn(service, 'delete').mockResolvedValue(undefined)
  const removeSecret = vi.spyOn(secretStore, 'removeSecret').mockResolvedValue(undefined)
  try {
    await fs.writeFile(file, JSON.stringify({ credentials: [{ id }, { id: 'unrelated' }] }))
    await fs.writeFile(`${file}.single-key.bak`, '{}')
    await fs.writeFile(`${file}.v1.bak`, '{}')
    await service.removeRetiredOpenCodeProvider(file)
    expect(removeProvider.mock.calls.map(([key]) => key)).toEqual([
      'opencode-free',
      'opencode-go',
      'opencode-zen'
    ])
    expect(removeProvider.mock.calls.map(([key]) => key)).not.toContain('pi-harness-free')
    expect(removeSecret.mock.calls.map(([slot]) => slot)).toEqual([
      'opencode-free-official',
      `opencode-key-${id}`
    ])
    expect(await fs.readdir(directory)).toEqual([])
  } finally {
    removeProvider.mockRestore()
    removeSecret.mockRestore()
    await fs.rm(directory, { recursive: true, force: true })
  }
})

it('migrates only unchanged application-managed keys and preserves unknown Pi fields', async () => {
  const id = 'prov-managed-12345678'
  const baseUrl = 'https://api.example.test/v1'
  const legacy = 'fixture-old-managed-value'
  const models = {
    providers: {
      managed: { ...piProvider, baseUrl, apiKey: legacy, extraField: 'keep' },
      external: { ...piProvider, baseUrl, apiKey: 'external-value' },
      mismatch: { ...piProvider, baseUrl, apiKey: 'replaced-outside-the-app' }
    }
  }
  const read = vi.spyOn(secretStore, 'getProviderSecret').mockResolvedValue(legacy)
  const bind = vi.spyOn(secretStore, 'setProviderSecret').mockResolvedValue(undefined)
  let migrated: PiModelsConfig | undefined
  const config = {
    read: async () => ({ models }),
    patchModels: vi.fn(async (update: (input: PiModelsConfig) => PiModelsConfig) => {
      migrated = update(models)
    })
  }
  const metadata = {
    read: async () => ({
      providers: { managed: { apiKeyRef: id }, mismatch: { apiKeyRef: 'prov-mismatch-12345678' } }
    })
  }
  try {
    const service = new ProviderService(config as never, metadata as never)
    await service.migrateManagedPlaintextKeys()
    expect(bind).toHaveBeenCalledExactlyOnceWith(id, legacy, baseUrl)
    expect(migrated).toEqual({
      providers: {
        ...models.providers,
        managed: { ...models.providers.managed, apiKey: managedProviderApiKey(id) }
      }
    })
    expect(config.patchModels).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ skipBackup: true })
    )
    await expect(
      service.update('managed', {
        ...models.providers.managed,
        key: 'managed',
        name: 'managed',
        displayName: 'Managed',
        enabled: true,
        protocol: 'openai-completions',
        baseUrl: 'https://another.test/v1',
        apiKey: { kind: 'stored' },
        headers: {},
        authHeader: true,
        timeout: null
      })
    ).rejects.toThrow('Enter a credential for the new endpoint')
    expect(config.patchModels).toHaveBeenCalledTimes(1)
  } finally {
    read.mockRestore()
    bind.mockRestore()
  }
})

it('marks only recognized quota endpoints when listing providers, without resolving keys', async () => {
  const providers = {
    alias: { ...piProvider, baseUrl: 'https://api.deepseek.com/v1/' },
    deepseek: { ...piProvider, baseUrl: 'https://api.deepseek.com.example.test/v1' },
    local: piProvider
  }
  const config = { read: async () => ({ models: { providers } }) }
  const metadata = { read: async () => ({ providers: {} }) }
  const service = new ProviderService(config as never, metadata as never)
  const keys = vi.spyOn(service, 'readBalanceApiKey')
  expect((await service.list()).map(({ supportsQuota }) => supportsQuota)).toEqual([
    true,
    false,
    false
  ])
  expect(keys).not.toHaveBeenCalled()
})

describe('ProviderService enabled-state invariant', () => {
  it.each([
    {},
    { nvidia: { enabled: true }, stepfun: { enabled: true } },
    { nvidia: { enabled: false }, stepfun: { enabled: false } },
    { nvidia: { enabled: true }, stepfun: { enabled: false } }
  ])('keeps configured providers available with legacy metadata %j', async (providersMeta) => {
    const config = {
      read: vi.fn(async () => ({
        models: { providers: { nvidia: piProvider, stepfun: piProvider } },
        settings: { defaultProvider: 'stepfun' },
        modelsMtime: null,
        settingsMtime: null
      })),
      setActiveModel: vi.fn()
    }
    const metadata = {
      read: vi.fn(async () => ({ providers: providersMeta, models: {} })),
      update: vi.fn()
    }
    const service = new ProviderService(config as never, metadata as never)
    expect(
      (await service.list()).filter((provider) => provider.enabled).map((provider) => provider.key)
    ).toEqual(['nvidia', 'stepfun'])
    expect((await service.setEnabled('nvidia', false)).enabled).toBe(true)
    expect(config.setActiveModel).not.toHaveBeenCalled()
    expect(metadata.update).not.toHaveBeenCalled()
  })
})

describe('ProviderService image models', () => {
  afterEach(() => vi.unstubAllGlobals())

  function imageService(
    chatModels: string[] = [],
    baseUrl = 'https://api.stepfun.com/step_plan/v1',
    providerOverrides: Partial<PiProviderConfig> = {}
  ) {
    const config = {
      read: vi.fn(async () => ({
        models: {
          providers: {
            stepfun: {
              api: 'openai-completions',
              baseUrl,
              authHeader: true,
              models: [
                { id: 'step-image-edit-2', name: 'Step Image Edit 2' },
                ...chatModels.map((id) => ({ id, name: id }))
              ],
              ...providerOverrides
            }
          }
        },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      }))
    }
    const metadata = {
      read: vi.fn(async () => ({
        providers: { stepfun: { enabled: true } },
        models: {},
        capabilities: {},
        builtinSkills: { schemaVersion: 1, installed: {} }
      }))
    }
    return new ProviderService(config as never, metadata as never)
  }

  it('uses the generations endpoint and compatible defaults without a source image or size', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }), { status: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await imageService().invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'step-image-edit-2',
      prompt: 'ink landscape'
    })

    expect(result).toMatchObject({ mimeType: 'image/png', base64: 'iVBORw==' })
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://api.stepfun.com/step_plan/v1/images/generations'
    )
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({
      model: 'step-image-edit-2',
      prompt: 'ink landscape',
      size: '1024x1024',
      response_format: 'b64_json',
      cfg_scale: 1,
      steps: 8,
      seed: 1,
      text_mode: false
    })
  })

  it.each([undefined, 'image/webp', 'application/octet-stream', 'image/png', 'image/png; charset=binary'])(
    'prefers the WebP bytes over the URL response header %s',
    async (contentType) => {
      const bytes = await fs.readFile(path.join(process.cwd(), 'e2e/fixtures/pet-frame.webp'))
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(Response.json({ data: [{ url: 'https://images.example.test/image' }] }))
        .mockResolvedValueOnce(new Response(bytes, {
          headers: contentType ? { 'Content-Type': contentType } : {}
        }))
      vi.stubGlobal('fetch', fetchMock)
      const result = await imageService().invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'ink landscape'
      })
      expect(result).toMatchObject({ mimeType: 'image/webp', base64: bytes.toString('base64') })
    }
  )

  it.each([
    ['89504e470d0a1a0a', 'image/png'],
    ['ffd8ffe0', 'image/jpeg'],
    ['52494646080000005745425056503820', 'image/webp'],
    ['474946383961', 'image/gif'],
    ['00000018667479706d696631000000006d69663161766966', 'image/avif'],
    ['000000146674797061766966000000006d696631', 'image/avif'],
    ['0000000166747970000000000000001c61766973000000006d696631', 'image/avif']
  ])('uses the same image signature for Base64 and URL (%s)', async (hex, mimeType) => {
    const bytes = Buffer.from(hex, 'hex')
    const base64 = bytes.toString('base64')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [{ b64_json: base64 }] }))
      .mockResolvedValueOnce(Response.json({ data: [{ url: 'https://images.example.test/image' }] }))
      .mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': 'image/png' } }))
    vi.stubGlobal('fetch', fetchMock)
    const service = imageService()
    const input = { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'ink landscape' }
    await expect(service.invokeImageModel(input)).resolves.toMatchObject({ mimeType, base64 })
    await expect(service.invokeImageModel(input)).resolves.toMatchObject({ mimeType, base64 })
  })

  it.each([
    '00000014667479706d6966310000000068656963',
    '00000014667479706d6966316176696668656963',
    '00000014667479706d696631000000006865696361766966',
    'ffd80041',
    '524946460400000057454250',
    '6e6f7420616e20696d616765'
  ])('preserves the existing MIME fallback for unrecognized image bytes (%s)', async (hex) => {
    const bytes = Buffer.from(hex, 'hex')
    const base64 = bytes.toString('base64')
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [{ b64_json: base64 }] }))
      .mockResolvedValueOnce(Response.json({ data: [{ url: 'https://images.example.test/image' }] }))
      .mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream; charset=binary' } }))
      .mockResolvedValueOnce(Response.json({ data: [{ url: 'https://images.example.test/image' }] }))
      .mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': 'image/avif; charset=binary' } }))
    )
    const service = imageService()
    const input = { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'ink landscape' }
    await expect(service.invokeImageModel(input)).resolves.toMatchObject({ mimeType: 'image/png', base64 })
    await expect(service.invokeImageModel(input)).resolves.toMatchObject({ mimeType: 'application/octet-stream', base64 })
    await expect(service.invokeImageModel(input)).resolves.toMatchObject({ mimeType: 'image/avif', base64 })
  })

  it('uses multipart image edits when a source image is supplied', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }), { status: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)

    await imageService().invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'step-image-edit-2',
      prompt: 'add clouds',
      size: '1024x1024',
      sourceImage: {
        mimeType: 'image/png',
        base64: 'iVBORw==',
        fileName: 'source.png'
      }
    })

    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://api.stepfun.com/step_plan/v1/images/edits'
    )
    const body = fetchMock.mock.calls[0]![1]?.body as FormData
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('model')).toBe('step-image-edit-2')
    expect(body.get('prompt')).toBe('add clouds')
    expect(body.get('image')).toBeInstanceOf(Blob)
    expect(body.has('mask')).toBe(false)
    expect(body.get('cfg_scale')).toBe('1')
    expect(body.get('steps')).toBe('8')
    expect(body.get('seed')).toBe('1')
    expect(body.get('text_mode')).toBe('false')
  })

  it.each([
    {
      root: 'https://openrouter.ai/api/v1',
      modelId: 'black-forest-labs/flux.2-pro',
      path: '/images',
      reference: {
        input_references: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw==' } }]
      }
    },
    {
      root: 'https://ark.cn-beijing.volces.com/api/v3',
      modelId: 'ep-custom-id',
      path: '/images/generations',
      reference: { image: 'data:image/png;base64,iVBORw==' }
    },
    {
      root: 'https://api.x.ai/v1',
      modelId: 'grok-imagine-image-2.0',
      path: '/images/edits',
      reference: { image: { type: 'image_url', url: 'data:image/png;base64,iVBORw==' } }
    }
  ])('sends an edit to the native image endpoint for $root', async ({ root, modelId, path, reference }) => {
    const fetchMock = vi.fn(async (_url: URL, _init?: RequestInit) =>
      Response.json({ data: [{ b64_json: 'iVBORw==' }] })
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await imageService([], root).invokeImageModel({
      providerKey: 'stepfun',
      modelId,
      prompt: '1. Rectangular area at the top left: add a cloud',
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'source.png' }
    })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(root + path)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      model: modelId,
      prompt: '1. Rectangular area at the top left: add a cloud',
      ...reference
    })
    expect(result).toMatchObject({ mimeType: 'image/png', base64: 'iVBORw==' })
  })

  it('reads a Gemini image from inline content and skips thought images', async () => {
    const fetchMock = vi.fn(async (_url: URL, _init?: RequestInit) =>
      Response.json({ candidates: [{ content: { parts: [
        { text: 'Here is the brighter image.' },
        { thought: true, inlineData: { mimeType: 'image/png', data: 'aWdub3Jl' } },
        { inlineData: { mimeType: 'image/png', data: 'iVBORw==' } }
      ] } }] })
    )
    vi.stubGlobal('fetch', fetchMock)
    const root = 'https://generativelanguage.googleapis.com/v1beta'
    const result = await imageService([], root + '/openai').invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'models/gemini-nano-banana-3',
      prompt: 'Brighten this image',
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'source.png' }
    })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(root + '/models/gemini-nano-banana-3:generateContent')
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      contents: [{ role: 'user', parts: [
        { text: 'Brighten this image' },
        { inlineData: { mimeType: 'image/png', data: 'iVBORw==' } }
      ] }],
      generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
    })
    expect(result).toMatchObject({ mimeType: 'image/png', base64: 'iVBORw==' })
  })

  it('uses the configured DashScope origin to edit and decodes the signed image response', async () => {
    const imageUrl = 'https://images.fixture.invalid/poster.png?signature=fixture'
    const fetchMock = vi.fn(async (_url: URL, _init?: RequestInit) =>
      new Response(Uint8Array.of(137, 80, 78, 71), {
        headers: { 'Content-Type': 'image/png' }
      })
    ).mockResolvedValueOnce(Response.json({
      output: { choices: [{ message: { content: [{ text: 'Done' }, { image: imageUrl }] } }] }
    }))
    vi.stubGlobal('fetch', fetchMock)
    const root = 'https://dashscope.aliyuncs.com'
    const result = await imageService([], root + '/compatible-mode/v1').invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'qwen-image-3.0',
      prompt: 'Brighten this image',
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'source.png' }
    })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      root + '/api/v1/services/aigc/multimodal-generation/generation'
    )
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'qwen-image-3.0',
      input: { messages: [{ role: 'user', content: [
        { image: 'data:image/png;base64,iVBORw==' },
        { text: 'Brighten this image' }
      ] }] }
    })
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(imageUrl)
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toBeUndefined()
    expect(result).toMatchObject({ mimeType: 'image/png', base64: 'iVBORw==' })
  })

  it('uses GPT Image generation and edit parameters with automatic base64 responses', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }))
    )
    vi.stubGlobal('fetch', fetchMock)
    const service = imageService([], 'https://api.openai.com/v1')
    const request = {
      providerKey: 'stepfun',
      modelId: 'gpt-image-2-2026-04-21',
      prompt: 'Draw a coastal landscape',
      size: '1536x1024',
      quality: 'high'
    }
    await service.invokeImageModel(request)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.openai.com/v1/images/generations'
    )
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: request.modelId,
      prompt: request.prompt,
      size: request.size,
      quality: request.quality
    })
    await service.invokeImageModel({
      ...request,
      size: '1024x1536',
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'coast.png' }
    })
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://api.openai.com/v1/images/edits')
    const fields = fetchMock.mock.calls[1]?.[1]?.body as FormData
    expect(fields.get('size')).toBe('1024x1536')
    expect(fields.get('quality')).toBe('high')
    expect(fields.get('image')).toBeInstanceOf(Blob)
    expect(fields.has('response_format')).toBe(false)
  })

  it('sends a GPT Image edit mask with the source image', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }))
    )
    vi.stubGlobal('fetch', fetchMock)
    await imageService([], 'https://api.openai.com/v1').invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'gpt-image-2-2026-04-21',
      prompt: 'Replace the lamp',
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'room.png' },
      maskImage: { mimeType: 'image/png', base64: 'iVBORw0=' }
    })
    const fields = fetchMock.mock.calls[0]?.[1]?.body as FormData
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.openai.com/v1/images/edits')
    const mask = fields.get('mask') as File
    expect(mask).toBeInstanceOf(Blob)
    expect(mask.type).toBe('image/png')
    expect(mask.name).toBe('mask.png')
  })

  it('rejects edit masks without a source image or for models without mask support', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)
    const mask = { mimeType: 'image/png' as const, base64: 'iVBORw0=' }
    await expect(
      imageService([], 'https://api.openai.com/v1').invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'gpt-image-2-2026-04-21',
        prompt: 'Replace the lamp',
        maskImage: mask
      })
    ).rejects.toThrow('Invalid image model request')
    await expect(
      imageService().invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'Replace the lamp',
        sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'room.png' },
        maskImage: mask
      })
    ).rejects.toThrow('This image model does not support edit masks')
    await expect(
      imageService([], 'https://api.openai.com/v1').invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'gpt-image-2-2026-04-21',
        prompt: 'Replace the lamp',
        sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'room.png' },
        maskImage: { mimeType: 'image/jpeg', base64: 'iVBORw0=' }
      })
    ).rejects.toThrow('Invalid image model request')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends a configured ChatGPT account image model through the OpenAI images API', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }))
    )
    vi.stubGlobal('fetch', fetchMock)
    const service = imageService([], 'https://api.openai.com/v1')
    const providerKey = 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a'
    service.useImageAccountToken(async (key, modelId) => {
      expect(key).toBe(providerKey)
      expect(modelId).toBe('gpt-image-2')
      return 'account-token'
    })
    await service.invokeImageModel({
      providerKey,
      modelId: 'gpt-image-2',
      prompt: 'a red square',
      quality: 'auto'
    })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.openai.com/v1/images/generations'
    )
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer account-token')
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'gpt-image-2',
      prompt: 'a red square',
      quality: 'auto'
    })

    service.useImageAccountToken(async () => null)
    await expect(
      service.invokeImageModel({
        providerKey,
        modelId: 'gpt-image-2',
        prompt: 'a red square'
      })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('rejects ChatGPT subscription chat models before calling the image tool', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const service = imageService([], 'https://api.openai.com/v1')
    service.useImageAccountToken(async () => 'account-token')
    await expect(
      service.invokeImageModel({
        providerKey: 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a',
        modelId: 'gpt-6.1-sol',
        prompt: 'a red square'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects unrecognized image sizes before contacting the provider', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      imageService().invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'Paint a landscape',
        size: '0x0'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects quality levels outside the image API contract', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      imageService([], 'https://api.openai.com/v1').invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'gpt-image-2',
        prompt: 'Paint a landscape',
        size: '1024x1024',
        quality: 'invalid'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('retries temporary image engine failures and re-creates the request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'The engine is currently overloaded' } }), {
          status: 503,
          headers: { 'Retry-After': '0' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'The engine is currently overloaded' } }), {
          status: 503,
          headers: { 'Retry-After': '0' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] }), { status: 200 })
      )
    vi.stubGlobal('fetch', fetchMock)

    const result = await imageService().invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'step-image-edit-2',
      prompt: 'ink landscape',
      size: '1024x1024'
    })

    expect(result).toMatchObject({ mimeType: 'image/png', base64: 'iVBORw==' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not retry quota exhaustion responses', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 'AccountQuotaExceeded', message: 'You have exceeded the usage quota' }
          }),
          { status: 429 }
        )
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      imageService().invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'ink landscape',
        size: '1024x1024'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports a recoverable error after temporary failures exhaust all attempts', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: 'The engine is currently overloaded' } }), {
          status: 503,
          headers: { 'Retry-After': '0' }
        })
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      imageService().invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'ink landscape',
        size: '1024x1024'
      })
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      recoverable: true,
      message:
        'Image request failed after 4 attempts (HTTP 503): The engine is currently overloaded'
    })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('never substitutes a chat drawing for a failed image request', async () => {
    const fetchMock = vi.fn(async (_url: URL) =>
      Response.json(
        { error: { message: 'The engine is currently overloaded' } },
        {
          status: 503,
          headers: { 'Retry-After': '0' }
        }
      )
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      imageService(['step-5-preview', 'step-3.7-flash']).invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'ink landscape'
      })
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR', details: { status: 503 } })
    expect(fetchMock.mock.calls.map(([url]) => url.pathname)).toEqual(
      Array(4).fill('/step_plan/v1/images/generations')
    )
  })

  it.each([
    ['length', '<svg><rect/></svg>', 'truncated'],
    ['stop', '<svg><rect/>', 'truncated'],
    ['stop', 'I cannot draw this', 'invalidSvg'],
    ['stop', '<svg><script/></svg>', 'invalidSvg'],
    ['content_filter', '', 'filtered']
  ])('rejects unusable SVG responses (%s, %s)', async (finish_reason, content, imageError) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          choices: [{ finish_reason, message: { content } }]
        })
      )
    )
    await expect(
      imageService(['step-5-preview']).invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'step-5-preview',
        mode: 'svg',
        prompt: 'sky'
      })
    ).rejects.toMatchObject({ details: { imageError } })
  })

  it.each([
    {
      code: 'longPrompt',
      service: () => imageService(),
      request: {
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'x'.repeat(8_001)
      },
      respond: () => Response.json({})
    },
    {
      code: 'wrongMode',
      service: () => imageService(),
      request: {
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        mode: 'svg' as const,
        prompt: 'sky'
      },
      respond: () => Response.json({})
    },
    {
      code: 'noEdit',
      service: () => imageService(),
      request: {
        providerKey: 'stepfun',
        modelId: 'dall-e-3',
        prompt: 'a cat',
        sourceImage: {
          mimeType: 'image/png' as const,
          base64: 'iVBORw==',
          fileName: 'cat.png'
        }
      },
      respond: () => Response.json({})
    },
    {
      code: 'size',
      service: () => imageService(),
      request: {
        providerKey: 'stepfun',
        modelId: 'gpt-image-1.5',
        prompt: 'a cat',
        size: '2160x3840' as const
      },
      respond: () => Response.json({})
    },
    {
      code: 'missingKey',
      service: () => imageService([], undefined, { apiKey: '$PI_TEST_MISSING_KEY' }),
      request: { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'a cat' },
      respond: () => Response.json({})
    },
    {
      code: 'provider',
      service: () => imageService(),
      request: { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'a cat' },
      respond: () => new Response('upstream exploded', { status: 400 })
    },
    {
      code: 'noImage',
      service: () => imageService(),
      request: { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'a cat' },
      respond: () => Response.json({})
    },
    {
      code: 'tooLarge',
      service: () => imageService(['step-3.7-flash'], 'https://chat.test/v1'),
      request: {
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'a cat',
        promptModel: { providerKey: 'stepfun', modelId: 'step-3.7-flash' }
      },
      respond: () => new Response('x'.repeat(2_000_001))
    },
    {
      code: 'timeout',
      service: () => imageService(),
      request: { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'a cat' },
      respond: () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    },
    {
      code: 'connection',
      service: () => imageService(),
      request: { providerKey: 'stepfun', modelId: 'step-image-edit-2', prompt: 'a cat' },
      respond: () => Promise.reject(new TypeError('fetch failed'))
    },
    {
      code: 'svgFailed',
      service: () => imageService(['step-3.7-flash']),
      request: {
        providerKey: 'stepfun',
        modelId: 'step-3.7-flash',
        mode: 'svg' as const,
        prompt: 'sky'
      },
      respond: () => Promise.reject(new TypeError('fetch failed'))
    },
    {
      code: 'optimizeFailed',
      service: () => imageService(['step-3.7-flash'], 'https://chat.test/v1'),
      request: {
        providerKey: 'stepfun',
        modelId: 'step-image-edit-2',
        prompt: 'a cat',
        promptModel: { providerKey: 'stepfun', modelId: 'step-3.7-flash' }
      },
      respond: () =>
        Response.json({ choices: [{ finish_reason: 'length', message: { content: 'x' } }] })
    }
  ])('reports details.imageError for $code', async ({ code, service, request, respond }) => {
    vi.stubGlobal('fetch', vi.fn(respond))
    await expect(service().invokeImageModel(request)).rejects.toMatchObject({
      details: { imageError: code }
    })
  })

  it('requires explicit SVG mode, a matching model, and a configured text-only optimizer', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const service = imageService(['step-3.7-flash'])
    const request = { providerKey: 'stepfun', modelId: 'step-3.7-flash', prompt: 'a cat' }
    const promptModel = { providerKey: 'stepfun', modelId: 'unknown' }
    for (const input of [
      request,
      { ...request, mode: 'invalid' },
      { ...request, mode: 'svg', modelId: 'gpt-image-2' },
      { ...request, mode: 'svg', promptModel },
      { ...request, modelId: 'gpt-image-2', promptModel },
      {
        ...request,
        modelId: 'gpt-image-2',
        promptModel: { ...promptModel, baseUrl: 'https://invalid.test' }
      },
      {
        ...request,
        modelId: 'gpt-image-2',
        promptModel: { ...promptModel, modelId: request.modelId },
        sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'sky.png' }
      },
      {
        ...request,
        modelId: 'dall-e-3',
        sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'sky.png' }
      },
      { ...request, modelId: 'gpt-image-1.5', size: '2160x3840' }
    ]) {
      await expect(service.invokeImageModel(input)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR'
      })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('resolves imported credentials within Main without mixing the two provider keys', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Soft light' } }] }))
      .mockResolvedValueOnce(Response.json({ data: [{ b64_json: 'iVBORw==' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const providers = {
      stepfun: {
        apiKey: 'fixture-chat',
        baseUrl: 'https://chat.test/v1',
        models: [{ id: 'step-3.7-flash' }]
      },
      art: {
        apiKey: 'fixture-art',
        baseUrl: 'https://art.test/v1',
        models: [{ id: 'gpt-image-2' }]
      }
    }
    const service = new ProviderService(
      { read: async () => ({ models: { providers } }) } as never,
      { read: async () => ({ providers: {} }) } as never
    )
    await service.invokeImageModel({
      providerKey: 'art',
      modelId: 'gpt-image-2',
      prompt: 'portrait',
      promptModel: { providerKey: 'stepfun', modelId: 'step-3.7-flash' }
    })
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url.hostname, init.headers.Authorization])
    ).toEqual([
      ['chat.test', 'Bearer fixture-chat'],
      ['art.test', 'Bearer fixture-art']
    ])
  })

  it('uses only final text to enhance the prompt before calling the selected image endpoint', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: 'Golden hour light', reasoning: '<svg></svg>' } }]
        })
      )
      .mockResolvedValueOnce(Response.json({ data: [{ b64_json: 'iVBORw==' }] }))
    vi.stubGlobal('fetch', fetchMock)
    await imageService(['step-3.7-flash']).invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'gpt-image-2',
      prompt: 'portrait',
      promptModel: { providerKey: 'stepfun', modelId: 'step-3.7-flash' },
      size: '2160x3840'
    })
    expect(fetchMock.mock.calls.map(([url]) => url.pathname)).toEqual([
      '/step_plan/v1/chat/completions',
      '/step_plan/v1/images/generations'
    ])
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toMatchObject({
      model: 'step-3.7-flash',
      messages: [{ role: 'system' }, { role: 'user', content: 'portrait' }]
    })
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({
      model: 'gpt-image-2',
      size: '2160x3840',
      prompt: 'portrait\n\nGolden hour light'
    })
  })

  it('does not start image generation after the optimizer was cancelled', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn(async () => {
      controller.abort()
      return Response.json({ choices: [{ message: { content: 'Sky' } }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      imageService(['step-3.7-flash']).invokeImageModel(
        {
          providerKey: 'stepfun',
          modelId: 'gpt-image-2',
          prompt: 'a cat',
          promptModel: { providerKey: 'stepfun', modelId: 'step-3.7-flash' }
        },
        controller.signal
      )
    ).rejects.toMatchObject({ details: { cancelled: true } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['https://ark.cn-beijing.volces.com/api/v3', 'doubao-seedream-4-5', { size: '2160x3840' }],
    [
      'https://generativelanguage.googleapis.com/v1beta',
      'gemini-3-pro-image-preview',
      { generationConfig: { imageConfig: { aspectRatio: '9:16', imageSize: '4K' } } }
    ],
    [
      'https://api.openai.com/v1',
      'gpt-6.2-sol',
      { tools: [{ type: 'image_generation', quality: 'high', size: '1024x1536' }] }
    ]
  ] as const)('maps size controls to %s', async (url, modelId, expected) => {
    const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) =>
      Response.json({
        data: [{ b64_json: 'iVBORw==' }],
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw==' } }] } }
        ],
        output: [{ type: 'image_generation_call', result: 'iVBORw==' }]
      })
    )
    vi.stubGlobal('fetch', fetchMock)
    await imageService([], url).invokeImageModel({
      providerKey: 'stepfun',
      modelId,
      prompt: 'a cat',
      ...(modelId.startsWith('gpt')
        ? { size: '1024x1536', quality: 'high' }
        : { size: '2160x3840' })
    })
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toMatchObject(expected)
  })

  it('sends text for Step chat image generation and includes the source for editing', async () => {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '<svg width="10" height="10"><rect width="10" height="10" fill="#123456"/></svg>'
                }
              }
            ]
          }),
          { status: 200 }
        )
    )
    vi.stubGlobal('fetch', fetchMock)

    const service = imageService(['step-3.7-flash'])
    const request = {
      providerKey: 'stepfun',
      modelId: 'step-3.7-flash',
      mode: 'svg',
      size: '864x1536',
      prompt: 'ink landscape'
    }
    const result = await service.invokeImageModel(request)

    expect(result.mimeType).toBe('image/svg+xml')
    expect(Buffer.from(result.base64, 'base64').toString()).toContain('viewBox="0 0 864 1536"')
    expect(result.fallbackModelId).toBe('step-3.7-flash')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://api.stepfun.com/step_plan/v1/chat/completions'
    )
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({
      model: 'step-3.7-flash',
      messages: [
        { role: 'system' },
        { role: 'user', content: expect.stringContaining(request.prompt) }
      ]
    })

    const edit = '1. Spot at the bottom right: Add a sailboat'
    await service.invokeImageModel({
      ...request,
      prompt: edit,
      sourceImage: { mimeType: 'image/png', base64: 'iVBORw==', fileName: 'coast.png' }
    })
    const message = JSON.parse(String(fetchMock.mock.calls[1]![1]?.body)).messages[1]
    expect(message).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: expect.stringContaining(edit) },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw==' } }
      ]
    })
  })

  it('stops before calling the model when image generation is already cancelled', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const cancellation = new AbortController()
    cancellation.abort()

    await expect(
      imageService(['step-3.7-flash']).invokeImageModel(
        {
          providerKey: 'stepfun',
          modelId: 'step-3.7-flash',
          prompt: 'ink landscape'
        },
        cancellation.signal
      )
    ).rejects.toMatchObject({ details: { cancelled: true } })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends an OpenAI mainline image model through the image generation tool', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [{ type: 'image_generation_call', result: 'iVBORw==', revised_prompt: 'a cat' }]
        }),
        { status: 200 }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await imageService([], 'https://api.openai.com/v1').invokeImageModel({
      providerKey: 'stepfun',
      modelId: 'gpt-6.2-sol',
      prompt: 'a cat'
    })

    expect(result).toMatchObject({ mimeType: 'image/png', revisedPrompt: 'a cat' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://api.openai.com/v1/responses')
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      model: 'gpt-6.2-sol',
      input: 'a cat',
      tools: [{ type: 'image_generation' }],
      tool_choice: { type: 'image_generation' }
    })
  })
})

describe('ProviderService API key reveal', () => {
  it('reveals an imported plaintext key without exposing it through provider profiles', async () => {
    const config = {
      read: vi.fn(async () => ({
        models: {
          providers: {
            imported: {
              api: 'openai-completions',
              baseUrl: 'https://api.example.test/v1',
              apiKey: 'sk-imported-secret',
              models: []
            }
          }
        },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      }))
    }
    const metadata = {
      read: vi.fn(async () => ({
        providers: {},
        models: {},
        capabilities: {},
        builtinSkills: { schemaVersion: 1, installed: {} }
      }))
    }
    const service = new ProviderService(config as never, metadata as never)

    await expect(service.revealApiKey('imported')).resolves.toBe('sk-imported-secret')
    const profile = await service.get('imported')
    expect(profile?.apiKey?.kind).toBe('literal')
    expect(profile?.apiKey?.literal).toBeUndefined()
  })
})

describe('ProviderService deletion state repair', () => {
  it('returns settings to the unconfigured state after deleting the last provider', async () => {
    const providers: Record<string, PiProviderConfig> = {
      deepseek: {
        api: 'openai-completions',
        models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }]
      }
    }
    let settings: PiSettingsConfig = {
      defaultProvider: 'stale-provider',
      defaultModel: 'deepseek-flash',
      theme: 'dark'
    }
    const metadataState = {
      providers: { deepseek: { enabled: true } },
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }
    const config = {
      read: vi.fn(async () => ({
        models: { providers },
        settings,
        modelsMtime: null,
        settingsMtime: null
      })),
      patchProvider: vi.fn(
        async (
          key: string,
          update: (current: PiProviderConfig | undefined) => PiProviderConfig | undefined
        ) => {
          const next = update(providers[key])
          if (next === undefined) delete providers[key]
          else providers[key] = next
        }
      ),
      getActiveModel: vi.fn(async () => ({
        providerKey: settings.defaultProvider ?? null,
        modelId: settings.defaultModel ?? null
      })),
      patchSettings: vi.fn(async (update: (current: typeof settings) => typeof settings) => {
        settings = update(settings)
      })
    }
    const metadata = {
      read: vi.fn(async () => metadataState),
      write: vi.fn(async (next: typeof metadataState) => Object.assign(metadataState, next))
    }
    const service = new ProviderService(config as never, metadata as never)

    await service.delete('deepseek')

    expect(providers).toEqual({})
    expect(settings).toEqual({ theme: 'dark' })
    expect(config.patchSettings).toHaveBeenCalledOnce()
  })
})

describe('ProviderService model discovery', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['openrouter.ai', 'us.openrouter.ai', 'eu.openrouter.ai'])(
    'uses the credential-specific catalog on %s',
    async (host) => {
      const fetchMock = vi.fn(
        async (_url: string | URL) =>
          new Response(JSON.stringify({ data: [{ id: 'allowed/model' }] }))
      )
      vi.stubGlobal('fetch', fetchMock)
      const service = new ProviderService({} as never, {} as never)
      const models = await service.discoverModels({
        protocol: 'openai-completions',
        baseUrl: `https://${host}/api/v1`,
        apiKey: { kind: 'literal', literal: 'fixture-key' },
        headers: {},
        authHeader: true,
        timeout: 5000
      })
      expect(models.map((model) => model.id)).toEqual(['allowed/model'])
      expect(String(fetchMock.mock.calls[0][0])).toBe(`https://${host}/api/v1/models/user`)
    }
  )

  it('fetches and parses an OpenAI-compatible model list with draft credentials', async () => {
    const fetchMock = vi.fn(
      async (_url: string | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'acme-chat',
                name: 'Acme Chat',
                context_length: 262144,
                reasoning: { mandatory: true, supported_efforts: ['none', 'low', 'high', 'max'] },
                top_provider: { max_completion_tokens: 32768 },
                architecture: { input_modalities: ['text', 'image'] }
              },
              {
                id: 'acme-reasoning',
                context_size: -1,
                max_output_tokens: 0.5,
                input_modalities: 'text,image',
                max_output: 8192
              },
              { id: 'acme-chat', name: 'Duplicate' }
            ]
          }),
          { status: 200 }
        )
    )
    vi.stubGlobal('fetch', fetchMock)
    const service = new ProviderService({} as never, {} as never)

    const models = await service.discoverModels({
      existingProviderKey: null,
      protocol: 'openai-completions',
      baseUrl: 'https://api.acme.test/v1',
      apiKey: { kind: 'literal', literal: 'secret-value' },
      headers: { 'X-Org': 'team' },
      authHeader: true,
      timeout: 5_000
    })

    expect(models).toEqual([
      {
        id: 'acme-chat',
        name: 'Acme Chat',
        input: ['text', 'image'],
        contextWindow: 262144,
        maxOutputTokens: 32768,
        thinkingLevels: {
          off: null,
          minimal: null,
          low: 'low',
          medium: null,
          high: 'high',
          xhigh: null,
          max: 'max'
        }
      },
      {
        id: 'acme-reasoning',
        name: 'acme-reasoning',
        input: ['text', 'image'],
        maxOutputTokens: 8192
      }
    ])
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe('https://api.acme.test/v1/models')
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer secret-value',
      'X-Org': 'team'
    })
  })

  it('follows Google model-list pagination and normalizes model ids', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                inputTokenLimit: 1000000,
                outputTokenLimit: 65536
              }
            ],
            nextPageToken: 'next-page'
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), {
          status: 200
        })
      )
    vi.stubGlobal('fetch', fetchMock)
    const service = new ProviderService({} as never, {} as never)

    const models = await service.discoverModels({
      protocol: 'google-generative-ai',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: { kind: 'literal', literal: 'google-key' },
      headers: {},
      authHeader: false,
      timeout: null
    })

    expect(models.map((model) => model.id)).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash'])
    expect(models[0]?.maxOutputTokens).toBe(65536)
    expect(models[0]?.contextWindow).toBeUndefined()
    expect(String(fetchMock.mock.calls[1]![0])).toContain('pageToken=next-page')
  })

  it('returns an empty list when the provider exposes no models', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
    )
    const service = new ProviderService({} as never, {} as never)

    await expect(
      service.discoverModels({
        protocol: 'openai-completions',
        baseUrl: 'https://api.empty.test/v1',
        apiKey: null,
        headers: {},
        authHeader: true,
        timeout: null
      })
    ).resolves.toEqual([])
  })

  it('falls back to Volcengine OpenAI-style /v3/models when Anthropic /v1/models is missing', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const href = String(url)
      if (href.includes('/api/plan/v1/models') || href.endsWith('/api/plan/models')) {
        return new Response('{"error":"not found"}', { status: 404 })
      }
      if (href.includes('/api/plan/v3/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'glm-5.3', name: 'GLM 5.3' }] }), {
          status: 200
        })
      }
      return new Response('unexpected', { status: 500 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const service = new ProviderService({} as never, {} as never)

    const models = await service.discoverModels({
      protocol: 'anthropic-messages',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
      apiKey: { kind: 'literal', literal: 'ark-key' },
      headers: {},
      authHeader: false,
      timeout: 5_000
    })

    expect(models).toEqual([{ id: 'glm-5.3', name: 'GLM 5.3' }])
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'https://ark.cn-beijing.volces.com/api/plan/v1/models?limit=100',
      'https://ark.cn-beijing.volces.com/api/plan/models',
      'https://ark.cn-beijing.volces.com/api/plan/v3/models'
    ])
  })

  it('treats a missing Anthropic model catalog as empty instead of failing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"type":"not_found"}', { status: 404 }))
    )
    const service = new ProviderService({} as never, {} as never)

    await expect(
      service.discoverModels({
        protocol: 'anthropic-messages',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
        apiKey: { kind: 'literal', literal: 'ark-key' },
        headers: {},
        authHeader: false,
        timeout: null
      })
    ).resolves.toEqual([])
  })

  it('does not fail Agent Plan discovery when fallback catalog endpoints error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"unauthorized"}', { status: 401 }))
    )
    const service = new ProviderService({} as never, {} as never)

    await expect(
      service.discoverModels({
        protocol: 'anthropic-messages',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
        apiKey: { kind: 'literal', literal: 'ark-key' },
        headers: {},
        authHeader: false,
        timeout: null
      })
    ).resolves.toEqual([])
  })

  it('still fails OpenAI-compatible discovery on HTTP 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('missing', { status: 404 }))
    )
    const service = new ProviderService({} as never, {} as never)

    await expect(
      service.discoverModels({
        protocol: 'openai-completions',
        baseUrl: 'https://api.failure.test/v1',
        apiKey: null,
        headers: {},
        authHeader: true,
        timeout: null
      })
    ).rejects.toThrow(/HTTP 404/)
  })

  it('merges discovered models into a new provider without duplicating ids', async () => {
    const providers: Record<string, PiProviderConfig> = {}
    const metadataState = {
      providers: {},
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }
    const config = {
      read: vi.fn(async () => ({
        models: { providers },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      })),
      patchProvider: vi.fn(
        async (
          key: string,
          update: (current: PiProviderConfig | undefined) => PiProviderConfig
        ) => {
          providers[key] = update(undefined)
        }
      ),
      getActiveModel: vi.fn(async () => ({ providerKey: null, modelId: null })),
      setActiveModel: vi.fn(async () => undefined)
    }
    const metadata = {
      read: vi.fn(async () => metadataState),
      update: vi.fn(async (patch: Partial<typeof metadataState>) =>
        Object.assign(metadataState, patch)
      )
    }
    const service = new ProviderService(config as never, metadata as never)

    const created = await service.create({
      key: 'acme',
      name: 'acme',
      displayName: 'Acme',
      enabled: false,
      protocol: 'openai-completions',
      baseUrl: 'https://api.acme.test/v1',
      apiKey: null,
      headers: {},
      authHeader: true,
      timeout: null,
      defaultModelId: 'acme-chat',
      discoveredModels: [
        { id: 'acme-chat', name: 'Acme Chat' },
        { id: 'acme-chat', name: 'Duplicate' },
        { id: 'acme-reasoning', name: 'Acme Reasoning', contextWindow: 4096 }
      ]
    })

    expect(providers.acme?.models?.map((model) => model.id)).toEqual([
      'acme-chat',
      'acme-reasoning'
    ])
    expect(providers.acme?.models?.every((model) => model.api === undefined)).toBe(true)
    expect(providers.acme?.models).toMatchObject([
      { contextWindow: 128000, maxTokens: 8192 },
      { contextWindow: 4096, maxTokens: 4096 }
    ])
    expect(providers.acme?.models?.every((model) => model.input?.includes('image'))).toBe(false)
    expect(created.name).toBe('acme')
  })

  it('imports discovered models with their preset reasoning and thinking levels', async () => {
    const providers: Record<string, PiProviderConfig> = {}
    const metadataState = {
      providers: {},
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }
    const config = {
      read: async () => ({
        models: { providers },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      }),
      patchProvider: async (
        key: string,
        update: (cur: PiProviderConfig | undefined) => PiProviderConfig
      ) => {
        providers[key] = update(providers[key])
      },
      getActiveModel: vi.fn(async () => ({ providerKey: null, modelId: null })),
      setActiveModel: vi.fn(async () => undefined)
    }
    const metadata = {
      read: vi.fn(async () => metadataState),
      update: vi.fn(async (patch: Partial<typeof metadataState>) =>
        Object.assign(metadataState, patch)
      )
    }
    const service = new ProviderService(config as never, metadata as never)

    await service.create({
      key: 'openai',
      name: 'openai',
      displayName: 'OpenAI',
      enabled: true,
      protocol: 'openai-completions',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: null,
      headers: {},
      authHeader: true,
      timeout: null,
      defaultModelId: null,
      discoveredModels: [
        { id: 'gpt-6.2-sol', name: 'gpt-6.2-sol', maxOutputTokens: 64000 },
        { id: 'gpt-5-2025-08-07', name: 'gpt-5-2025-08-07' },
        { id: 'gpt-4.1', name: 'gpt-4.1' }
      ]
    })

    const imported = Object.fromEntries(
      (providers.openai?.models ?? []).map((model) => [model.id, model])
    )
    expect(imported['gpt-6.2-sol']).toMatchObject({
      contextWindow: 1050000,
      maxTokens: 64000,
      input: ['text', 'image'],
      reasoning: true,
      thinkingLevelMap: { low: 'low', high: 'high', max: 'max' }
    })
    expect(imported['gpt-5-2025-08-07']).toMatchObject({
      reasoning: true,
      thinkingLevelMap: { minimal: 'minimal' }
    })
    expect(imported['gpt-4.1']?.reasoning).toBeUndefined()
    expect(imported['gpt-4.1']?.thinkingLevelMap).toBeUndefined()
  })

  it('initializes a current default model with verified limits and thinking support', async () => {
    const providers: Record<string, PiProviderConfig> = {}
    const metadataState = {
      providers: {},
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }
    const config = {
      read: async () => ({
        models: { providers },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      }),
      patchProvider: async (
        key: string,
        update: (cur: PiProviderConfig | undefined) => PiProviderConfig
      ) => {
        providers[key] = update(providers[key])
      },
      getActiveModel: async () => ({ providerKey: null, modelId: null }),
      setActiveModel: async () => {}
    }
    const metadata = {
      read: async () => metadataState,
      update: async (patch: Partial<typeof metadataState>) => Object.assign(metadataState, patch)
    }
    const service = new ProviderService(config as never, metadata as never)
    await service.create(
      providerForm({
        key: 'openai',
        protocol: 'openai-completions',
        baseUrl: 'https://api.openai.com/v1',
        defaultModelId: 'gpt-6-astra'
      })
    )
    expect(providers.openai.models).toEqual([
      expect.objectContaining({
        id: 'gpt-6-astra',
        contextWindow: 1050000,
        maxTokens: 128000,
        reasoning: true,
        input: ['text', 'image'],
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
    ])
  })
})

function providerForm(overrides: Record<string, unknown> = {}) {
  return {
    key: 'zhipuai',
    name: 'zhipuai',
    displayName: 'ZhipuAI',
    enabled: false,
    protocol: 'anthropic-messages',
    baseUrl: 'https://open.bigmodel.cn/api/anthropic',
    apiKey: null,
    headers: {},
    authHeader: true,
    timeout: null,
    ...overrides
  }
}

describe('ProviderService protocol updates', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rewrites inherited model api when the provider protocol changes', async () => {
    const providers: Record<string, PiProviderConfig> = {
      zhipuai: {
        api: 'openai-completions',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        models: [
          { id: 'chat-a', name: 'chat-a', api: 'openai-completions' },
          { id: 'chat-b', name: 'chat-b', api: 'openai-completions' },
          { id: 'other', name: 'other', api: 'openai-responses' }
        ]
      }
    }
    const metadataState = {
      providers: { zhipuai: { enabled: false } },
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }
    const config = {
      read: vi.fn(async () => ({
        models: { providers },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      })),
      patchProvider: vi.fn(
        async (
          key: string,
          update: (current: PiProviderConfig | undefined) => PiProviderConfig
        ) => {
          providers[key] = update(providers[key])
        }
      )
    }
    const metadata = {
      read: vi.fn(async () => metadataState),
      update: vi.fn(async (patch: Partial<typeof metadataState>) =>
        Object.assign(metadataState, patch)
      ),
      write: vi.fn(async (next: typeof metadataState) => Object.assign(metadataState, next))
    }
    const service = new ProviderService(config as never, metadata as never)

    await service.update('zhipuai', providerForm())

    expect(providers.zhipuai?.api).toBe('anthropic-messages')
    expect(providers.zhipuai?.baseUrl).toBe('https://open.bigmodel.cn/api/anthropic')
    expect(providers.zhipuai?.models?.map((model) => [model.id, model.api])).toEqual([
      ['chat-a', undefined],
      ['chat-b', undefined],
      ['other', 'openai-responses']
    ])
  })

  it('probes with the model api, not the provider api', async () => {
    const fetchMock = vi.fn(
      async (_input: string | URL | Request) => new Response('{"id":"ok"}', { status: 200 })
    )
    vi.stubGlobal('fetch', fetchMock)
    const providers: Record<string, PiProviderConfig> = {
      zhipuai: {
        api: 'anthropic-messages',
        baseUrl: 'https://open.bigmodel.cn/api/anthropic',
        models: [{ id: 'chat-a', name: 'chat-a', api: 'openai-completions' }]
      }
    }
    const config = {
      read: vi.fn(async () => ({
        models: { providers },
        settings: {},
        modelsMtime: null,
        settingsMtime: null
      }))
    }
    const metadata = {
      read: vi.fn(async () => ({
        providers: { zhipuai: { enabled: true } },
        models: {},
        capabilities: {},
        builtinSkills: { schemaVersion: 1, installed: {} }
      }))
    }
    const service = new ProviderService(config as never, metadata as never)

    const result = await service.testConnection({ providerKey: 'zhipuai', modelId: 'chat-a' })

    expect(result.protocol).toBe('openai-completions')
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://open.bigmodel.cn/api/anthropic/chat/completions'
    )
  })
})

it('blocks saved credentials on a changed model catalog origin and redacts echoed draft keys', async () => {
  const config = {
    read: async () => ({
      models: {
        providers: {
          saved: {
            api: 'openai-completions',
            baseUrl: 'https://api.original.test/v1',
            apiKey: 'old-key'
          }
        }
      }
    })
  }
  const metadata = { read: async () => ({ providers: { saved: { apiKeyRef: 'fixture' } } }) }
  const service = new ProviderService(config as never, metadata as never)
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  try {
    const input = {
      existingProviderKey: 'saved',
      protocol: 'openai-completions' as const,
      baseUrl: 'https://api.other.test/v1',
      headers: {},
      authHeader: true,
      timeout: null
    }
    await expect(service.discoverModels({ ...input, apiKey: { kind: 'stored' } })).rejects.toThrow(
      'Enter a credential for the new endpoint'
    )
    expect(fetcher).not.toHaveBeenCalled()
    fetcher.mockResolvedValue(Response.json({ data: [{ id: 'draft-secret' }, { id: 'regular' }] }))
    expect(
      await service.discoverModels({
        ...input,
        apiKey: { kind: 'literal', literal: 'draft-secret' }
      })
    ).toEqual([{ id: 'regular', name: 'regular' }])
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      expect.any(URL),
      expect.objectContaining({ redirect: 'error' })
    )
  } finally {
    vi.unstubAllGlobals()
  }
})
