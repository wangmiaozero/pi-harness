/**
 * ProviderService — CRUD over Pi models.json providers + Pi-Harness metadata.
 */

import type { DiscoveredProviderModel, ProviderProfile } from '@shared/types/domain'
import type { ProviderForm, ProviderModelDiscoveryInput } from '@shared/schemas/domain'
import { providerFormSchema, providerModelDiscoverySchema } from '@shared/schemas/domain'
import { FREE_PROVIDER_KEY } from '@shared/providers/free-models'
import { resolveMediaTimeoutMs } from '@shared/media/timeout'
import type { JsonStore } from '../services/storage'
import type { AppMetadata, ModelMeta } from '../services/metadata-store'
import { NetworkError, NotFoundError, ValidationError } from '../services/errors'
import {
  managedProviderApiKey,
  managedProviderSecretId,
  secretStore
} from '../security/secret-store'
import { readBoundedJson, readBoundedText } from './bounded-json'
import { resolveImageMimeType } from './media/image-mime'
import { fetchProvider } from './provider-network'
import { sendChatThroughGateway, type ChatGatewayRoute } from './provider-chat-gateway'
import { providerOffersFastMode, withFastServiceTier } from '@shared/providers/fast-mode'
import {
  classifyConnectionError,
  classifyConnectionHttp,
  classifyProbeBody,
  upstreamProbeDiagnostic
} from './provider-connection-diagnostics'
import {
  connectionHints,
  type ConnectionTestStatus,
  type ProviderNetworkDiagnostic,
  type ProviderUpstreamDiagnostic
} from '@shared/providers/connection-diagnostics'
import {
  ProviderQueueError,
  ProviderRequestQueue,
  releaseOnResponseClose
} from './provider-request-queue'
import {
  applyProviderBody,
  maskProviderPrompt,
  applyProviderHeaders,
  modelLimit
} from '../../../resources/desktop-extension/provider-settings.mjs'
import type { PiConfigService, WriteOptions } from '../pi/config-service'
import {
  domainProviderToPi,
  domainModelToPi,
  parseApiKeyFromPi,
  providerToDomain,
  serialiseApiKey
} from '../pi/adapter'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { isLocalOllamaEndpoint } from '@shared/providers/local-ollama'
import type { ConnectionTestResult } from '@shared/ipc/api-types'
import type { ImageModelRequest, ImageModelResult } from '@shared/ipc/api-types'
import { imageModelRequestSchema } from '@shared/schemas/domain'
import { IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'
import {
  canOptimizeImagePrompt,
  imageCapabilities,
  DEFAULT_COMPATIBLE_IMAGE_SIZE,
  imageProviderApi,
  isChatImageModel,
  isGptImageModel
} from '@shared/models/image-model'
import { nativeImageRequest } from './image-provider-api'
import { isProtocolId } from '@shared/constants/protocols'
import { PI_THINKING_LEVELS } from '@shared/constants'
import type { ProtocolId } from '@shared/constants/protocols'
import { isVideoStudioModel } from '@shared/models/video-model'
import { declaredVideoCapabilities, mergeVideoModelConfig } from '@shared/video/model-config'
import { parseVideoModelConfig } from '@shared/schemas/video'
import type { VideoModelConfig } from '@shared/video/types'
import {
  findModelPreset,
  findProviderPreset,
  initialModelLimits
} from '@shared/constants/provider-presets'
import { getOfficialModelGroup, officialModelGroups } from '@shared/providers/official-model-groups'
import { log, redactSecretText } from '../services/logger'
import {
  imageApiBaseUrl,
  normalizeProviderBaseUrl,
  volcenginePlanKind
} from '@shared/utils/base-url'
import { gatewayAccountKey } from '@shared/providers/gateway'
import { GatewayModelError, gatewayEndpoint, gatewayModel } from './gateway-models'
import type { PiModelsConfig, PiProviderConfig } from '@shared/types/pi'
import {
  extractChatCompletionText,
  sanitizeGeneratedSvg,
  svgFallbackPrompt
} from './svg-image-fallback'

const OPENAI_API_ORIGIN = 'https://api.openai.com'

/**
 * The video configuration of one model inside a models.json snapshot.
 *
 * A connection test already holds one snapshot, so it reads the block from
 * there instead of re-reading the file: an endpoint and its credential stay
 * bound to the same configuration.
 */
function videoConfigFromSnapshot(
  providers: PiModelsConfig['providers'],
  providerKey: string,
  modelId: string,
  meta: ModelMeta | undefined
): VideoModelConfig | undefined {
  const entry = providers[providerKey]?.models?.find((model) => model.id === modelId)
  return mergeVideoModelConfig(parseVideoModelConfig(entry?.video), {
    media: meta?.media,
    t2v: meta?.capabilities?.video?.t2v,
    i2v: meta?.capabilities?.video?.i2v
  })
}

/** What the provider connection test needs from the video router. */
export interface ProviderServiceVideoProbe {
  test(
    input: { providerKey?: string; modelId?: string },
    cancellation?: AbortSignal
  ): Promise<{ rejection: 'rejected' | 'unreadable'; httpStatus: number; endpoint: string }>
}

export class ProviderService {
  private readonly queues = new Map<string, ProviderRequestQueue>()
  private readonly chatRoutes = new Map<string, ChatGatewayRoute>()
  private imageAccountToken:
    ((providerKey: string, modelId: string) => Promise<string | null>) | null = null
  /** Video models answer a task API, so their connection test is routed there. */
  private videoProbe: ProviderServiceVideoProbe | null = null
  constructor(
    private readonly config: PiConfigService,
    private readonly metadata: JsonStore<AppMetadata>
  ) {}

  useVideoProbe(probe: ProviderServiceVideoProbe): void {
    this.videoProbe = probe
  }

  /**
   * The video configuration of one model.
   *
   * models.json is the source of truth (`models[].video`), so a model that the
   * provider never lists is configured exactly like an imported one. The
   * Pi-Harness metadata mirror is read only when the entry has no block yet.
   */
  async readVideoModelConfig(
    providerKey: string,
    modelId: string
  ): Promise<VideoModelConfig | undefined> {
    if (!providerKey || !modelId) return undefined
    const { models } = await this.config.read()
    const meta = (await this.metadata.read()).models?.[`${providerKey}::${modelId}`]
    return videoConfigFromSnapshot(models.providers, providerKey, modelId, meta)
  }

  /** ChatGPT accounts are not models.json providers; their token is resolved here. */
  useImageAccountToken(
    resolve: (providerKey: string, modelId: string) => Promise<string | null>
  ): void {
    this.imageAccountToken = resolve
  }

  /**
   * Resolve a provider credential for non-chat media endpoints (video tasks).
   * The secret stays inside Main; callers only ever use it to sign a request.
   */
  async resolveProviderCredential(provider: ProviderProfile): Promise<string | null> {
    return resolveCredentialForTest(provider)
  }

  async list(): Promise<ProviderProfile[]> {
    const snap = await this.config.read()
    const meta = await this.metadata.read()
    return Object.entries(snap.models.providers)
      .filter(([key]) => key !== FREE_PROVIDER_KEY)
      .map(([key, pi]) =>
        providerToDomain(key, pi, {
          ...meta.providers[key],
          enabled: true
        })
      )
  }

  async get(key: string): Promise<ProviderProfile | null> {
    const all = await this.list()
    return all.find((p) => p.key === key) ?? null
  }

  async removeRetiredOpenCodeProvider(stateFile: string): Promise<void> {
    const { models } = await this.config.read()
    const endpoints = {
      'opencode-free': 'https://opencode.ai/inference/openai/v1',
      'opencode-go': 'https://opencode.ai/inference/go/openai/v1',
      'opencode-zen': 'https://opencode.ai/inference/v1'
    }
    for (const [key, endpoint] of Object.entries(endpoints)) {
      const provider = models.providers[key]
      if (provider?.baseUrl === endpoint && (key !== 'opencode-free' || !provider.apiKey))
        await this.delete(key)
    }

    let size: number
    try {
      size = (await fs.stat(stateFile)).size
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }

    const slots = new Set(['opencode-free-official'])
    if (size <= 2 * 1024 * 1024) {
      const raw = await fs.readFile(stateFile, 'utf8')
      let credentials: unknown
      try {
        credentials = JSON.parse(raw)?.credentials
      } catch {
        // A damaged catalog can still be removed along with the default credential.
      }
      if (Array.isArray(credentials)) {
        for (const entry of credentials) {
          const id: unknown = entry?.id
          if (typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
            slots.add(`opencode-key-${id}`)
        }
      }
    }
    await Promise.all([...slots].map((slot) => secretStore.removeSecret(slot, { strict: true })))
    await Promise.all([
      fs.rm(`${stateFile}.single-key.bak`, { force: true }),
      fs.rm(`${stateFile}.v1.bak`, { force: true })
    ])
    await fs.rm(stateFile, { force: true })
  }

  async runtimeSettings(key: string, baseUrl: string) {
    const { models } = await this.config.read()
    const configured = Object.hasOwn(models.providers, key)
      ? models.providers[key]?.baseUrl
      : undefined
    if (!configured || configured.replace(/\/+$/, '') !== baseUrl.replace(/\/+$/, '')) return
    return (await this.metadata.read()).providers[key]?.advanced ?? {}
  }

  requestSlot(key: string, settings: ProviderProfile['advanced'], signal: AbortSignal) {
    if (!settings?.concurrency && !settings?.requestsPerMinute) return
    const queue = this.queues.get(key) ?? new ProviderRequestQueue()
    this.queues.set(key, queue)
    return queue.acquire(settings, signal)
  }

  async runtimeProviders() {
    const { models } = await this.config.read()
    return Object.entries(models.providers).flatMap(([key, provider]) => {
      if (key === FREE_PROVIDER_KEY || !provider.baseUrl) return []
      const protocol = provider.api ?? provider.models?.[0]?.api
      return protocol && isProtocolId(protocol) ? [{ key, protocol }] : []
    })
  }

  async runtimeFetch(
    key: string,
    baseUrl: string,
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
    savedSettings?: NonNullable<ProviderProfile['advanced']>
  ) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const root = new URL(baseUrl)
    const rootPath = root.pathname.replace(/\/+$/, '')
    const relative = url.pathname.slice(rootPath.length)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.origin !== root.origin ||
      url.username ||
      url.password ||
      !url.pathname.startsWith(rootPath) ||
      !/^\/(?:chat\/completions|responses(?:\/compact)?|v1\/messages|messages|models\/[^/]+:(?:streamGenerateContent|generateContent))$/.test(
        relative
      )
    )
      throw new ValidationError('Provider request does not match the configured endpoint')
    const settings = savedSettings ?? (await this.runtimeSettings(key, baseUrl))
    if (!settings) throw new ValidationError('Provider network configuration changed')
    const signal = init?.signal ?? new AbortController().signal
    const release = await this.requestSlot(key, settings, signal)
    try {
      if (
        (relative === '/chat/completions' || relative === '/responses') &&
        (typeof init?.body === 'string' || init?.body instanceof Uint8Array) &&
        providerOffersFastMode({ key, baseUrl }) &&
        (await this.fastMode())
      ) {
        const fast = withFastServiceTier(
          typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body)
        )
        if (fast) init = { ...init, body: fast }
      }
      const payload =
        settings.responsesWebSocket &&
        relative === '/responses' &&
        (typeof init?.body === 'string' || init?.body instanceof Uint8Array)
          ? asRecord(
              JSON.parse(
                typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body)
              )
            )
          : undefined
      const requestInit: RequestInit = { ...init, redirect: 'error', signal }
      const chat =
        relative === '/chat/completions' &&
        (typeof init?.body === 'string' || init?.body instanceof Uint8Array) &&
        (await this.metadata.read()).providers[key]?.gateway === true
          ? parseRecord(
              typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body)
            )
          : undefined
      const response = chat
        ? await sendChatThroughGateway({
            url,
            init: requestInit,
            payload: chat,
            routes: this.chatRoutes,
            routeKey: `${key}\0${String(chat.model ?? '')}`,
            send: (target, next) => fetchProvider(target, next, settings.proxy)
          })
        : await fetchProvider(
            url.href,
            requestInit,
            settings.proxy,
            undefined,
            payload?.stream === true ? payload : undefined
          )
      const headers = new Headers()
      for (const name of [
        'content-type',
        'retry-after',
        'request-id',
        'x-request-id',
        ...(settings.responseHeaders ?? [])
      ]) {
        const value = response.headers.get(name)
        if (value) headers.set(name, value)
      }
      const stream = new Response(response.body, { status: response.status, headers })
      return release ? releaseOnResponseClose(stream, release, signal) : stream
    } catch (error) {
      release?.()
      throw error
    }
  }

  async runtimeAcquire(key: string, baseUrl: string, signal?: AbortSignal) {
    return this.requestSlot(
      key,
      await this.runtimeSettings(key, baseUrl),
      signal ?? new AbortController().signal
    )
  }

  async gatewayModels(gatewayBaseUrl?: string) {
    const { models } = await this.config.read()
    const meta = await this.metadata.read()
    return Object.entries(models.providers).flatMap(([key, provider]) => {
      if (!key || key.includes('/') || gatewayAccountKey.test(key)) return []
      const endpoint = gatewayEndpoint(provider.baseUrl, gatewayBaseUrl)
      const seen = new Set<string>()
      return (provider.models ?? []).flatMap((model) => {
        if (!model.id || seen.has(model.id)) return []
        seen.add(model.id)
        return gatewayModel(
          key,
          model,
          provider,
          meta.models[`${key}::${model.id}`]?.enabled === false,
          endpoint.unavailable
        )
      })
    })
  }

  async gatewayRequest(
    protocol: ProtocolId,
    payload: Record<string, unknown>,
    inbound: Headers,
    signal: AbortSignal,
    compact = false,
    gatewayBaseUrl?: string
  ): Promise<Response> {
    const id = typeof payload.model === 'string' ? payload.model : ''
    const separator = id.indexOf('/')
    const key = id.slice(0, separator)
    const modelId = id.slice(separator + 1)
    const snapshot = await this.config.read()
    const meta = await this.metadata.read()
    const native = Object.hasOwn(snapshot.models.providers, key)
      ? snapshot.models.providers[key]
      : undefined
    const model = native?.models?.find((item) => item.id === modelId)
    if (!native || !model || separator < 1 || !modelId || gatewayAccountKey.test(key))
      throw new GatewayModelError(
        'model_not_found',
        'Use a provider/model ID from the gateway list'
      )
    const endpoint = gatewayEndpoint(native.baseUrl, gatewayBaseUrl)
    const entry = gatewayModel(
      key,
      model,
      native,
      meta.models[`${key}::${modelId}`]?.enabled === false,
      endpoint.unavailable
    )
    if (entry.unavailable === 'unsupported_protocol' || entry.protocol !== protocol)
      throw new GatewayModelError(
        'unsupported_protocol',
        'The selected model does not support this gateway endpoint'
      )
    if (!endpoint.url || entry.unavailable) {
      const message =
        entry.unavailable === 'recursive_upstream'
          ? 'The gateway endpoint cannot be its own upstream'
          : 'The selected gateway model is unavailable'
      throw new GatewayModelError(entry.unavailable ?? 'model_unavailable', message)
    }
    const provider = providerToDomain(key, native, meta.providers[key])
    const root = endpoint.url
    const rootPath = root.pathname.replace(/\/+$/, '')
    const apiKey = provider.localNoAuth
      ? null
      : await resolveCredentialForTest(provider, native.apiKey, signal)
    if (provider.apiKey && !apiKey)
      throw new ValidationError('The provider credential is unavailable')
    if (compact && !provider.advanced?.nativeCompaction)
      throw new GatewayModelError(
        'unsupported_protocol',
        'Enable native Responses compaction for this provider first'
      )
    const path =
      protocol === 'anthropic-messages'
        ? rootPath.endsWith('/v1')
          ? '/messages'
          : '/v1/messages'
        : protocol === 'openai-responses'
          ? compact
            ? '/responses/compact'
            : '/responses'
          : '/chat/completions'
    const url = `${root.origin}${rootPath}${path}`
    const headers: Record<string, string> = {
      ...provider.headers,
      'content-type': 'application/json'
    }
    if (protocol === 'anthropic-messages') {
      setHeaderIfMissing(headers, 'anthropic-version', '2023-06-01')
      if (apiKey) headers['x-api-key'] = apiKey
    }
    if (apiKey && (provider.authHeader || protocol !== 'anthropic-messages'))
      headers.authorization = `Bearer ${apiKey}`
    for (const name of provider.advanced?.requestHeaders ?? []) {
      const value = inbound.get(name)
      if (value) headers[name] = value
    }
    if (provider.advanced?.sendUserAgent !== false && inbound.get('user-agent'))
      headers['user-agent'] = inbound.get('user-agent')!
    const outgoing = applyProviderHeaders(headers, provider.advanced, protocol)
    const extended: Record<string, unknown> = applyProviderBody(
      { ...payload, model: modelId },
      compact ? undefined : provider.advanced?.extraBody,
      inbound.get('x-session-id')?.slice(0, 200)
    )
    if (
      protocol === 'openai-completions' &&
      root.origin === OPENAI_API_ORIGIN &&
      Object.hasOwn(extended, 'max_tokens')
    ) {
      if (!Object.hasOwn(extended, 'max_completion_tokens'))
        extended.max_completion_tokens = extended.max_tokens
      delete extended.max_tokens
    }
    const body = provider.advanced?.redactSecrets ? maskProviderPrompt(extended) : extended
    return this.runtimeFetch(
      provider.key,
      provider.baseUrl,
      url,
      {
        method: 'POST',
        headers: Object.entries(outgoing).filter(
          (entry): entry is [string, string] => entry[1] !== null
        ),
        body: JSON.stringify(body),
        signal: provider.timeout
          ? AbortSignal.any([
              signal,
              AbortSignal.timeout(Math.min(provider.timeout, 2_147_483_647))
            ])
          : signal
      },
      provider.advanced ?? {}
    )
  }

  /** Resolve a saved credential for Main consumers and an explicit clipboard action. */
  async revealApiKey(key: string): Promise<string> {
    const provider = await this.get(key)
    if (!provider) throw new NotFoundError(`Provider not found: ${key}`)

    const resolved = await resolveCredentialForTest(provider)
    if (resolved) return resolved

    // Plaintext credentials imported directly from models.json are deliberately
    // excluded from ProviderProfile; read them only inside Main for this action.
    const snapshot = await this.config.read()
    const raw = snapshot.models.providers[key]?.apiKey?.trim()
    if (raw && !raw.startsWith('$') && !raw.startsWith('!')) return raw

    throw new ValidationError('Saved API key could not be resolved')
  }

  /** Resolve only non-command credentials, after binding to the current API endpoint. */
  async readBalanceApiKey(key: string, baseUrl: string): Promise<string | null> {
    const snapshot = await this.config.read()
    const raw = snapshot.models.providers[key]
    if (!raw || raw.baseUrl !== baseUrl) return null
    const meta = (await this.metadata.read()).providers[key]
    const profile = providerToDomain(key, raw, meta)
    if (profile.apiKeyRef)
      return secretStore.getProviderSecret(
        profile.apiKeyRef,
        baseUrl,
        !!managedProviderSecretId(raw.apiKey)
      )
    const value = raw.apiKey?.trim()
    if (!value || value.startsWith('!')) return null
    const env = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(value)
    return env ? (process.env[env[1]] ?? null) : value.startsWith('$') ? null : value
  }

  /** Migrate only literals that still match the application's encrypted copy. */
  async migrateManagedPlaintextKeys(): Promise<void> {
    const { models } = await this.config.read()
    const { providers } = await this.metadata.read()
    const updates = new Map<string, { previous: string; reference: string }>()
    for (const [id, entry] of Object.entries(models.providers)) {
      const previous = entry.apiKey
      const secretId = providers[id]?.apiKeyRef
      if (!previous || !secretId || parseApiKeyFromPi(previous).apiKey?.kind !== 'literal') continue
      if (
        !entry.baseUrl ||
        previous !==
          (await secretStore.getProviderSecret(secretId, entry.baseUrl).catch(() => null))
      )
        continue
      await secretStore.setProviderSecret(secretId, previous, entry.baseUrl)
      updates.set(id, { previous, reference: managedProviderApiKey(secretId) })
    }
    if (!updates.size) return
    await this.config.patchModels(
      (current) => {
        const next = { ...current.providers }
        for (const [id, { previous, reference }] of updates) {
          if (next[id]?.apiKey !== previous)
            throw new ValidationError('Provider credentials changed during migration')
          next[id] = { ...next[id], apiKey: reference }
        }
        return { ...current, providers: next }
      },
      { skipBackup: true, reason: 'secure stored provider keys' }
    )
  }

  async create(raw: unknown, options?: WriteOptions): Promise<ProviderProfile> {
    const form = this.parseForm(raw)
    const existing = await this.get(form.key)
    if (existing) throw new ValidationError(`Provider key already exists: ${form.key}`)

    const secretId = await this.persistSecret(form)
    const apiKeySpec = secretId ? ({ kind: 'stored' } as const) : form.apiKey
    const localNoAuth = form.apiKey === null && isLocalOllamaEndpoint(form.baseUrl)
    const apiKeyValue = localNoAuth ? 'ollama' : serialiseApiKey(apiKeySpec, secretId)

    try {
      await this.config.patchProvider(
        form.key,
        (current) => {
          if (current) throw new ValidationError(`Provider key already exists: ${form.key}`)
          const next = domainProviderToPi(undefined, {
            protocol: form.protocol,
            baseUrl: form.baseUrl,
            headers: form.headers,
            authHeader: localNoAuth ? false : form.authHeader,
            apiKeyValue
          })
          return applyProviderModelLimits(
            seedOfficialModels(
              ensureDefaultModel(
                mergeDiscoveredModels(next, form.discoveredModels ?? [], form.protocol, form.key),
                form.defaultModelId ?? null,
                form.protocol,
                form.defaultModel ?? null,
                form.key
              ),
              form
            ),
            form.advanced
          )
        },
        { overwrite: options?.overwrite, reason: `create provider ${form.key}` }
      )
    } catch (error) {
      if (secretId) await this.removeUnusedSecret(secretId)
      throw error
    }

    const now = Date.now()
    const meta = await this.metadata.read()
    const providersMeta = { ...meta.providers }
    providersMeta[form.key] = {
      ...providersMeta[form.key],
      name: form.name,
      displayName: form.displayName,
      enabled: true,
      timeout: form.timeout,
      advanced: form.advanced,
      apiKeyRef: secretId,
      defaultModelId: form.defaultModelId ?? null,
      createdAt: providersMeta[form.key]?.createdAt ?? now,
      updatedAt: now
    }
    await this.metadata.update({ providers: providersMeta })

    // Bootstrap active model when none is set
    if (form.defaultModelId) {
      const active = await this.config.getActiveModel()
      if (!active.providerKey || !active.modelId) {
        try {
          await this.config.setActiveModel(form.key, form.defaultModelId, {
            overwrite: true,
            reason: `bootstrap active ${form.key}/${form.defaultModelId}`
          })
        } catch (err) {
          log.provider.warn('bootstrap active model failed', err)
        }
      }
    }

    const created = await this.get(form.key)
    if (!created) throw new ValidationError('Provider create failed')
    return created
  }

  async update(key: string, raw: unknown, options?: WriteOptions): Promise<ProviderProfile> {
    const form = this.parseForm(raw)
    const current = await this.get(key)
    if (!current) throw new NotFoundError(`Provider not found: ${key}`)
    const preservesCredential =
      form.apiKey?.kind === 'stored' ||
      (form.apiKey?.kind === 'literal' && !form.apiKey.literal) ||
      (form.apiKey?.kind === 'command' && form.apiKey.command === current.apiKey?.command) ||
      (form.apiKey?.kind === 'env' && form.apiKey.envRef === current.apiKey?.envRef)
    if (URL.parse(current.baseUrl)?.origin !== URL.parse(form.baseUrl)?.origin) {
      if (current.apiKey && preservesCredential)
        throw new ValidationError('Enter a credential for the new endpoint')
      const savedAuthHeaders = new Headers(current.headers)
      for (const [name, value] of Object.entries(form.headers)) {
        if (
          /^(authorization|x-api-key|api-key)$/i.test(name) &&
          savedAuthHeaders.get(name) === value
        )
          throw new ValidationError(
            'Replace or remove the authentication header for the new endpoint'
          )
      }
    }

    const newKey = form.key
    if (newKey !== key) {
      const clash = await this.get(newKey)
      if (clash) throw new ValidationError(`Provider key already exists: ${newKey}`)
    }

    let secretId = current.apiKeyRef
    if (form.apiKey?.kind === 'literal' && form.apiKey.literal) {
      secretId = await this.persistSecret(form)
      form.apiKey = { kind: 'stored' }
    } else if (
      form.apiKey?.kind === 'env' ||
      form.apiKey?.kind === 'command' ||
      form.apiKey === null
    ) {
      secretId = null
    }

    const localNoAuth = form.apiKey === null && isLocalOllamaEndpoint(form.baseUrl)
    const apiKeyValue = localNoAuth
      ? 'ollama'
      : form.apiKey === null
        ? ''
        : form.apiKey?.kind === 'literal' && !form.apiKey.literal
          ? undefined // keep existing
          : serialiseApiKey(form.apiKey, secretId)

    const applyPi = (cur: PiProviderConfig | undefined) => {
      if (!cur) throw new NotFoundError(`Provider not found: ${key}`)
      const next = domainProviderToPi(cur, {
        protocol: form.protocol,
        baseUrl: form.baseUrl,
        headers: form.headers,
        authHeader: localNoAuth ? false : form.authHeader,
        apiKeyValue
      })
      return applyProviderModelLimits(
        ensureDefaultModel(
          mergeDiscoveredModels(next, form.discoveredModels ?? [], form.protocol, form.key),
          form.defaultModelId ?? null,
          form.protocol,
          form.defaultModel ?? null,
          form.key
        ),
        form.advanced ?? current.advanced,
        current.advanced
      )
    }

    if (newKey === key) {
      await this.config.patchProvider(key, applyPi, {
        overwrite: options?.overwrite,
        reason: `update provider ${key}`
      })
    } else {
      await this.config.patchModels(
        (models) => {
          const providers = { ...models.providers }
          const cur = providers[key]
          if (!cur) throw new NotFoundError(`Provider not found: ${key}`)
          delete providers[key]
          providers[newKey] = applyPi(cur)
          return { ...models, providers }
        },
        { overwrite: options?.overwrite, reason: `rename provider ${key} → ${newKey}` }
      )
      const active = await this.config.getActiveModel()
      if (active.providerKey === key && active.modelId) {
        await this.config.setActiveModel(newKey, active.modelId, {
          overwrite: options?.overwrite ?? true,
          reason: `retarget active after rename ${key} → ${newKey}`,
          skipBackup: true
        })
      }
    }

    const meta = await this.metadata.read()
    const now = Date.now()
    const providersMeta = { ...meta.providers }
    let modelsMeta = { ...meta.models }

    if (newKey !== key) {
      const oldProv = providersMeta[key]
      delete providersMeta[key]
      providersMeta[newKey] = { ...oldProv }
      const prefix = `${key}::`
      const moved: typeof modelsMeta = {}
      for (const [mk, mv] of Object.entries(modelsMeta)) {
        if (mk.startsWith(prefix)) {
          moved[`${newKey}::${mk.slice(prefix.length)}`] = mv
        } else {
          moved[mk] = mv
        }
      }
      modelsMeta = moved
    }

    providersMeta[newKey] = {
      ...providersMeta[newKey],
      name: form.name,
      displayName: form.displayName,
      enabled: true,
      timeout: form.timeout,
      advanced: form.advanced ?? providersMeta[newKey]?.advanced,
      apiKeyRef: secretId,
      defaultModelId:
        form.defaultModelId !== undefined
          ? form.defaultModelId
          : (providersMeta[newKey]?.defaultModelId ?? null),
      updatedAt: now,
      createdAt: providersMeta[newKey]?.createdAt ?? now
    }
    await this.metadata.write({ ...meta, providers: providersMeta, models: modelsMeta })
    if (current.apiKeyRef && current.apiKeyRef !== secretId)
      await this.removeUnusedSecret(current.apiKeyRef)

    const updated = await this.get(newKey)
    if (!updated) throw new ValidationError('Provider update failed')
    return updated
  }

  async delete(key: string, options?: WriteOptions): Promise<void> {
    const current = await this.get(key)
    if (!current) throw new NotFoundError(`Provider not found: ${key}`)
    // Cascade: deleting the provider entry also removes every nested model in models.json.
    await this.config.patchProvider(key, () => undefined, {
      overwrite: options?.overwrite,
      reason: `delete provider ${key} (cascade models)`
    })

    const snapshot = await this.config.read()
    const active = await this.config.getActiveModel()
    const remainingProviderKeys = Object.keys(snapshot.models.providers)
    if (remainingProviderKeys.length === 0) {
      await this.clearActiveModelAfterProviderRemoved(key, options)
    } else if (
      active.providerKey === key ||
      (active.providerKey !== null && !snapshot.models.providers[active.providerKey])
    ) {
      await this.retargetActiveAfterProviderRemoved(key, options)
    }

    const meta = await this.metadata.read()
    const providers = { ...meta.providers }
    delete providers[key]
    const models = { ...meta.models }
    for (const k of Object.keys(models)) {
      if (k === key || k.startsWith(`${key}::`)) delete models[k]
    }
    await this.metadata.write({ ...meta, providers, models })
    if (current.apiKeyRef) await this.removeUnusedSecret(current.apiKeyRef)
  }

  private async removeUnusedSecret(id: string): Promise<void> {
    try {
      if ((await this.list()).some((provider) => provider.apiKeyRef === id)) return
      await secretStore.removeSecret(id, { strict: true })
    } catch {
      log.security.warn('Could not remove an unused provider key')
    }
  }

  /** Pick another provider/model for settings.json, or clear active if none left. */
  private async retargetActiveAfterProviderRemoved(
    removedKey: string,
    options?: WriteOptions
  ): Promise<void> {
    const snap = await this.config.read()
    const meta = await this.metadata.read()
    let fallback: { providerKey: string; modelId: string } | null = null

    for (const [pkey, pi] of Object.entries(snap.models.providers)) {
      if (pkey === removedKey) continue
      const modelId =
        meta.providers[pkey]?.defaultModelId?.trim() || pi.models?.[0]?.id?.trim() || ''
      if (!modelId) continue
      const candidate = { providerKey: pkey, modelId }
      fallback ??= candidate
      break
    }

    const next = fallback
    if (next) {
      await this.config.setActiveModel(next.providerKey, next.modelId, {
        overwrite: options?.overwrite ?? true,
        reason: `retarget active after delete provider ${removedKey}`,
        skipBackup: true
      })
      return
    }

    await this.clearActiveModelAfterProviderRemoved(removedKey, options)
  }

  private async clearActiveModelAfterProviderRemoved(
    removedKey: string,
    options?: WriteOptions
  ): Promise<void> {
    await this.config.patchSettings(
      (settings) => {
        const next = { ...settings }
        delete next.defaultProvider
        delete next.defaultModel
        return next
      },
      {
        overwrite: options?.overwrite ?? true,
        reason: `clear active after delete provider ${removedKey}`,
        skipBackup: true
      }
    )
  }

  async duplicate(key: string, options?: WriteOptions): Promise<ProviderProfile> {
    const src = await this.get(key)
    if (!src) throw new NotFoundError(`Provider not found: ${key}`)
    const snap = await this.config.read()
    const pi = snap.models.providers[key]
    if (!pi) throw new NotFoundError(`Provider not found: ${key}`)

    let n = 2
    let newKey = `${key}-copy`
    while (snap.models.providers[newKey]) {
      newKey = `${key}-copy-${n++}`
    }

    const duplicate = structuredClone(pi)
    let apiKeyRef = src.apiKeyRef
    if (!src.localNoAuth && pi.apiKey && parseApiKeyFromPi(pi.apiKey).apiKey?.kind === 'literal') {
      apiKeyRef = await this.persistSecret({
        key: newKey,
        baseUrl: src.baseUrl,
        apiKey: { kind: 'literal', literal: pi.apiKey }
      })
      duplicate.apiKey = serialiseApiKey({ kind: 'stored' }, apiKeyRef)
    }
    await this.config.patchProvider(newKey, () => duplicate, {
      overwrite: options?.overwrite,
      reason: `duplicate provider ${key} → ${newKey}`
    })

    const meta = await this.metadata.read()
    const now = Date.now()
    await this.metadata.update({
      providers: {
        ...meta.providers,
        [newKey]: {
          ...meta.providers[key],
          apiKeyRef,
          displayName: `${src.displayName} Copy`,
          enabled: true,
          createdAt: now,
          updatedAt: now
        }
      }
    })

    const dup = await this.get(newKey)
    if (!dup) throw new ValidationError('Duplicate failed')
    return dup
  }

  /** Compatibility for older clients; configured providers are always available. */
  async setEnabled(key: string, _enabled: boolean): Promise<ProviderProfile> {
    const current = await this.get(key)
    if (!current) throw new NotFoundError(`Provider not found: ${key}`)
    return current
  }

  async fastMode(): Promise<boolean> {
    return (await this.metadata.read()).fastMode === true
  }

  async setFastMode(enabled: boolean): Promise<boolean> {
    await this.metadata.update({ fastMode: enabled })
    return enabled
  }

  async setGateway(key: string, enabled: boolean): Promise<ProviderProfile> {
    if (!(await this.get(key))) throw new NotFoundError(`Provider not found: ${key}`)
    const meta = await this.metadata.read()
    await this.metadata.update({
      providers: { ...meta.providers, [key]: { ...meta.providers[key], gateway: enabled } }
    })
    for (const route of this.chatRoutes.keys())
      if (route.startsWith(`${key}\0`)) this.chatRoutes.delete(route)
    const updated = await this.get(key)
    if (!updated) throw new NotFoundError(`Provider not found: ${key}`)
    return updated
  }

  /** Read a provider's model-list endpoint without mutating models.json. */
  async discoverModels(raw: ProviderModelDiscoveryInput): Promise<DiscoveredProviderModel[]> {
    const parsed = providerModelDiscoverySchema.safeParse(raw)
    if (!parsed.success) {
      throw new ValidationError('Invalid model discovery input', { issues: parsed.error.issues })
    }
    const input = parsed.data
    const normalized = normalizeProviderBaseUrl(input.baseUrl)
    let root: URL
    try {
      root = new URL(normalized.url)
    } catch {
      throw new ValidationError('Base URL must be a valid HTTP(S) URL')
    }
    if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password) {
      throw new ValidationError('Base URL must use HTTP or HTTPS')
    }

    const existing = input.existingProviderKey ? await this.get(input.existingProviderKey) : null
    const apiKey = await resolveDiscoveryCredential(input.apiKey, existing, root)
    const candidates = buildModelListCandidates(input.protocol, root, apiKey, input.authHeader)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.min(input.timeout ?? 30_000, 120_000))
    const models = new Map<string, DiscoveredProviderModel>()
    let catalogMissing = false

    try {
      for (const candidate of candidates) {
        const headers: Record<string, string> = { ...input.headers, ...candidate.headers }
        setHeaderIfMissing(headers, 'Accept', 'application/json')
        let url = candidate.url
        let reachedCatalog = false

        for (let page = 0; page < 20 && models.size < 2_000; page++) {
          const outgoing = applyProviderHeaders({ ...headers }, input.advanced, input.protocol)
          const response = await fetchProvider(
            url,
            {
              method: 'GET',
              headers: Object.fromEntries(
                Object.entries(outgoing).filter(
                  (entry): entry is [string, string] => entry[1] !== null
                )
              ),
              signal: controller.signal,
              redirect: 'error'
            },
            input.advanced?.proxy
          )
          const text = await readBoundedText(response, 2_000_000)
          if (!response.ok) {
            const planRoot = volcenginePlanKind(normalized.url)
            if (
              input.protocol === 'anthropic-messages' &&
              (isMissingModelCatalogStatus(response.status) || catalogMissing || planRoot !== null)
            ) {
              catalogMissing = true
              break
            }
            const detail = summarizeErrorBody(apiKey ? text.replaceAll(apiKey, '[redacted]') : text)
            throw new ValidationError(
              detail
                ? `Model discovery failed (HTTP ${response.status}): ${detail}`
                : `Model discovery failed (HTTP ${response.status})`
            )
          }
          reachedCatalog = true
          catalogMissing = false

          let payload: unknown
          try {
            payload = JSON.parse(text)
          } catch {
            throw new ValidationError('Model discovery endpoint returned invalid JSON')
          }
          for (const model of parseDiscoveredModels(payload)) {
            if (apiKey && (model.id.includes(apiKey) || model.name.includes(apiKey))) continue
            if (!models.has(model.id)) models.set(model.id, model)
            if (models.size >= 2_000) break
          }

          const next = nextModelListPage(input.protocol, url, payload)
          if (!next) break
          url = next
        }

        if (reachedCatalog) break
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new ValidationError('Model discovery request timed out')
      }
      if (error instanceof ValidationError) throw error
      throw new ValidationError(
        `Model discovery request failed: ${redactSecretText((error as Error).message)}`
      )
    } finally {
      clearTimeout(timer)
    }

    if (catalogMissing && models.size === 0) return []
    return [...models.values()]
  }

  /** Invoke the configured provider's image API without exposing credentials to the renderer. */
  async invokeImageModel(raw: unknown, cancellation?: AbortSignal): Promise<ImageModelResult> {
    const parsed = imageModelRequestSchema.safeParse(raw)
    if (!parsed.success) {
      if (
        parsed.error.issues.some((issue) => issue.path[0] === 'prompt' && issue.code === 'too_big')
      ) {
        throw new ValidationError('Prompt too long', { imageError: IMAGE_ERROR_CODES.longPrompt })
      }
      throw new ValidationError('Invalid image model request', { issues: parsed.error.issues })
    }
    const input = parsed.data
    if (cancellation?.aborted) throw imageCancelled()
    const gptModel = isGptImageModel(input.modelId)
    const target = await this.imageTarget(input.providerKey, input.modelId)
    const configured = target?.provider
    const accountToken =
      configured || !this.imageAccountToken
        ? null
        : await this.imageAccountToken(input.providerKey, input.modelId)
    if (!configured && !accountToken)
      throw new NotFoundError(`Provider not found: ${input.providerKey}`)
    if (!configured && accountToken && !gptModel) {
      throw new ValidationError(
        'ChatGPT subscription models cannot generate images. Choose an image model from a provider with an API key.'
      )
    }
    const provider = configured ?? accountImageProvider(input.providerKey)
    const protocol = target?.protocol ?? provider.protocol
    const api = imageProviderApi(provider.baseUrl, protocol)
    const caps = imageCapabilities(input.modelId, api)
    const gptImage = caps.mask
    if ((input.mode === 'svg') !== (caps.route === 'svg')) {
      throw new ValidationError('Choose an image model or switch to SVG mode', {
        imageError: IMAGE_ERROR_CODES.wrongMode
      })
    }
    if (input.sourceImage && caps.edit === 'unsupported') {
      throw new ValidationError('This model cannot edit images', {
        imageError: IMAGE_ERROR_CODES.noEdit
      })
    }
    if (
      input.size &&
      caps.sizes.length &&
      !caps.sizes.includes(input.size) &&
      input.size !== DEFAULT_COMPATIBLE_IMAGE_SIZE
    ) {
      throw new ValidationError('Unsupported image size', { imageError: IMAGE_ERROR_CODES.size })
    }
    if (input.quality && !caps.quality) {
      throw new ValidationError('This image model uses its default quality')
    }
    if (input.maskImage && !gptImage) {
      throw new ValidationError('This image model does not support edit masks')
    }

    if (input.mode === 'svg') {
      const [width, height] = (input.size ?? DEFAULT_COMPATIBLE_IMAGE_SIZE)
        .split('x')
        .map(Number) as [number, number]
      const generated = await this.imageChatCompletion(
        target,
        svgFallbackPrompt(input.prompt, width, height),
        'svg',
        cancellation,
        input.sourceImage
      )
      if (/<svg\b/i.test(generated) && !/<\/svg>/i.test(generated)) {
        throw new ValidationError('Incomplete SVG', { imageError: IMAGE_ERROR_CODES.truncated })
      }
      try {
        const svg = sanitizeGeneratedSvg(generated, width, height)
        return {
          mimeType: 'image/svg+xml',
          base64: Buffer.from(svg, 'utf8').toString('base64'),
          revisedPrompt: null,
          fallbackModelId: input.modelId,
          fallbackKind: 'svg'
        }
      } catch {
        throw new ValidationError('Invalid SVG', { imageError: IMAGE_ERROR_CODES.invalidSvg })
      }
    }

    const apiKey =
      accountToken ?? (await resolveCredentialForTest(provider, target?.raw.apiKey, cancellation))
    if (!apiKey && provider.apiKey) {
      throw new ValidationError(
        'No API key resolved for this provider. Re-enter the key and save.',
        { imageError: IMAGE_ERROR_CODES.missingKey, modelId: input.modelId }
      )
    }

    const root = imageApiBaseUrl(provider.baseUrl)
    if (input.promptModel) {
      const details = await this.imageChatCompletion(
        await this.imageTarget(input.promptModel.providerKey, input.promptModel.modelId),
        input.prompt,
        'optimize',
        cancellation
      )
      if (cancellation?.aborted) throw imageCancelled()
      const combined = input.prompt + '\n\n' + details
      if (combined.length > 8000) {
        throw new ValidationError('Optimized prompt too long', {
          imageError: IMAGE_ERROR_CODES.longPrompt
        })
      }
      input.prompt = combined
    }
    const native = api === 'compatible' ? null : nativeImageRequest(api, input)
    const imageTool = caps.route === 'tool'
    const parseImage = native?.parse ?? (imageTool ? imageToolResultItem : imageResultItem)
    let endpoint: URL
    try {
      endpoint = new URL(root)
      let path = endpoint.pathname.replace(/\/+$/, '')
      if (api === 'openrouter') path = path.replace(/\/images$/, '')
      if (api === 'gemini') path = path.replace(/\/openai$/, '')
      if (api === 'dashscope') path = path.replace(/\/(?:compatible-mode|api)\/v1$/, '')
      const method = imageTool
        ? '/responses'
        : `/images/${input.sourceImage ? 'edits' : 'generations'}`
      endpoint.pathname = path + (native?.path ?? method)
    } catch {
      throw new ValidationError('Base URL must be a valid HTTP(S) URL')
    }
    if (!['http:', 'https:'].includes(endpoint.protocol)) {
      throw new ValidationError('Base URL must use HTTP or HTTPS')
    }
    const headers: Record<string, string> = { ...provider.headers }
    setHeaderIfMissing(headers, 'Accept', 'application/json')
    if (apiKey && api === 'gemini') setHeaderIfMissing(headers, 'x-goog-api-key', apiKey)
    else if (apiKey && provider.authHeader)
      setHeaderIfMissing(headers, 'Authorization', `Bearer ${apiKey}`)

    let sourceBytes: Uint8Array<ArrayBuffer> | null = null
    const maskBytes = input.maskImage ? decodeImageBase64(input.maskImage.base64) : null
    if (native || imageTool) {
      setHeaderIfMissing(headers, 'Content-Type', 'application/json')
    } else if (input.sourceImage) {
      sourceBytes = decodeImageBase64(input.sourceImage.base64)
      removeHeader(headers, 'Content-Type')
    } else {
      setHeaderIfMissing(headers, 'Content-Type', 'application/json')
    }

    const stepPlan = !gptImage && isStepPlanImageApi(root)
    const size = input.size ?? (stepPlan ? DEFAULT_COMPATIBLE_IMAGE_SIZE : undefined)
    const modelTimeout = (await this.readVideoModelConfig(input.providerKey, input.modelId))
      ?.timeoutMs
    const controller = new AbortController()
    const unbind = bindImageCancellation(controller, cancellation)
    const timer = setTimeout(
      () => controller.abort(),
      modelTimeout
        ? resolveMediaTimeoutMs(modelTimeout)
        : Math.min(provider.timeout ?? 120_000, 300_000)
    )
    try {
      for (let attempt = 1; attempt <= IMAGE_REQUEST_MAX_ATTEMPTS; attempt += 1) {
        if (cancellation?.aborted) throw imageCancelled()
        const body = sourceBytes
          ? createImageEditBody(input, sourceBytes, gptImage, stepPlan, maskBytes)
          : JSON.stringify(
              native?.body ??
                (imageTool
                  ? responsesImageBody(input)
                  : {
                      model: input.modelId,
                      prompt: input.prompt,
                      ...(size ? { size } : {}),
                      ...(input.quality ? { quality: input.quality } : {}),
                      ...(stepPlan
                        ? { response_format: 'b64_json', ...stepPlanImageDefaults() }
                        : {})
                    })
            )
        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal
        })
        const text = await response.text()
        if (!response.ok) {
          const detail = summarizeErrorBody(text)
          if (
            attempt < IMAGE_REQUEST_MAX_ATTEMPTS &&
            isRetryableImageFailure(response.status, text)
          ) {
            const delayMs = imageRetryDelayMs(response.headers.get('retry-after'), attempt)
            log.provider.warn('image request temporarily unavailable; retrying', {
              status: response.status,
              attempt,
              delayMs
            })
            await waitForImageRetry(delayMs, controller.signal)
            continue
          }
          const attempts = attempt > 1 ? ` after ${attempt} attempts` : ''
          const message = detail
            ? `Image request failed${attempts} (HTTP ${response.status}): ${detail}`
            : `Image request failed${attempts} (HTTP ${response.status})`
          const info = {
            imageError: IMAGE_ERROR_CODES.provider,
            status: response.status,
            detail
          }
          if (isRetryableImageFailure(response.status, text)) throw new NetworkError(message, info)
          throw new ValidationError(message, info)
        }
        if (text.length > 40_000_000)
          throw new ValidationError('Image response is too large', {
            imageError: IMAGE_ERROR_CODES.tooLarge
          })

        let payload: unknown
        try {
          payload = JSON.parse(text)
        } catch {
          throw new ValidationError('Image endpoint returned invalid JSON', {
            imageError: IMAGE_ERROR_CODES.noImage
          })
        }
        const item = parseImage(payload)
        if (item.base64) {
          const bytes = decodeImageBase64(item.base64)
          return {
            mimeType: resolveImageMimeType(bytes),
            base64: item.base64,
            revisedPrompt: item.revisedPrompt
          }
        }
        if (!item.url)
          throw new ValidationError('Image endpoint returned no image data', {
            imageError: IMAGE_ERROR_CODES.noImage
          })
        const remote = await fetchImageResult(item.url, controller.signal)
        return { ...remote, revisedPrompt: item.revisedPrompt }
      }
      throw new NetworkError('Image request failed after retries')
    } catch (error) {
      if (cancellation?.aborted) throw imageCancelled()
      if ((error as Error).name === 'AbortError')
        throw new ValidationError('Image request timed out', {
          imageError: IMAGE_ERROR_CODES.timeout
        })
      if (error instanceof ValidationError || error instanceof NetworkError) throw error
      throw new ValidationError(
        `Image request failed: ${redactSecretText((error as Error).message)}`,
        { imageError: IMAGE_ERROR_CODES.connection, modelId: input.modelId }
      )
    } finally {
      clearTimeout(timer)
      unbind()
    }
  }

  /** One explicitly chosen text model. Never pass the image provider's headers or key. */
  private async imageChatCompletion(
    target: Awaited<ReturnType<ProviderService['imageTarget']>>,
    prompt: string,
    operation: 'svg' | 'optimize',
    cancellation?: AbortSignal,
    sourceImage?: ImageModelRequest['sourceImage']
  ): Promise<string> {
    if (cancellation?.aborted) throw imageCancelled()
    const svg = operation === 'svg'
    if (
      !target?.model ||
      !canOptimizeImagePrompt(target.model.id, target.protocol, target.provider.baseUrl) ||
      (svg && !isChatImageModel(target.model.id))
    ) {
      throw new ValidationError('Select a configured chat model', {
        imageError: IMAGE_ERROR_CODES.wrongMode
      })
    }
    const { provider, model, raw } = target
    const modelId = model.id
    const endpoint = new URL(imageApiBaseUrl(provider.baseUrl))
    if (!['http:', 'https:'].includes(endpoint.protocol))
      throw new ValidationError('Base URL must use HTTP or HTTPS')
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions'
    const apiKey = await resolveCredentialForTest(provider, raw.apiKey, cancellation)
    if (!apiKey && provider.apiKey) {
      throw new ValidationError('No API key resolved for this provider', {
        imageError: IMAGE_ERROR_CODES.missingKey,
        modelId
      })
    }
    const headers: Record<string, string> = { ...provider.headers }
    setHeaderIfMissing(headers, 'Accept', 'application/json')
    removeHeader(headers, 'Content-Type')
    setHeaderIfMissing(headers, 'Content-Type', 'application/json')
    if (apiKey && provider.authHeader)
      setHeaderIfMissing(headers, 'Authorization', `Bearer ${apiKey}`)
    const content = sourceImage
      ? [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: `data:${sourceImage.mimeType};base64,${sourceImage.base64}` }
          }
        ]
      : prompt
    const system = svg
      ? 'You create safe, self-contained SVG illustrations. Return SVG markup only.'
      : 'Write a short visual brief to complement the user’s image prompt. Preserve the requested subject, composition, style, dimensions, and constraints. Add only compatible details for lighting, color, materials, and framing. Reply in the user’s language with only the additional directions, under 120 words. Do not output code or SVG.'
    const controller = new AbortController()
    const unbind = bindImageCancellation(controller, cancellation)
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(provider.timeout ?? 300_000, 300_000)
    )
    try {
      if (controller.signal.aborted) throw imageCancelled()
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId,
          stream: false,
          max_tokens: Math.min(
            raw.modelOverrides?.[modelId]?.maxTokens ?? model.maxTokens ?? Infinity,
            svg ? 32_000 : 2048
          ),
          ...(isChatImageModel(modelId) ? { reasoning_effort: 'low' } : {}),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content }
          ]
        }),
        signal: controller.signal
      })
      const text = await response.text()
      if (cancellation?.aborted) throw imageCancelled()
      if (!response.ok) {
        throw new ValidationError('Chat request failed', {
          imageError: IMAGE_ERROR_CODES.provider,
          status: response.status,
          detail: summarizeErrorBody(text),
          modelId
        })
      }
      if (text.length > 2_000_000)
        throw new ValidationError('Chat response too large', {
          imageError: IMAGE_ERROR_CODES.tooLarge
        })
      const payload = JSON.parse(text) as unknown
      const choices = asRecord(payload)?.choices
      const reason = Array.isArray(choices) ? asRecord(choices[0])?.finish_reason : null
      if (reason === 'length' || reason === 'max_tokens') {
        throw new ValidationError('Model output truncated', {
          imageError: svg ? IMAGE_ERROR_CODES.truncated : IMAGE_ERROR_CODES.optimizeFailed
        })
      }
      if (reason === 'content_filter')
        throw new ValidationError('Output filtered', { imageError: IMAGE_ERROR_CODES.filtered })
      const generated = extractChatCompletionText(payload, svg)
      if (!generated || (!svg && /<svg\b/i.test(generated))) {
        throw new ValidationError('Missing output', {
          imageError: svg ? IMAGE_ERROR_CODES.invalidSvg : IMAGE_ERROR_CODES.optimizeFailed
        })
      }
      return generated
    } catch (error) {
      if (cancellation?.aborted) throw imageCancelled()
      if (controller.signal.aborted)
        throw new ValidationError('Request timed out', { imageError: IMAGE_ERROR_CODES.timeout })
      if (error instanceof ValidationError) throw error
      throw new ValidationError('Chat request failed', {
        imageError: svg ? IMAGE_ERROR_CODES.svgFailed : IMAGE_ERROR_CODES.optimizeFailed
      })
    } finally {
      clearTimeout(timer)
      unbind()
    }
  }

  async testConnection(
    input: {
      providerKey?: string
      modelId?: string
      draft?: ProviderModelDiscoveryInput
    },
    cancellation?: AbortSignal
  ): Promise<ConnectionTestResult> {
    const providerKey = input.providerKey ?? input.draft?.existingProviderKey ?? ''
    const started = performance.now()
    const snapshot = await this.config.read()
    const nativeProvider = Object.hasOwn(snapshot.models.providers, providerKey)
      ? snapshot.models.providers[providerKey]
      : undefined
    const metadata = await this.metadata.read()
    const existing = nativeProvider
      ? providerToDomain(providerKey, nativeProvider, metadata.providers[providerKey])
      : null
    const provider = input.draft ? { ...input.draft, defaultModelId: null } : existing
    const modelId =
      input.modelId?.trim() || provider?.defaultModelId || nativeProvider?.models?.[0]?.id
    const modelApi = input.draft
      ? null
      : (nativeProvider?.models?.find((model) => model.id === modelId)?.api ?? nativeProvider?.api)
    const protocol = modelApi && isProtocolId(modelApi) ? modelApi : (provider?.protocol ?? null)
    const network: ProviderNetworkDiagnostic = {
      proxyMode: provider?.advanced?.proxy?.mode ?? 'auto',
      transport: null
    }
    let endpoint: string | null = null
    let httpStatus: number | null = null
    let upstreamError: ProviderUpstreamDiagnostic | undefined
    const secrets = new Set<string>()
    const safe = (value: string) => {
      for (const secret of secrets) {
        if (!secret) continue
        value = value
          .replaceAll(secret, '[redacted]')
          .replaceAll(encodeURIComponent(secret), '[redacted]')
      }
      return redactSecretText(value)
    }
    const result = (status: ConnectionTestStatus, errorCode?: string): ConnectionTestResult => ({
      ok: status === 'success',
      status,
      providerKey: providerKey ? safe(providerKey) : null,
      modelId: modelId ? safe(modelId) : null,
      protocol,
      endpoint: endpoint ? safe(endpoint) : null,
      network,
      httpStatus,
      latencyMs: Math.round(performance.now() - started),
      message: connectionHints[status],
      ...(errorCode ? { errorCode } : {}),
      ...(upstreamError ? { upstreamError } : {})
    })
    if (cancellation?.aborted) return result('cancelled')
    if (!provider || !protocol) return result('unknown_error')
    if (modelApi && !isProtocolId(modelApi)) return result('protocol_error')
    if (!modelId) return result('model_not_found')

    const root = URL.parse(provider.baseUrl)
    if (!root || !['http:', 'https:'].includes(root.protocol) || root.username || root.password)
      return result('endpoint_error')

    for (const [name, value] of Object.entries(provider.headers)) {
      if (/(?:authorization|cookie|key|token|secret|password)/i.test(name)) {
        secrets.add(value)
        secrets.add(value.replace(/^Bearer\s+/i, ''))
      }
    }
    if (nativeProvider?.apiKey) secrets.add(nativeProvider.apiKey)
    if (input.draft?.apiKey?.literal) secrets.add(input.draft.apiKey.literal)
    const configuredQuery = new URLSearchParams(root.search)
    root.search = ''
    root.hash = ''
    const baseUrl = normalizeProviderBaseUrl(root.href).url

    // A video model speaks an async task API, not Chat Completions. Probing it
    // through the chat path reports a false `model_not_found`, so the video
    // router answers instead — read-only, using the same route it generates with.
    // The block comes from this test's own snapshot, so one read covers both the
    // endpoint and what the model expects.
    const videoConfig = videoConfigFromSnapshot(
      snapshot.models.providers,
      providerKey,
      modelId,
      metadata.models[`${providerKey}::${modelId}`]
    )
    const declaredVideo = declaredVideoCapabilities(videoConfig)
    if (
      !input.draft &&
      this.videoProbe &&
      isVideoStudioModel({
        modelId,
        capabilities: { video: declaredVideo }
      })
    ) {
      const deadline = AbortSignal.timeout(Math.min(provider.timeout ?? 30_000, 120_000))
      const signal = cancellation ? AbortSignal.any([cancellation, deadline]) : deadline
      try {
        const probe = await this.videoProbe.test({ providerKey, modelId }, signal)
        httpStatus = probe.httpStatus
        endpoint = probe.endpoint
        network.transport = 'node_fetch'
        return result(probe.rejection === 'rejected' ? 'success' : 'invalid_response')
      } catch (error) {
        return result(classifyConnectionError(error, signal, deadline).status)
      }
    }
    const savedChatCompatibility = [
      nativeProvider?.modelOverrides?.[modelId]?.compat?.maxTokensField,
      nativeProvider?.models?.find((model) => model.id === modelId)?.compat?.maxTokensField,
      nativeProvider?.compat?.maxTokensField
    ].find((field) => field === 'max_tokens' || field === 'max_completion_tokens')
    const maxTokensField =
      existing && URL.parse(existing.baseUrl)?.origin === root.origin && savedChatCompatibility
        ? savedChatCompatibility
        : root.origin === OPENAI_API_ORIGIN
          ? 'max_completion_tokens'
          : 'max_tokens'
    const websocket =
      protocol === 'openai-responses' && provider.advanced?.responsesWebSocket === true
    const probe = buildChatProbe(
      protocol,
      baseUrl,
      modelId,
      null,
      provider.authHeader,
      maxTokensField
    )
    const target = new URL(probe.url)
    if (websocket) target.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:'
    endpoint = target.href

    const deadline = AbortSignal.timeout(Math.min(provider.timeout ?? 30_000, 120_000))
    const signal = cancellation ? AbortSignal.any([cancellation, deadline]) : deadline
    let release: (() => void) | undefined
    try {
      let apiKey: string | null
      try {
        apiKey = input.draft
          ? await resolveDiscoveryCredential(
              input.draft.apiKey,
              existing,
              root,
              nativeProvider?.apiKey,
              signal
            )
          : existing && !existing.localNoAuth
            ? await resolveCredentialForTest(existing, nativeProvider?.apiKey, signal)
            : null
      } catch {
        signal.throwIfAborted()
        return result('auth_error')
      }
      signal.throwIfAborted()
      if (apiKey) secrets.add(apiKey)
      if (!apiKey && provider.apiKey) return result('auth_error')

      const authorized = buildChatProbe(
        protocol,
        baseUrl,
        modelId,
        apiKey,
        provider.authHeader,
        maxTokensField
      )
      const requestUrl = new URL(authorized.url)
      for (const [key, value] of requestUrl.searchParams) configuredQuery.set(key, value)
      requestUrl.search = configuredQuery.toString()
      const headers = {
        ...provider.headers,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authorized.headers
      }
      if (provider.advanced?.authMode && apiKey && protocol !== 'google-generative-ai')
        setHeaderIfMissing(headers, 'x-api-key', apiKey)
      const outgoing = applyProviderHeaders(headers, provider.advanced, protocol)
      const body = applyProviderBody(authorized.body, provider.advanced?.extraBody)
      release = await this.requestSlot(providerKey, provider.advanced, signal)
      const response = await fetchProvider(
        requestUrl.href,
        {
          method: 'POST',
          headers: Object.fromEntries(
            Object.entries(outgoing).filter((entry): entry is [string, string] => entry[1] !== null)
          ),
          body: JSON.stringify(body),
          redirect: 'error',
          signal
        },
        provider.advanced?.proxy,
        network,
        websocket ? { ...body, stream: true } : undefined
      )
      const upgraded = websocket && response.headers.get('content-type') === 'text/event-stream'
      httpStatus = upgraded ? 101 : response.status
      if (websocket && response.ok && !upgraded) {
        await response.body?.cancel().catch(() => {})
        return result('protocol_error')
      }
      if (!response.ok) {
        if (
          [400, 403, 404, 422, 429].includes(response.status) &&
          /\bjson\b/i.test(response.headers.get('content-type') ?? '')
        ) {
          const payload = await readBoundedJson(response, 16 * 1024).catch(() => undefined)
          signal.throwIfAborted()
          upstreamError = upstreamProbeDiagnostic(payload)
        } else await response.body?.cancel().catch(() => {})
        return result(classifyConnectionHttp(response.status, upstreamError))
      }
      const responseText = await readBoundedText(response, 512 * 1024)
      return result(classifyProbeBody(responseText, protocol, websocket))
    } catch (error) {
      if (error instanceof ProviderQueueError) return result('rate_limited')
      const failure = classifyConnectionError(error, signal, deadline)
      httpStatus ??= failure.httpStatus ?? null
      return result(failure.status, failure.errorCode)
    } finally {
      release?.()
    }
  }

  private parseForm(raw: unknown): ProviderForm {
    const r = providerFormSchema.safeParse(raw)
    if (!r.success) {
      throw new ValidationError('Invalid provider form', { issues: r.error.issues })
    }
    const data = r.data
    const { url } = normalizeProviderBaseUrl(data.baseUrl)
    return { ...data, baseUrl: url }
  }

  /** Pi streams with model.api; provider.api is only the fallback. */
  /** Keep the endpoint, credential and protocol bound to the same configuration snapshot. */
  private async imageTarget(key: string, modelId: string) {
    const { models } = await this.config.read()
    if (key === FREE_PROVIDER_KEY || !Object.hasOwn(models.providers, key)) return null
    const raw = models.providers[key]
    if (!raw) return null
    const provider = providerToDomain(key, raw, (await this.metadata.read()).providers[key])
    const model = raw.models?.find((entry) => entry.id === modelId)
    const protocol = model?.api && isProtocolId(model.api) ? model.api : provider.protocol
    return { provider, model, protocol, raw }
  }

  private async persistSecret({
    key,
    apiKey,
    baseUrl
  }: Pick<ProviderForm, 'key' | 'apiKey' | 'baseUrl'>): Promise<string | null> {
    if (apiKey?.kind === 'literal' && apiKey.literal) {
      const id = `prov-${key}-${randomBytes(4).toString('hex')}`
      await secretStore.setProviderSecret(id, apiKey.literal, baseUrl)
      return id
    }
    return null
  }
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const IMAGE_REQUEST_MAX_ATTEMPTS = 4
const IMAGE_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const
const MAX_IMAGE_RETRY_AFTER_MS = 15_000

function createImageEditBody(
  input: {
    modelId: string
    prompt: string
    size?: string
    quality?: string
    sourceImage?: { mimeType: string; fileName: string }
  },
  bytes: Uint8Array<ArrayBuffer>,
  gptImage: boolean,
  stepPlan: boolean,
  maskBytes: Uint8Array<ArrayBuffer> | null = null
): FormData {
  const form = new FormData()
  form.set('model', input.modelId)
  form.set('prompt', input.prompt)
  form.set(
    'image',
    new Blob([bytes], { type: input.sourceImage!.mimeType }),
    input.sourceImage!.fileName
  )
  if (maskBytes) form.set('mask', new Blob([maskBytes], { type: 'image/png' }), 'mask.png')
  if (gptImage) {
    if (input.size) form.set('size', input.size)
    if (input.quality) form.set('quality', input.quality)
  } else if (stepPlan) {
    form.set('response_format', 'b64_json')
  }
  if (stepPlan) {
    for (const [key, value] of Object.entries(stepPlanImageDefaults())) {
      form.set(key, String(value))
    }
  }
  return form
}

function isStepPlanImageApi(root: string): boolean {
  try {
    const url = new URL(root)
    return (
      url.hostname.toLowerCase() === 'api.stepfun.com' &&
      url.pathname.replace(/\/+$/, '') === '/step_plan/v1'
    )
  } catch {
    return false
  }
}

function stepPlanImageDefaults(): {
  cfg_scale: number
  steps: number
  seed: number
  text_mode: boolean
} {
  return {
    cfg_scale: 1,
    steps: 8,
    seed: 1,
    text_mode: false
  }
}

function isRetryableImageFailure(status: number, body: string): boolean {
  if (![429, 500, 502, 503, 504].includes(status)) return false
  if (status !== 429) return true
  return !/(AccountQuotaExceeded|insufficient_quota|quota\s+exceeded|余额不足|配额.*(?:耗尽|超出))/i.test(
    body
  )
}

function imageRetryDelayMs(retryAfter: string | null, attempt: number): number {
  if (retryAfter) {
    const seconds = Number(retryAfter)
    const parsed = Number.isFinite(seconds) ? seconds * 1_000 : Date.parse(retryAfter) - Date.now()
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(parsed, MAX_IMAGE_RETRY_AFTER_MS)
    }
  }
  return IMAGE_RETRY_DELAYS_MS[attempt - 1] ?? IMAGE_RETRY_DELAYS_MS.at(-1)!
}

async function waitForImageRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(done, delayMs)
    signal.addEventListener('abort', aborted, { once: true })

    function done(): void {
      signal.removeEventListener('abort', aborted)
      resolve()
    }

    function aborted(): void {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
  })
}

function decodeImageBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new ValidationError('Invalid image data')
  const buffer = Buffer.from(value, 'base64')
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new ValidationError('Image must be between 1 byte and 20 MB')
  }
  return Uint8Array.from(buffer)
}

function removeHeader(headers: Record<string, string>, name: string): void {
  const key = Object.keys(headers).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase()
  )
  if (key) delete headers[key]
}

function responsesImageBody(input: ImageModelRequest): Record<string, unknown> {
  const tool = {
    model: input.modelId,
    tools: [
      {
        type: 'image_generation',
        ...(input.size ? { size: input.size } : {}),
        ...(input.quality ? { quality: input.quality } : {})
      }
    ],
    tool_choice: { type: 'image_generation' }
  }
  if (!input.sourceImage) return { ...tool, input: input.prompt }
  return {
    ...tool,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: input.prompt },
          {
            type: 'input_image',
            image_url: `data:${input.sourceImage.mimeType};base64,${input.sourceImage.base64}`
          }
        ]
      }
    ]
  }
}

function imageToolResultItem(payload: unknown): {
  base64: string | null
  url: string | null
  revisedPrompt: string | null
} {
  const output = asRecord(payload)?.output
  if (!Array.isArray(output)) return { base64: null, url: null, revisedPrompt: null }
  for (const entry of output) {
    const item = asRecord(entry)
    if (item?.type !== 'image_generation_call' || typeof item.result !== 'string' || !item.result) {
      continue
    }
    return {
      base64: item.result,
      url: null,
      revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : null
    }
  }
  return { base64: null, url: null, revisedPrompt: null }
}

function imageCancelled(): ValidationError {
  return new ValidationError('Image generation cancelled', { cancelled: true })
}

function bindImageCancellation(controller: AbortController, cancellation?: AbortSignal): () => void {
  if (!cancellation) return () => {}
  const abort = () => controller.abort()
  if (cancellation.aborted) {
    abort()
    return () => {}
  }
  cancellation.addEventListener('abort', abort, { once: true })
  return () => cancellation.removeEventListener('abort', abort)
}

function imageResultItem(payload: unknown): {
  base64: string | null
  url: string | null
  revisedPrompt: string | null
} {
  const first = Array.isArray((payload as { data?: unknown })?.data)
    ? (payload as { data: unknown[] }).data[0]
    : null
  if (!first || typeof first !== 'object') {
    return { base64: null, url: null, revisedPrompt: null }
  }
  const item = first as Record<string, unknown>
  return {
    base64: typeof item.b64_json === 'string' ? item.b64_json : null,
    url: typeof item.url === 'string' ? item.url : null,
    revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : null
  }
}

async function fetchImageResult(
  rawUrl: string,
  signal: AbortSignal
): Promise<{ mimeType: string; base64: string }> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new ValidationError('Image endpoint returned an invalid image URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new ValidationError('Image endpoint returned an unsupported image URL')
  }
  const response = await fetch(url, { signal })
  if (!response.ok)
    throw new ValidationError(`Failed to download generated image (HTTP ${response.status})`)
  const declaredLength = Number(response.headers.get('content-length') ?? 0)
  if (declaredLength > MAX_IMAGE_BYTES) throw new ValidationError('Generated image is too large')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new ValidationError('Generated image must be between 1 byte and 20 MB')
  }
  return {
    // Some providers serve a generated image as `application/octet-stream`, so
    // the declared type is only used when the bytes cannot be identified.
    mimeType: resolveImageMimeType(bytes, response.headers.get('content-type')),
    base64: Buffer.from(bytes).toString('base64')
  }
}

async function resolveDiscoveryCredential(
  draft: ProviderForm['apiKey'],
  existing: ProviderProfile | null,
  url: URL,
  savedLiteral?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!draft) return null
  const usesSavedKey =
    draft.kind === 'stored' ||
    draft.kind === 'command' ||
    (draft.kind === 'literal' && !draft.literal?.trim())
  if (usesSavedKey && existing && url.origin !== URL.parse(existing.baseUrl)?.origin)
    throw new ValidationError('Enter a credential for the new endpoint')
  if (draft.kind === 'literal') {
    const literal = draft.literal?.trim()
    return literal || (existing ? resolveCredentialForTest(existing, savedLiteral, signal) : null)
  }
  if (draft.kind === 'env') {
    const name = draft.envRef
      ?.trim()
      .replace(/^\$\{?/, '')
      .replace(/\}$/, '')
    if (!name) return null
    const value = process.env[name]?.trim()
    if (!value) throw new ValidationError(`Environment variable is empty or missing: ${name}`)
    return value
  }
  if (draft.kind === 'stored') {
    if (!existing) throw new ValidationError('Save the API key before discovering models')
    return resolveCredentialForTest(existing, savedLiteral, signal)
  }
  if (draft.kind === 'command') {
    if (
      !existing ||
      existing.apiKey?.kind !== 'command' ||
      existing.apiKey.command !== draft.command
    ) {
      throw new ValidationError(
        'Save the provider before using a command credential to discover models'
      )
    }
    return resolveCredentialForTest(existing, savedLiteral, signal)
  }
  return null
}

const MISSING_MODEL_CATALOG_STATUSES = new Set([404, 405, 501])

function isMissingModelCatalogStatus(status: number): boolean {
  return MISSING_MODEL_CATALOG_STATUSES.has(status)
}

function anthropicAuthHeaders(apiKey: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'anthropic-version': '2023-06-01' }
  if (!apiKey) return headers
  // Native Anthropic wants x-api-key; Volcengine / many CN gateways want Bearer.
  headers['x-api-key'] = apiKey
  headers.Authorization = `Bearer ${apiKey}`
  return headers
}

function openaiAuthHeaders(apiKey: string | null): Record<string, string> {
  if (!apiKey) return {}
  return { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey }
}

function buildModelListRequest(
  protocol: ProviderModelDiscoveryInput['protocol'],
  root: URL,
  apiKey: string | null,
  authHeader: boolean
): { url: URL; headers: Record<string, string> } {
  const url = new URL(root.toString())
  const headers: Record<string, string> = {}
  const path = url.pathname.replace(/\/+$/, '')

  if (protocol === 'anthropic-messages') {
    url.pathname = `${path.endsWith('/v1') ? path : `${path}/v1`}/models`
    url.searchParams.set('limit', '100')
    Object.assign(headers, anthropicAuthHeaders(apiKey))
    return { url, headers }
  }

  const isOpenRouter = root.hostname === 'openrouter.ai' || root.hostname.endsWith('.openrouter.ai')
  url.pathname = `${path}/models${isOpenRouter && apiKey && authHeader ? '/user' : ''}`
  if (protocol === 'google-generative-ai') {
    url.searchParams.set('pageSize', '1000')
    if (apiKey) url.searchParams.set('key', apiKey)
  } else if (apiKey && authHeader) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  return { url, headers }
}

/**
 * Anthropic-compatible CN gateways (Volcengine Ark Agent/Coding Plan) implement
 * POST /v1/messages but not GET /v1/models. Try OpenAI-style siblings before failing.
 */
function buildModelListCandidates(
  protocol: ProviderModelDiscoveryInput['protocol'],
  root: URL,
  apiKey: string | null,
  authHeader: boolean
): { url: URL; headers: Record<string, string> }[] {
  const primary = buildModelListRequest(protocol, root, apiKey, authHeader)
  if (protocol !== 'anthropic-messages') return [primary]

  const path = root.pathname.replace(/\/+$/, '')
  const candidates = [primary]
  const seen = new Set([primary.url.pathname])
  const openaiHeaders = openaiAuthHeaders(apiKey)

  const push = (pathname: string): void => {
    if (seen.has(pathname)) return
    seen.add(pathname)
    const url = new URL(root.toString())
    url.pathname = pathname
    candidates.push({ url, headers: openaiHeaders })
  }

  push(`${path}/models`)
  if (/(?:^|\/)api\/(?:plan|coding)$/i.test(path)) {
    push(`${path}/v3/models`)
  }
  return candidates
}

function nextModelListPage(
  protocol: ProviderModelDiscoveryInput['protocol'],
  currentUrl: URL,
  payload: unknown
): URL | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const page = payload as Record<string, unknown>
  const next = new URL(currentUrl.toString())

  if (protocol === 'google-generative-ai') {
    const token = page.nextPageToken
    if (typeof token !== 'string' || !token) return null
    next.searchParams.set('pageToken', token)
    return next
  }

  if (protocol === 'anthropic-messages' && page.has_more === true) {
    const data = Array.isArray(page.data) ? page.data : []
    const lastItem = data.at(-1)
    const lastId =
      typeof page.last_id === 'string'
        ? page.last_id
        : lastItem && typeof lastItem === 'object' && typeof lastItem.id === 'string'
          ? lastItem.id
          : ''
    if (!lastId) return null
    next.searchParams.set('after_id', lastId)
    return next
  }
  return null
}

function parseDiscoveredModels(payload: unknown): DiscoveredProviderModel[] {
  let entries: unknown[] = []
  if (Array.isArray(payload)) {
    entries = payload
  } else if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>
    if (Array.isArray(record.data)) entries = record.data
    else if (Array.isArray(record.models)) entries = record.models
  }

  const models: DiscoveredProviderModel[] = []
  for (const entry of entries) {
    if (typeof entry === 'string') {
      const id = entry.trim().replace(/^models\//, '')
      if (id && id.length <= 256) models.push({ id, name: id })
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Record<string, unknown>
    const rawId =
      typeof item.id === 'string' ? item.id : typeof item.name === 'string' ? item.name : ''
    const id = rawId.trim().replace(/^models\//, '')
    if (!id || id.length > 256) continue
    const rawName =
      typeof item.display_name === 'string'
        ? item.display_name
        : typeof item.displayName === 'string'
          ? item.displayName
          : typeof item.id === 'string' && typeof item.name === 'string'
            ? item.name
            : id
    const name = rawName.trim().slice(0, 256) || id
    const input = parseDiscoveredModelInput(item)
    const thinkingLevels = discoveredThinkingLevels(item)
    const top = asRecord(item.top_provider)
    // A prompt-only limit (e.g. Google's inputTokenLimit) is not a context window.
    const contextWindow = tokenLimit(
      item.context_window,
      item.contextWindow,
      item.context_length,
      item.context_size,
      item.max_context_length,
      item.max_model_len,
      top?.context_length
    )
    const maxOutputTokens = tokenLimit(
      item.max_output_tokens,
      item.maxOutputTokens,
      item.outputTokenLimit,
      item.max_completion_tokens,
      top?.max_completion_tokens,
      item.max_output,
      item.max_tokens
    )
    models.push({
      id,
      name,
      ...(input && { input }),
      ...(thinkingLevels && { thinkingLevels }),
      ...(contextWindow && { contextWindow }),
      ...(maxOutputTokens && { maxOutputTokens })
    })
  }
  return models
}

function tokenLimit(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number =>
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
  )
}

function discoveredThinkingLevels(
  item: Record<string, unknown>
): DiscoveredProviderModel['thinkingLevels'] {
  const reasoning = asRecord(item.reasoning)
  const option = Array.isArray(item.reasoning_options)
    ? item.reasoning_options.map(asRecord).find((entry) => entry?.type === 'effort')
    : undefined
  const efforts = reasoning?.supported_efforts ?? option?.values
  if (!Array.isArray(efforts) || !efforts.length) return undefined
  // OpenRouter and Vercel enumerate the wire values. An omitted level
  // must stay disabled, especially "off" on mandatory reasoning models.
  const levels: DiscoveredProviderModel['thinkingLevels'] = {}
  for (const level of PI_THINKING_LEVELS) {
    const value = level === 'off' && efforts.includes('none') ? 'none' : level
    levels[level] =
      efforts.includes(value) && !(level === 'off' && reasoning?.mandatory === true) ? value : null
  }
  return levels
}

function parseDiscoveredModelInput(
  item: Record<string, unknown>
): Array<'text' | 'image'> | undefined {
  const architecture = asRecord(item.architecture)
  const capabilities = asRecord(item.capabilities)
  const candidates = [
    item.input,
    typeof item.input_modalities === 'string'
      ? item.input_modalities.split(',')
      : item.input_modalities,
    item.inputModalities,
    item.supported_input_modalities,
    asRecord(item.modalities)?.input,
    architecture?.input_modalities,
    architecture?.inputModalities,
    capabilities?.input_modalities,
    capabilities?.inputModalities
  ]
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue
    const values = candidate.filter((value): value is string => typeof value === 'string')
    if (values.length === 0) continue
    const supportsImage = values.some((value) => /image|vision/i.test(value))
    return supportsImage ? ['text', 'image'] : ['text']
  }

  const vision = capabilities?.vision ?? capabilities?.image ?? capabilities?.multimodal
  if (Array.isArray(item.capabilities) && item.capabilities.includes('vision'))
    return ['text', 'image']
  if (typeof vision === 'boolean') return vision ? ['text', 'image'] : ['text']
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function parseRecord(text: string) {
  try {
    return asRecord(JSON.parse(text))
  } catch {
    return undefined
  }
}

function setHeaderIfMissing(headers: Record<string, string>, name: string, value: string): void {
  if (!Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase())) {
    headers[name] = value
  }
}

function applyProviderModelLimits(
  provider: PiProviderConfig,
  next: ProviderProfile['advanced'],
  previous?: ProviderProfile['advanced']
): PiProviderConfig {
  if (
    !next?.contextWindows &&
    !next?.outputLimits &&
    !previous?.contextWindows &&
    !previous?.outputLimits
  )
    return provider
  const modelOverrides = { ...provider.modelOverrides }
  for (const model of provider.models ?? []) {
    const override = { ...modelOverrides[model.id] }
    const contextWindow = modelLimit(next?.contextWindows, model.id)
    const maxTokens = modelLimit(next?.outputLimits, model.id)
    if (contextWindow !== undefined) override.contextWindow = contextWindow
    else if (override.contextWindow === modelLimit(previous?.contextWindows, model.id))
      delete override.contextWindow
    if (maxTokens !== undefined) override.maxTokens = maxTokens
    else if (override.maxTokens === modelLimit(previous?.outputLimits, model.id))
      delete override.maxTokens
    if (Object.keys(override).length) modelOverrides[model.id] = override
    else delete modelOverrides[model.id]
  }
  return { ...provider, modelOverrides }
}

function buildChatProbe(
  protocol: string,
  root: string,
  modelId: string,
  apiKey: string | null,
  authHeader: boolean,
  maxTokensField: 'max_tokens' | 'max_completion_tokens'
): { url: string; body: Record<string, unknown>; headers: Record<string, string> } {
  const headers: Record<string, string> = {}

  if (protocol === 'anthropic-messages') {
    // Anthropic SDK / Claude Code / CC Switch append `/v1/messages` to the base.
    // Volcengine Agent Plan expects the same: …/api/plan/v1/messages
    // Auth: native Anthropic uses x-api-key; Volcengine & many gateways want Bearer.
    // Send both when we have a key so either style works.
    headers['anthropic-version'] = '2023-06-01'
    if (apiKey) {
      headers['x-api-key'] = apiKey
      if (authHeader) headers.Authorization = `Bearer ${apiKey}`
    }
    return {
      url: `${root}${root.endsWith('/v1') ? '/messages' : '/v1/messages'}`,
      headers,
      body: {
        model: modelId,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }]
      }
    }
  }

  if (protocol === 'openai-responses') {
    if (apiKey && authHeader) headers.Authorization = `Bearer ${apiKey}`
    return {
      url: `${root}/responses`,
      headers,
      body: {
        model: modelId,
        max_output_tokens: 16,
        input: 'ping'
      }
    }
  }

  if (protocol === 'google-generative-ai') {
    const encoded = encodeURIComponent(modelId)
    const qs = apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
    return {
      url: `${root}/models/${encoded}:generateContent${qs}`,
      headers,
      body: {
        contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
        generationConfig: { maxOutputTokens: 1 }
      }
    }
  }

  // openai-completions (default) — same path Pi uses for chat
  if (apiKey && authHeader) headers.Authorization = `Bearer ${apiKey}`
  return {
    url: `${root}/chat/completions`,
    headers,
    body: {
      model: modelId,
      [maxTokensField]: maxTokensField === 'max_completion_tokens' ? 32 : 1,
      stream: false,
      messages: [{ role: 'user', content: 'ping' }]
    }
  }
}

function summarizeErrorBody(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; type?: string; code?: string | number }
      message?: string
    }
    const msg = json.error?.message ?? json.message
    if (msg) return redactSecretText(String(msg).slice(0, 240))
  } catch {
    // not JSON
  }
  return redactSecretText(trimmed.replace(/\s+/g, ' ').slice(0, 240))
}

/**
 * Resolve a credential for connection tests only (Main process).
 * Never returns values to the renderer. Supports stored / env / command kinds.
 */
async function resolveCredentialForTest(
  provider: ProviderProfile,
  literal?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (provider.apiKeyRef) {
    const secret = await secretStore.getProviderSecret(
      provider.apiKeyRef,
      provider.baseUrl,
      !!managedProviderSecretId(literal)
    )
    if (secret) return secret
  }
  const spec = provider.apiKey
  if (!spec) return null
  if (spec.kind === 'literal' && literal && !literal.startsWith('$') && !literal.startsWith('!'))
    return literal
  if (spec.kind === 'env' && spec.envRef) {
    const name = spec.envRef.replace(/^\$\{?/, '').replace(/\}$/, '')
    return process.env[name] ?? null
  }
  if (spec.kind === 'command' && spec.command) {
    const cmd = spec.command.startsWith('!') ? spec.command.slice(1) : spec.command
    // Prefer execFile with argv split for keychain; otherwise use shell:false + token split.
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const execFileP = promisify(execFile)
    const parts = cmd.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((p) => p.replace(/^"|"$/g, '')) ?? []
    if (parts.length === 0) return null
    const [bin, ...args] = parts
    const { stdout } = await execFileP(bin!, args, {
      timeout: 8000,
      signal,
      env: process.env,
      maxBuffer: 64 * 1024
    })
    return String(stdout).trim() || null
  }
  return null
}

function accountImageProvider(providerKey: string): ProviderProfile {
  const now = Date.now()
  return {
    id: providerKey,
    key: providerKey,
    name: 'Codex',
    displayName: 'Codex',
    enabled: true,
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    apiKeyRef: null,
    apiKey: null,
    headers: {},
    authHeader: true,
    timeout: null,
    defaultModelId: null,
    modelCount: 0,
    createdAt: now,
    updatedAt: now
  }
}

function ensureDefaultModel(
  provider: import('@shared/types/pi').PiProviderConfig,
  defaultModelId: string | null,
  protocol: import('@shared/constants/protocols').ProtocolId,
  catalogModel: {
    id: string
    name: string
    contextWindow: number | null
    maxOutputTokens: number | null
    input?: ('text' | 'image')[]
  } | null,
  providerKey?: string
): import('@shared/types/pi').PiProviderConfig {
  const id = defaultModelId?.trim()
  if (!id) return provider
  const models = [...(provider.models ?? [])]
  const catalog = catalogModel?.id === id ? catalogModel : null
  const defaults = findModelPreset(
    id,
    findProviderPreset({ key: providerKey, protocol, baseUrl: provider.baseUrl })
  )
  const existingIndex = models.findIndex((model) => model.id === id)
  if (existingIndex >= 0) {
    const existing = models[existingIndex]!
    models[existingIndex] = {
      ...existing,
      name: existing.name || catalog?.name || id,
      contextWindow: existing.contextWindow ?? catalog?.contextWindow ?? defaults?.contextWindow,
      maxTokens: existing.maxTokens ?? catalog?.maxOutputTokens ?? defaults?.maxOutputTokens,
      input:
        existing.input ?? catalog?.input ?? (defaults?.input ? [...defaults.input] : undefined),
      reasoning: existing.reasoning ?? defaults?.reasoning,
      thinkingLevelMap: existing.thinkingLevelMap ?? defaults?.thinkingLevels
    }
    return { ...provider, models }
  }
  models.push(
    domainModelToPi(
      undefined,
      {
        modelId: id,
        displayName: catalog?.name || defaults?.name || id,
        protocol,
        reasoning: defaults?.reasoning ?? false,
        vision: catalog?.input?.includes('image') ?? defaults?.input?.includes('image') ?? false,
        ...initialModelLimits(catalog, defaults),
        thinkingLevels: defaults?.thinkingLevels
      },
      protocol
    )
  )
  return { ...provider, models }
}

function seedOfficialModels(provider: PiProviderConfig, form: ProviderForm): PiProviderConfig {
  const group = getOfficialModelGroup(form)
  if (!group || !form.defaultModelId) return provider
  const existing = new Set(provider.models?.map((model) => model.id))
  const recommended = officialModelGroups[group].preset.models
  if (!recommended.some((model) => model.id === form.defaultModelId)) return provider
  return {
    ...provider,
    models: [
      ...(provider.models ?? []),
      ...recommended
        .filter((model) => !existing.has(model.id))
        .map((model) =>
          domainModelToPi(
            undefined,
            {
              modelId: model.id,
              displayName: model.name,
              protocol: form.protocol,
              reasoning: model.reasoning ?? false,
              vision: model.input?.includes('image') ?? false,
              contextWindow: model.contextWindow ?? null,
              maxOutputTokens: model.maxOutputTokens ?? null,
              thinkingLevels: model.thinkingLevels
            },
            form.protocol
          )
        )
    ]
  }
}

function mergeDiscoveredModels(
  provider: PiProviderConfig,
  discovered: DiscoveredProviderModel[],
  protocol: ProviderModelDiscoveryInput['protocol'],
  providerKey: string
): PiProviderConfig {
  if (discovered.length === 0) return provider
  const preset = findProviderPreset({ key: providerKey, protocol, baseUrl: provider.baseUrl })
  const models = [...(provider.models ?? [])]
  const existingIds = new Set(models.map((model) => model.id))
  for (const model of discovered) {
    const id = model.id.trim()
    if (!id || existingIds.has(id)) continue
    const defaults = findModelPreset(id, preset)
    models.push(
      domainModelToPi(
        undefined,
        {
          modelId: id,
          displayName: model.name.trim() || id,
          protocol,
          reasoning: model.thinkingLevels !== undefined || (defaults?.reasoning ?? false),
          vision: model.input?.includes('image') ?? defaults?.input?.includes('image') ?? false,
          ...initialModelLimits(model, defaults),
          thinkingLevels:
            model.thinkingLevels ?? (defaults?.reasoning ? defaults.thinkingLevels : undefined)
        },
        protocol
      )
    )
    existingIds.add(id)
  }
  return { ...provider, models }
}
