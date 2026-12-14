/**
 * ModelService — CRUD over models nested under providers in models.json.
 */

import type { ActiveModel, ModelDefinition, ModelVisibilityUpdate } from '@shared/types/domain'
import type { ModelForm } from '@shared/schemas/domain'
import {
  modelCapabilitiesPatchSchema,
  modelFormSchema,
  setActiveModelSchema
} from '@shared/schemas/domain'
import type { JsonStore } from '../services/storage'
import type { AppMetadata, ModelMeta } from '../services/metadata-store'
import { modelMetaKey } from '../services/metadata-store'
import { NotFoundError, ValidationError } from '../services/errors'
import type { PiConfigService, WriteOptions } from '../pi/config-service'
import {
  applyVideoFormToPiModel,
  domainModelToPi,
  modelToDomain,
  providerProtocolFromPi
} from '../pi/adapter'
import type { PiModelConfig, PiModelsConfig } from '@shared/types/pi'
import { PI_THINKING_LEVELS } from '@shared/constants/index'
import {
  findModelPreset,
  findProviderPreset,
  presetReasoningFields,
  resolveModelDefaults
} from '@shared/constants/provider-presets'

export class ModelService {
  constructor(
    private readonly config: PiConfigService,
    private readonly metadata: JsonStore<AppMetadata>
  ) {}

  async list(): Promise<ModelDefinition[]> {
    const snap = await this.config.read()
    const meta = await this.metadata.read()
    const out: ModelDefinition[] = []
    for (const [pkey, provider] of Object.entries(snap.models.providers)) {
      const protocol = providerProtocolFromPi(provider.api)
      for (const m of provider.models ?? []) {
        const modelMeta = meta.models[modelMetaKey(pkey, m.id)]
        const model = modelToDomain(pkey, m, protocol, modelMeta)
        const defaults = findModelPreset(
          m.id,
          findProviderPreset({ key: pkey, protocol, baseUrl: provider.baseUrl })
        )
        out.push({
          ...model,
          contextWindow: provider.modelOverrides?.[m.id]?.contextWindow ?? model.contextWindow,
          maxOutputTokens: provider.modelOverrides?.[m.id]?.maxTokens ?? model.maxOutputTokens,
          reasoning:
            modelMeta?.capabilities?.reasoning ?? m.reasoning ?? defaults?.reasoning ?? false,
          tools: modelMeta?.capabilities?.tools ?? defaults?.tools ?? model.tools,
          thinkingLevels:
            model.thinkingLevels ??
            resolveModelDefaults(
              m.id,
              findProviderPreset({ key: pkey, protocol, baseUrl: provider.baseUrl })
            ).thinkingLevels ??
            null,
          streaming: modelMeta?.capabilities?.streaming ?? defaults?.streaming ?? model.streaming
        })
      }
    }
    return out
  }

  /** Imported models never declared reasoning; give known ones their preset thinking levels. */
  async fillPresetReasoning(): Promise<number> {
    const pending = (providers: PiModelsConfig['providers']) =>
      Object.entries(providers).flatMap(([key, provider]) => {
        const preset = findProviderPreset({
          key,
          protocol: providerProtocolFromPi(provider.api),
          baseUrl: provider.baseUrl
        })
        return (provider.models ?? []).flatMap((model) => {
          if (model.reasoning !== undefined || model.thinkingLevelMap !== undefined) return []
          const fields = presetReasoningFields(model.id, preset)
          return fields ? [{ key, id: model.id, fields }] : []
        })
      })
    const { models } = await this.config.read()
    if (!pending(models.providers).length) return 0
    let filled = 0
    await this.config.patchModels(
      (current) => {
        const updates = pending(current.providers)
        filled = updates.length
        if (!filled) return current
        const providers = { ...current.providers }
        for (const { key, id, fields } of updates) {
          const provider = providers[key]!
          providers[key] = {
            ...provider,
            models: provider.models?.map((model) => (model.id === id ? { ...model, ...fields } : model))
          }
        }
        return { ...current, providers }
      },
      { reason: 'fill model thinking levels' }
    )
    return filled
  }

  async create(raw: unknown, options?: WriteOptions): Promise<ModelDefinition> {
    const form = this.parseForm(raw)
    const providerKey = form.providerId

    await this.config.patchProvider(
      providerKey,
      (cur) => {
        if (!cur) throw new NotFoundError(`Provider not found: ${providerKey}`)
        const defaults = resolveModelDefaults(
          form.modelId,
          findProviderPreset({
            key: providerKey,
            protocol: providerProtocolFromPi(cur.api),
            baseUrl: cur.baseUrl
          })
        )
        if (defaults) {
          form.contextWindow ??= defaults.contextWindow ?? null
          form.maxOutputTokens ??= defaults.maxOutputTokens ?? null
          if (form.thinkingLevels === undefined) form.thinkingLevels = defaults.thinkingLevels
        }
        const models = [...(cur.models ?? [])]
        if (models.some((m) => m.id === form.modelId)) {
          throw new ValidationError(`Model already exists: ${form.modelId}`)
        }
        models.push(domainModelToPi(undefined, form, providerProtocolFromPi(cur.api)))
        return { ...cur, models }
      },
      { overwrite: options?.overwrite, reason: `create model ${providerKey}/${form.modelId}` }
    )

    await this.writeModelMeta(providerKey, form.modelId, form)
    const created = (await this.list()).find(
      (m) => m.providerId === providerKey && m.modelId === form.modelId
    )
    if (!created) throw new ValidationError('Model create failed')
    return created
  }

  async update(id: string, raw: unknown, options?: WriteOptions): Promise<ModelDefinition> {
    const [oldProviderKey, ...rest] = id.split('::')
    const oldModelId = rest.join('::')
    if (!oldProviderKey || !oldModelId) throw new ValidationError(`Invalid model id: ${id}`)

    const form = this.parseForm(raw)
    const newProviderKey = form.providerId
    const newModelId = form.modelId
    const moved = newProviderKey !== oldProviderKey

    await this.config.patchModels(
      (models) => {
        const providers = { ...models.providers }
        const oldProvider = providers[oldProviderKey]
        if (!oldProvider) throw new NotFoundError(`Provider not found: ${oldProviderKey}`)

        const oldModels = [...(oldProvider.models ?? [])]
        const idx = oldModels.findIndex((m) => m.id === oldModelId)
        if (idx < 0) throw new NotFoundError(`Model not found: ${id}`)
        const existing = oldModels[idx]!

        if (!moved) {
          if (newModelId !== oldModelId && oldModels.some((m) => m.id === newModelId)) {
            throw new ValidationError(`Model id conflict: ${newModelId}`)
          }
          oldModels[idx] = domainModelToPi(existing, form, providerProtocolFromPi(oldProvider.api))
          providers[oldProviderKey] = { ...oldProvider, models: oldModels }
          return { ...models, providers }
        }

        if (oldModels.length <= 1) {
          throw new ValidationError('Provider must keep at least one model')
        }

        const newProvider = providers[newProviderKey]
        if (!newProvider) throw new NotFoundError(`Provider not found: ${newProviderKey}`)
        const destModels = [...(newProvider.models ?? [])]
        if (destModels.some((m) => m.id === newModelId)) {
          throw new ValidationError(`Model already exists: ${newProviderKey}/${newModelId}`)
        }

        oldModels.splice(idx, 1)
        providers[oldProviderKey] = { ...oldProvider, models: oldModels }
        destModels.push(domainModelToPi(existing, form, providerProtocolFromPi(newProvider.api)))
        providers[newProviderKey] = { ...newProvider, models: destModels }
        return { ...models, providers }
      },
      {
        overwrite: options?.overwrite,
        reason: moved
          ? `move model ${oldProviderKey}/${oldModelId} → ${newProviderKey}/${newModelId}`
          : `update model ${id}`
      }
    )

    const meta = await this.metadata.read()
    const modelsMeta = { ...meta.models }
    const providersMeta = { ...meta.providers }
    const oldMk = modelMetaKey(oldProviderKey, oldModelId)
    const newMk = modelMetaKey(newProviderKey, newModelId)
    const prevMeta = modelsMeta[oldMk]
    if (oldMk !== newMk) delete modelsMeta[oldMk]
    modelsMeta[newMk] = {
      ...prevMeta,
      displayName: form.displayName,
      enabled: form.enabled,
      ...mergeMediaMeta(prevMeta, form),
      updatedAt: Date.now(),
      createdAt: prevMeta?.createdAt ?? Date.now()
    }

    // If the old provider's defaultModelId pointed at this model, clear or retarget.
    const oldProvMeta = providersMeta[oldProviderKey]
    if (oldProvMeta?.defaultModelId === oldModelId) {
      providersMeta[oldProviderKey] = {
        ...oldProvMeta,
        defaultModelId: moved ? null : newModelId,
        updatedAt: Date.now()
      }
    }

    await this.metadata.write({ ...meta, models: modelsMeta, providers: providersMeta })

    // Keep settings.json active model in sync when this was the active entry.
    if (moved || newModelId !== oldModelId) {
      const active = await this.config.getActiveModel()
      if (active.providerKey === oldProviderKey && active.modelId === oldModelId) {
        await this.config.setActiveModel(newProviderKey, newModelId, {
          overwrite: options?.overwrite,
          reason: `retarget active model after edit ${oldProviderKey}/${oldModelId}`
        })
      }
    }

    const updated = (await this.list()).find(
      (m) => m.providerId === newProviderKey && m.modelId === newModelId
    )
    if (!updated) throw new ValidationError('Model update failed')
    return updated
  }

  async delete(id: string, options?: WriteOptions): Promise<void> {
    const [providerKey, ...rest] = id.split('::')
    const modelId = rest.join('::')
    if (!providerKey || !modelId) throw new ValidationError(`Invalid model id: ${id}`)

    await this.config.patchProvider(
      providerKey,
      (cur) => {
        if (!cur) throw new NotFoundError(`Provider not found: ${providerKey}`)
        const existing = cur.models ?? []
        if (existing.length <= 1) {
          throw new ValidationError('Provider must keep at least one model')
        }
        const models = existing.filter((m: PiModelConfig) => m.id !== modelId)
        if (models.length === existing.length) {
          throw new NotFoundError(`Model not found: ${id}`)
        }
        return { ...cur, models }
      },
      { overwrite: options?.overwrite, reason: `delete model ${id}` }
    )

    const meta = await this.metadata.read()
    const models = { ...meta.models }
    delete models[modelMetaKey(providerKey, modelId)]
    await this.metadata.write({ ...meta, models })
  }

  /** Updates picker preferences without writing Pi's model configuration. */
  async setVisibility(entries: ModelVisibilityUpdate[]): Promise<ModelDefinition[]> {
    const known = new Set((await this.list()).map((model) => model.id))
    const unknown = entries.find((entry) => !known.has(entry.id))
    if (unknown) throw new NotFoundError(`Model not found: ${unknown.id}`)
    const now = Date.now()
    await this.metadata.mutate({
      apply: (meta) => {
        const models = { ...meta.models }
        for (const { id, ...visibility } of entries) {
          const [providerKey, ...rest] = id.split('::')
          const key = modelMetaKey(providerKey!, rest.join('::'))
          const current = models[key]
          const { enabled, showInImages } = visibility
          if (
            (enabled === undefined || enabled === (current?.enabled ?? true)) &&
            (showInImages === undefined || showInImages === current?.showInImages)
          ) continue
          models[key] = {
            ...current,
            ...(enabled !== undefined ? { enabled } : {}),
            ...(showInImages !== undefined ? { showInImages } : {}),
            updatedAt: now
          }
        }
        return { ...meta, models }
      }
    })
    return this.list()
  }

  /**
   * Applies one capability patch to many models at once. Vision also rewrites
   * Pi's `input` modes so the model picker and the runtime agree; every other
   * capability is Pi-Harness metadata only.
   */
  async setCapabilities(ids: string[], rawPatch: unknown): Promise<ModelDefinition[]> {
    const patch = modelCapabilitiesPatchSchema.safeParse(rawPatch)
    if (!patch.success) throw new ValidationError('Invalid capability patch')
    const known = new Set((await this.list()).map((model) => model.id))
    const unknown = ids.find((id) => !known.has(id))
    if (unknown) throw new NotFoundError(`Model not found: ${unknown}`)

    const targets = new Set(ids)
    const next = patch.data
    if (next.vision !== undefined) {
      await this.config.patchModels(
        (models) => {
          const providers = { ...models.providers }
          for (const [key, provider] of Object.entries(providers)) {
            let touched = false
            const entries = (provider.models ?? []).map((model) => {
              if (!targets.has(`${key}::${model.id}`)) return model
              touched = true
              const input: PiModelConfig['input'] = next.vision
                ? ['text', 'image']
                : ['text']
              return { ...model, input }
            })
            if (touched) providers[key] = { ...provider, models: entries }
          }
          return { ...models, providers }
        },
        { reason: `batch set vision for ${ids.length} model(s)` }
      )
    }

    // Video routing lives on the model's own models.json entry, so a batch that
    // flips the capability also writes there instead of only to the metadata
    // mirror. `i2v` follows the model's current value when the patch omits it.
    if (next.video !== undefined || next.videoProtocol !== undefined || next.timeoutMs !== undefined) {
      await this.config.patchModels(
        (models) => {
          const providers = { ...models.providers }
          for (const [key, provider] of Object.entries(providers)) {
            let touched = false
            const entries = (provider.models ?? []).map((model) => {
              if (!targets.has(`${key}::${model.id}`)) return model
              touched = true
              const current = (model.video ?? {}) as { t2v?: boolean; i2v?: boolean }
              const media: NonNullable<ModelForm['media']> = {}
              if (next.video !== undefined) {
                media.video = next.video
                  ? { t2v: next.video.t2v, i2v: next.video.i2v ?? current.i2v === true }
                  : null
              }
              if (next.videoProtocol !== undefined) media.protocol = next.videoProtocol
              if (next.timeoutMs !== undefined) media.timeoutMs = next.timeoutMs
              return applyVideoFormToPiModel(model, media)
            })
            if (touched) providers[key] = { ...provider, models: entries }
          }
          return { ...models, providers }
        },
        { reason: `batch set video routing for ${ids.length} model(s)` }
      )
    }

    const now = Date.now()
    await this.metadata.mutate({
      apply: (meta) => {
        const models = { ...meta.models }
        for (const id of ids) {
          const [providerKey, ...rest] = id.split('::')
          const key = modelMetaKey(providerKey!, rest.join('::'))
          const prev = models[key]
          const capabilities = { ...(prev?.capabilities ?? {}) }
          if (next.vision !== undefined) capabilities.vision = next.vision
          if (next.tools !== undefined) capabilities.tools = next.tools
          if (next.reasoning !== undefined) capabilities.reasoning = next.reasoning
          if (next.streaming !== undefined) capabilities.streaming = next.streaming
          if (next.image !== undefined) capabilities.image = next.image
          if (next.video !== undefined) {
            capabilities.video = next.video
              ? { t2v: next.video.t2v, i2v: next.video.i2v ?? prev?.capabilities?.video?.i2v === true }
              : undefined
          }

          // Turning video off drops the routing too, so no orphan protocol
          // survives a model that no longer generates video. A timeout set by
          // the same batch survives, because image models use it as well.
          const clearsVideo = next.video === null
          const routingChanged = next.videoProtocol !== undefined
          const timeoutChanged = next.timeoutMs !== undefined
          // Clearing video drops its routing, but a media timeout is shared with
          // image models, so it survives on its own.
          const keptTimeout = prev?.media?.timeoutMs
          let media = clearsVideo
            ? keptTimeout === undefined
              ? undefined
              : { timeoutMs: keptTimeout }
            : prev?.media
          if (media || routingChanged || timeoutChanged || capabilities.video) {
            const routing = { ...(media ?? {}) }
            // Older builds stored a separate request format; the protocol now
            // decides the shape, so the stale key is dropped instead of kept.
            delete (routing as { parameterFormat?: unknown }).parameterFormat
            if (next.videoProtocol !== undefined) {
              routing.protocol = next.videoProtocol ?? undefined
            }
            if (timeoutChanged) {
              if (next.timeoutMs === null || next.timeoutMs === undefined)
                delete routing.timeoutMs
              else routing.timeoutMs = next.timeoutMs
            }
            media = Object.keys(routing).length ? routing : undefined
          }

          models[key] = {
            ...prev,
            capabilities,
            ...(media ? { media } : {}),
            createdAt: prev?.createdAt ?? now,
            updatedAt: now
          }
          if (!media) delete models[key]!.media
        }
        return { ...meta, models }
      }
    })
    return this.list()
  }

  async getActive(): Promise<ActiveModel> {
    return this.config.getActiveModel()
  }

  async setActive(raw: unknown, options?: WriteOptions): Promise<ActiveModel> {
    const r = setActiveModelSchema.safeParse(raw)
    if (!r.success) throw new ValidationError('Invalid active model', { issues: r.error.issues })
    await this.config.setActiveModel(r.data.providerKey, r.data.modelId, options)
    // Read-back verify — refuse to claim success if disk differs.
    const verified = await this.config.getActiveModel()
    if (verified.providerKey !== r.data.providerKey || verified.modelId !== r.data.modelId) {
      throw new ValidationError(
        `Active model verify failed: expected ${r.data.providerKey}/${r.data.modelId}, got ${verified.providerKey}/${verified.modelId}`
      )
    }
    return verified
  }

  private parseForm(raw: unknown): ModelForm {
    const r = modelFormSchema.safeParse(raw)
    if (!r.success) throw new ValidationError('Invalid model form', { issues: r.error.issues })
    const form = r.data
    if (form.thinkingLevels && Object.keys(form.thinkingLevels).length) {
      form.thinkingLevels = {
        ...Object.fromEntries(PI_THINKING_LEVELS.map((level) => [level, null])),
        ...form.thinkingLevels
      }
    }
    return form
  }

  private async writeModelMeta(
    providerKey: string,
    modelId: string,
    form: ModelForm
  ): Promise<void> {
    const meta = await this.metadata.read()
    const key = modelMetaKey(providerKey, modelId)
    const prevMeta = meta.models[key]
    const now = Date.now()
    await this.metadata.write({
      ...meta,
      models: {
        ...meta.models,
        [key]: {
          ...prevMeta,
          displayName: form.displayName,
          enabled: form.enabled,
          ...mergeMediaMeta(prevMeta, form),
          createdAt: prevMeta?.createdAt ?? now,
          updatedAt: now
        }
      }
    })
  }
}

/**
 * Preserve every capability the form does not control (a model may keep a
 * declared `image`/`video` flag, and older metadata may hold keys this build
 * does not know). Replacing the object used to silently drop media flags.
 */
export function mergeMediaMeta(
  prevMeta: ModelMeta | undefined,
  form: ModelForm
): Pick<ModelMeta, 'capabilities' | 'media'> {
  const prevCapabilities = prevMeta?.capabilities ?? {}
  const media = form.media
  const capabilities: ModelMeta['capabilities'] = {
    ...prevCapabilities,
    text: true,
    vision: form.vision,
    tools: form.tools,
    reasoning: form.reasoning,
    streaming: form.streaming
  }
  if (media?.image !== undefined) capabilities.image = media.image
  if (media?.video !== undefined) capabilities.video = media.video ?? undefined

  const prevMedia = prevMeta?.media
  const nextMedia: ModelMeta['media'] = media
    ? {
        ...prevMedia,
        ...(media.protocol !== undefined ? { protocol: media.protocol ?? undefined } : {}),
        ...(media.timeoutMs !== undefined ? { timeoutMs: media.timeoutMs ?? undefined } : {}),
        ...(media.maxPromptLength !== undefined
          ? { maxPromptLength: media.maxPromptLength ?? undefined }
          : {}),
        ...(media.generationDefaults !== undefined
          ? { generationDefaults: media.generationDefaults ?? undefined }
          : {}),
        ...(media.overrides !== undefined ? { overrides: media.overrides ?? undefined } : {}),
        ...(media.customJson !== undefined
          ? { customJson: media.customJson ?? undefined }
          : {}),
        ...(media.openaiReference !== undefined
          ? { openaiReference: media.openaiReference ?? undefined }
          : {}),
        // models.json is the source of truth for video configuration; this
        // mirror only keeps an older build's read path working.
        ...(media.constraints !== undefined
          ? { constraints: media.constraints ?? undefined }
          : {})
      }
    : prevMedia

  return {
    capabilities,
    ...(nextMedia ? { media: nextMedia } : {})
  }
}
