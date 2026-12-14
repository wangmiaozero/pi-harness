/**
 * Pi Config Adapter — Domain ↔ Pi native config translation.
 *
 * Writes only fields Pi understands into models.json / settings.json, plus one
 * Pi-Harness block on a model entry (`video`) that Pi tolerates and ignores.
 * Every other Pi-Harness-only value stays in the metadata store.
 */

import type { ProtocolId } from '@shared/constants/protocols'
import type { ApiKeySpec, ModelDefinition, ProviderProfile } from '@shared/types/domain'
import type { PiModelConfig, PiProviderConfig } from '@shared/types/pi'
import { isProtocolId } from '@shared/constants/protocols'
import { isLocalOllamaEndpoint, isOllamaPlaceholder } from '@shared/providers/local-ollama'
import { resolveModelInput, findProviderPreset } from '@shared/constants/provider-presets'
import type { ModelForm } from '@shared/schemas/domain'
import { parseVideoModelConfig } from '@shared/schemas/video'
import {
  declaredVideoCapabilities,
  mergeVideoModelConfig,
  videoMediaFromConfig
} from '@shared/video/model-config'
import type { ModelMeta, ProviderMeta } from '../services/metadata-store'
import { modelMetaKey } from '../services/metadata-store'
import {
  macKeychainCommand,
  managedProviderApiKey,
  managedProviderSecretId,
  maskKey
} from '../security/secret-store'

export function serialiseApiKey(
  spec: ApiKeySpec | null,
  secretId: string | null
): string | undefined {
  if (!spec) return undefined
  switch (spec.kind) {
    case 'literal':
      return spec.literal
    case 'env':
      return spec.envRef
    case 'command':
      return spec.command
    case 'stored':
      if (!secretId) return undefined
      return process.platform === 'darwin'
        ? macKeychainCommand(secretId)
        : managedProviderApiKey(secretId)
    default:
      return undefined
  }
}

export function parseApiKeyFromPi(raw: string | undefined): {
  apiKey: ApiKeySpec | null
  apiKeyRef: string | null
} {
  if (!raw) return { apiKey: null, apiKeyRef: null }
  const managed = managedProviderSecretId(raw)
  if (managed) return { apiKey: { kind: 'stored' }, apiKeyRef: managed }
  if (raw.startsWith('!')) {
    // Pi-Harness managed keychain
    const m = raw.match(/-s\s+"pi-harness-([^"]+)"/)
    if (m?.[1]) {
      return {
        apiKey: { kind: 'stored', command: raw },
        apiKeyRef: m[1]
      }
    }
    // Any other !security Keychain command — keep as command, UI treats as keychain
    return { apiKey: { kind: 'command', command: raw }, apiKeyRef: null }
  }
  if (raw.startsWith('$') || raw.startsWith('${')) {
    return { apiKey: { kind: 'env', envRef: raw }, apiKeyRef: null }
  }
  // Never ship plaintext literal into the domain object exposed to renderer.
  return { apiKey: { kind: 'literal' }, apiKeyRef: null }
}

export function providerToDomain(
  key: string,
  pi: PiProviderConfig,
  meta: ProviderMeta | undefined
): ProviderProfile {
  const parsed = parseApiKeyFromPi(pi.apiKey)
  const apiKeyRef =
    parsed.apiKeyRef ?? (parsed.apiKey?.kind === 'literal' ? meta?.apiKeyRef : null) ?? null
  const localNoAuth =
    isLocalOllamaEndpoint(pi.baseUrl ?? '') &&
    isOllamaPlaceholder(pi.apiKey) &&
    !apiKeyRef &&
    !Object.keys(pi.headers ?? {}).some((name) => /^(authorization|x-api-key|api-key)$/i.test(name))
  const apiKey = parsed.apiKey
    ? {
        kind:
          parsed.apiKey.kind === 'literal' && apiKeyRef ? ('stored' as const) : parsed.apiKey.kind,
        envRef: parsed.apiKey.envRef,
        command: parsed.apiKey.command
      }
    : apiKeyRef
      ? { kind: 'stored' as const }
      : null
  const protocol: ProtocolId = isProtocolId(pi.api ?? '')
    ? (pi.api as ProtocolId)
    : 'openai-completions'
  const now = Date.now()
  return {
    id: key,
    key,
    name: meta?.name ?? meta?.displayName ?? key,
    displayName: meta?.displayName ?? key,
    enabled: meta?.enabled ?? false,
    protocol,
    baseUrl: pi.baseUrl ?? '',
    apiKeyRef,
    apiKey: localNoAuth ? null : apiKey,
    localNoAuth,
    headers: pi.headers ?? {},
    authHeader: pi.authHeader ?? true,
    timeout: meta?.timeout ?? null,
    advanced: meta?.advanced,
    gateway: meta?.gateway === true,
    defaultModelId: meta?.defaultModelId ?? pi.models?.[0]?.id ?? null,
    modelCount: pi.models?.length ?? 0,
    createdAt: meta?.createdAt ?? now,
    updatedAt: meta?.updatedAt ?? now
  }
}

export function modelToDomain(
  providerKey: string,
  pi: PiModelConfig,
  providerProtocol: ProtocolId,
  meta: ModelMeta | undefined
): ModelDefinition {
  const protocol: ProtocolId = isProtocolId(pi.api ?? '')
    ? (pi.api as ProtocolId)
    : providerProtocol
  const input = resolveModelInput({
    providerKey,
    modelId: pi.id,
    configuredInput: pi.input
  })
  // Current catalog capabilities override stale local entries; custom models keep
  // their explicitly configured Pi input modes.
  const catalogInput = findProviderPreset({ key: providerKey })?.models.find(
    (model) => model.id === pi.id
  )?.input
  const vision = input.includes('image')
  const tools = meta?.capabilities?.tools
  const reasoning = meta?.capabilities?.reasoning ?? pi.reasoning ?? false
  const streaming = meta?.capabilities?.streaming
  // models.json owns the video configuration; the legacy metadata copy is only
  // used for a model that has no `video` block yet.
  const videoConfig = mergeVideoModelConfig(parseVideoModelConfig(pi.video), {
    media: meta?.media,
    t2v: meta?.capabilities?.video?.t2v,
    i2v: meta?.capabilities?.video?.i2v
  })
  const videoCapability = declaredVideoCapabilities(videoConfig)
  const media = videoConfig ? videoMediaFromConfig(videoConfig) : undefined
  const now = Date.now()
  return {
    id: `${providerKey}::${pi.id}`,
    providerId: providerKey,
    modelId: pi.id,
    displayName: meta?.displayName ?? pi.name ?? pi.id,
    protocol,
    enabled: meta?.enabled ?? true,
    ...(meta?.showInImages !== undefined ? { showInImages: meta.showInImages } : {}),
    capabilities: {
      text: true,
      vision: catalogInput || pi.input ? vision : undefined,
      tools,
      reasoning: meta?.capabilities?.reasoning ?? pi.reasoning,
      streaming,
      ...(meta?.capabilities?.image !== undefined ? { image: meta.capabilities.image } : {}),
      ...(videoCapability ? { video: videoCapability } : {})
    },
    contextWindow: pi.contextWindow ?? null,
    maxOutputTokens: pi.maxTokens ?? null,
    reasoning,
    vision,
    tools: tools ?? false,
    streaming: streaming ?? false,
    thinkingLevels: pi.thinkingLevelMap ?? null,
    ...(videoConfig ? { video: videoConfig } : {}),
    metadata: {
      ...(media && Object.keys(media).length ? { media } : {}),
      capabilitySources: {
        vision: catalogInput ? 'catalog' : pi.input ? 'configuration' : 'unknown',
        reasoning:
          meta?.capabilities?.reasoning !== undefined
            ? 'user'
            : pi.reasoning !== undefined
              ? 'configuration'
              : 'unknown',
        tools: tools === undefined ? 'unknown' : 'user',
        streaming: streaming === undefined ? 'unknown' : 'user'
      }
    },
    createdAt: meta?.createdAt ?? now,
    updatedAt: meta?.updatedAt ?? now
  }
}

/**
 * Pi resolves `definition.api ?? provider.api`. Models that follow the
 * provider must omit `api`, otherwise a later protocol change (or a newly
 * discovered model) stays stuck on a stale per-model copy. Only an explicit
 * per-model override keeps `api`.
 */
export function syncInheritedModelApis(
  models: PiModelConfig[] | undefined,
  providerApi: string | undefined,
  previousProviderApi?: string
): PiModelConfig[] {
  if (!models?.length) return models ?? []
  return models.map((model) => {
    if (!inheritsProviderApi(model.api, providerApi, previousProviderApi)) return model
    if (!model.api) return model
    const next = { ...model }
    delete next.api
    return next
  })
}

function inheritsProviderApi(
  modelApi: string | undefined,
  providerApi: string | undefined,
  previousProviderApi?: string
): boolean {
  if (!modelApi) return true
  return (
    modelApi === providerApi || (previousProviderApi != null && modelApi === previousProviderApi)
  )
}

export function providerProtocolFromPi(api: string | undefined): ProtocolId {
  const normalized = api ?? ''
  return isProtocolId(normalized) ? normalized : 'openai-completions'
}

export function domainProviderToPi(
  existing: PiProviderConfig | undefined,
  form: {
    protocol: ProtocolId
    baseUrl: string
    headers: Record<string, string>
    authHeader: boolean
    apiKeyValue?: string
  }
): PiProviderConfig {
  const next: PiProviderConfig = {
    ...(existing ?? {}),
    api: form.protocol,
    baseUrl: form.baseUrl || undefined,
    headers: Object.keys(form.headers).length ? form.headers : existing?.headers,
    authHeader: form.authHeader,
    models: syncInheritedModelApis(existing?.models, form.protocol, existing?.api)
  }
  if (form.apiKeyValue !== undefined) {
    if (form.apiKeyValue === '') delete next.apiKey
    else next.apiKey = form.apiKeyValue
  }
  return next
}

export function domainModelToPi(
  existing: PiModelConfig | undefined,
  form: {
    modelId: string
    displayName: string
    protocol: ProtocolId
    reasoning: boolean
    vision: boolean
    contextWindow: number | null
    maxOutputTokens: number | null
    thinkingLevels?: Partial<Record<string, string | null>>
    media?: ModelForm['media']
  },
  providerProtocol: ProtocolId
): PiModelConfig {
  const input = form.vision ? (['text', 'image'] as const) : (['text'] as const)
  const next: PiModelConfig = {
    ...(existing ?? {}),
    id: form.modelId,
    name: form.displayName,
    reasoning: form.reasoning || undefined,
    input: [...input],
    contextWindow: form.contextWindow ?? undefined,
    maxTokens: form.maxOutputTokens ?? undefined,
    thinkingLevelMap: form.thinkingLevels
  }
  if (form.protocol === providerProtocol) delete next.api
  else next.api = form.protocol
  return applyVideoFormToPiModel(next, form.media)
}

/** Media form fields that live under the model's models.json `video` block. */
const VIDEO_MEDIA_FORM_KEYS = [
  'protocol',
  'timeoutMs',
  'maxPromptLength',
  'generationDefaults',
  'overrides',
  'customJson',
  'openaiReference',
  'constraints'
] as const

/**
 * The model's video configuration is a `video` block on its own models.json
 * entry. Building it from the form keeps one entry self-describing, so a model
 * that a provider never lists is configured exactly like an imported one.
 *
 * `undefined` leaves the block alone, `null` clears the field, and a value sets
 * it. Keys this build does not manage are preserved.
 */
export function applyVideoFormToPiModel(
  model: PiModelConfig,
  media: ModelForm['media'] | undefined
): PiModelConfig {
  if (!media) return model
  const next: PiModelConfig = { ...model }
  const block: Record<string, unknown> = {
    ...(model.video && typeof model.video === 'object' ? (model.video as Record<string, unknown>) : {})
  }
  if (media.video !== undefined) {
    if (media.video) {
      block.t2v = media.video.t2v === true
      block.i2v = media.video.i2v === true
    } else {
      // Turning video off also drops its routing, so no orphan protocol or
      // mapping survives a model that no longer generates video. The timeout
      // stays: image models share it.
      delete block.t2v
      delete block.i2v
      delete block.protocol
      delete block.openaiReference
      delete block.customJson
    }
  }
  for (const key of VIDEO_MEDIA_FORM_KEYS) {
    const value = media[key]
    if (value === undefined) continue
    if (value === null) delete block[key]
    else block[key] = value
  }
  if (Object.keys(block).length) next.video = block
  else delete next.video
  return next
}

export { maskKey, modelMetaKey }
