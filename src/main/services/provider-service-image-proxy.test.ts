// @vitest-environment node
import { once } from 'node:events'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it, vi } from 'vitest'
import type { ProviderMeta } from './metadata-store'
import { ProviderService } from './provider-service'
import { IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'

vi.mock('../environment/command-resolver', () => ({
  resolveLoginShellProxyEnvironment: vi.fn()
}))

const electron = vi.hoisted(() => ({
  resolveProxy: vi.fn<(url: string) => Promise<string>>(),
  fromPartition: vi.fn<
    (
      name: string,
      options: { cache: boolean }
    ) => {
      setProxy: (settings: Electron.ProxyConfig) => Promise<void>
      fetch: typeof fetch
    }
  >()
}))
vi.mock('electron', () => ({
  app: {},
  safeStorage: { isEncryptionAvailable: vi.fn(() => false) },
  session: {
    defaultSession: { resolveProxy: electron.resolveProxy },
    fromPartition: electron.fromPartition
  }
}))

const SVG_FIXTURE = '<svg width="10" height="10"><rect width="10" height="10" fill="#123456"/></svg>'
let imagePayload: unknown = { data: [{ b64_json: 'iVBORw==' }] }

function imageHandler(seen: string[]): RequestListener {
  return (request, response) => {
    seen.push(`${request.method} ${request.url}`)
    request.resume()
    const url = request.url ?? ''
    if (url.includes('/chat/completions')) {
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ choices: [{ message: { content: SVG_FIXTURE } }] }))
      return
    }
    if (url.startsWith('/cdn/')) {
      response.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from('iVBORw==', 'base64'))
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(imagePayload))
  }
}

async function listen(server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

function close(server: ReturnType<typeof createServer>) {
  return new Promise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}

function imageProxyService(
  originBase: string,
  advanced: ProviderMeta['advanced'],
  timeout?: number | null
) {
  const config = {
    read: vi.fn(async () => ({
      models: {
        providers: {
          stepfun: {
            api: 'openai-completions',
            baseUrl: originBase,
            authHeader: true,
            models: [
              { id: 'gpt-image-2', name: 'GPT Image 2' },
              { id: 'step-3.7-flash', name: 'Step 3.7 Flash' }
            ]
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
      providers: { stepfun: { enabled: true, advanced, timeout } },
      models: {},
      capabilities: {},
      builtinSkills: { schemaVersion: 1, installed: {} }
    }))
  }
  return new ProviderService(config as never, metadata as never)
}

function partitionRoutesTo(proxyOrigin: string, modes: Electron.ProxyConfig[]) {
  electron.fromPartition.mockImplementation(() => {
    let proxyRules: string | undefined
    return {
      setProxy: async (settings: Electron.ProxyConfig) => {
        modes.push(settings)
        proxyRules = settings.proxyRules
      },
      fetch: (input, init) => {
        if (!proxyRules) return fetch(input, init)
        const target = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        )
        return fetch(new URL(proxyOrigin + target.pathname + target.search), init)
      }
    }
  })
}

async function exerciseImageRoutes(service: ProviderService, originBase: string) {
  imagePayload = { data: [{ b64_json: 'iVBORw==' }] }
  const generated = await service.invokeImageModel({
    providerKey: 'stepfun',
    modelId: 'gpt-image-2',
    prompt: 'a cat'
  })
  expect(generated).toMatchObject({ mimeType: 'image/png' })

  imagePayload = { data: [{ url: `${originBase}/cdn/generated.png` }] }
  const downloaded = await service.invokeImageModel({
    providerKey: 'stepfun',
    modelId: 'gpt-image-2',
    prompt: 'a cat'
  })
  expect(downloaded).toMatchObject({ mimeType: 'image/png' })

  imagePayload = { data: [{ b64_json: 'iVBORw==' }] }
  const drawn = await service.invokeImageModel({
    providerKey: 'stepfun',
    modelId: 'step-3.7-flash',
    mode: 'svg',
    size: '864x1536',
    prompt: 'ink landscape'
  })
  expect(drawn).toMatchObject({ mimeType: 'image/svg+xml' })
}

const REQUESTS = [
  'POST /v1/images/generations',
  'POST /v1/images/generations',
  'GET /cdn/generated.png',
  'POST /v1/chat/completions'
]

it('routes generation, chat drawing and result downloads through a custom proxy', async () => {
  const originSeen: string[] = []
  const proxySeen: string[] = []
  const origin = createServer(imageHandler(originSeen))
  const proxy = createServer(imageHandler(proxySeen))
  const originBase = await listen(origin)
  const proxyOrigin = await listen(proxy)
  const modes: Electron.ProxyConfig[] = []
  partitionRoutesTo(proxyOrigin, modes)
  const service = imageProxyService(`${originBase}/v1`, {
    proxy: { mode: 'custom', url: 'http://127.0.0.1:7890' }
  })
  try {
    await exerciseImageRoutes(service, originBase)
    expect(modes).toEqual([
      {
        mode: 'fixed_servers',
        proxyRules: 'http://127.0.0.1:7890',
        proxyBypassRules: '<-loopback>'
      }
    ])
    expect(proxySeen).toEqual(REQUESTS)
    expect(originSeen).toEqual([])
  } finally {
    await Promise.all([close(origin), close(proxy)])
  }
})

it('keeps generation, chat drawing and result downloads direct when the provider pins direct', async () => {
  const originSeen: string[] = []
  const proxySeen: string[] = []
  const origin = createServer(imageHandler(originSeen))
  const proxy = createServer(imageHandler(proxySeen))
  const originBase = await listen(origin)
  const proxyOrigin = await listen(proxy)
  const modes: Electron.ProxyConfig[] = []
  partitionRoutesTo(proxyOrigin, modes)
  const service = imageProxyService(`${originBase}/v1`, { proxy: { mode: 'direct' } })
  try {
    await exerciseImageRoutes(service, originBase)
    expect(modes).toEqual([{ mode: 'direct' }])
    expect(originSeen).toEqual(REQUESTS)
    expect(proxySeen).toEqual([])
  } finally {
    await Promise.all([close(origin), close(proxy)])
  }
})

it('resolves the system proxy for generation, chat drawing and result downloads', async () => {
  const originSeen: string[] = []
  const proxySeen: string[] = []
  const origin = createServer(imageHandler(originSeen))
  const proxy = createServer(imageHandler(proxySeen))
  const originBase = await listen(origin)
  const proxyOrigin = await listen(proxy)
  const modes: Electron.ProxyConfig[] = []
  partitionRoutesTo(proxyOrigin, modes)
  electron.resolveProxy.mockResolvedValue('PROXY system-proxy.invalid:8080; DIRECT')
  const service = imageProxyService(`${originBase}/v1`, { proxy: { mode: 'system' } })
  try {
    await exerciseImageRoutes(service, originBase)
    expect(modes).toEqual([
      {
        mode: 'fixed_servers',
        proxyRules: 'http://system-proxy.invalid:8080',
        proxyBypassRules: '<-loopback>'
      }
    ])
    expect(proxySeen).toEqual(REQUESTS)
    expect(originSeen).toEqual([])
  } finally {
    await Promise.all([close(origin), close(proxy)])
  }
})

it('reports a timeout instead of a proxy error when the proxy session is still initializing', async () => {
  const originSeen: string[] = []
  const origin = createServer(imageHandler(originSeen))
  const originBase = await listen(origin)
  electron.fromPartition.mockImplementation(() => ({
    setProxy: () => new Promise<void>(() => {}),
    fetch: () => {
      throw new Error('fetch must not run while setProxy is pending')
    }
  }))
  const service = imageProxyService(
    `${originBase}/v1`,
    { proxy: { mode: 'custom', url: 'http://127.0.0.1:7891' } },
    1
  )
  try {
    await expect(
      service.invokeImageModel({
        providerKey: 'stepfun',
        modelId: 'gpt-image-2',
        prompt: 'a cat'
      })
    ).rejects.toMatchObject({ details: { imageError: IMAGE_ERROR_CODES.timeout } })
    expect(originSeen).toEqual([])
  } finally {
    await close(origin)
  }
})
