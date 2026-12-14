import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  canOptimizeImagePrompt,
  imageCapabilities,
  type ImageCapabilities,
  isGptImageModel,
  imageProviderApi,
  isImageStudioModel
} from '@shared/models/image-model'
import { isSelectableChatGptModel } from '@shared/providers/account-management'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { modePrompt, suggestedSize } from './modes'
import { useImageStudio } from './store'

export interface ImageModelOption {
  value: string
  label: string
  group: string
  providerKey: string
  modelId: string
  caps: ImageCapabilities
  description: string
  disabled: boolean
  tiered?: boolean
}

/** Image models from configured providers and ChatGPT accounts, and the studio's selection among them. */
export function useImageModels(isEditor: () => boolean = () => false) {
  const { t } = useI18n()
  const studio = useImageStudio()
  const models = useModelsStore()
  const providers = useProvidersStore()
  const chatGpt = useChatGptAccounts()
  const accountsReady = ref(false)

  const editing = computed(() => isEditor() || !!studio.source)
  const all = computed<ImageModelOption[]>(() => {
    const providerNameCounts = new Map<string, number>()
    for (const { displayName } of providers.items) {
      providerNameCounts.set(displayName, (providerNameCounts.get(displayName) ?? 0) + 1)
    }
    const byId = new Map(providers.items.map((provider) => [provider.id, provider]))
    const configured = models.items.flatMap((model) => {
      if (!isImageStudioModel(model)) return []
      const provider = byId.get(model.providerId)
      if (!provider) return []
      const name = provider.displayName || provider.key
      const group = (providerNameCounts.get(name) ?? 0) > 1 ? `${name} · ${provider.key}` : name
      const api = imageProviderApi(provider.baseUrl, model.protocol)
      const caps = imageCapabilities(model.modelId, api, model.capabilities.image)
      if (
        caps.route === 'svg' &&
        !canOptimizeImagePrompt(model.modelId, model.protocol, provider.baseUrl)
      )
        return []
      return [
        {
          value: model.id,
          label: model.displayName || model.modelId,
          group,
          providerKey: provider.key,
          modelId: model.modelId,
          caps,
          tiered: api === 'gemini',
          description: [
            t(`imageOptions.${caps.route}`),
            caps.edit === 'supported' ? t('imageOptions.edit') : '',
            caps.edit === 'unsupported' ? t('imageOptions.noEdit') : ''
          ]
            .filter(Boolean)
            .join(' · '),
          disabled: editing.value && caps.edit === 'unsupported'
        }
      ]
    })
    const accounts = chatGpt.items.flatMap((account) => {
      if (account.routingOnly) return []
      const group = `ChatGPT · ${chatGpt.displayLabel(account)}`
      return account.models.flatMap((model) => {
        if (!isSelectableChatGptModel(model) || !isGptImageModel(model.id)) return []
        return [
          {
            value: `${account.id}/${model.id}`,
            label: model.name || model.id,
            group,
            providerKey: account.id,
            modelId: model.id,
            caps: imageCapabilities(model.id, 'compatible'),
            description: t('imageOptions.native') + ' · ' + t('imageOptions.edit'),
            disabled: false
          }
        ]
      })
    })
    return [...configured, ...accounts]
  })
  const hasSvg = computed(() => all.value.some((item) => item.caps.route === 'svg'))
  const options = computed(() => {
    const available = all.value.filter(
      (item) => (item.caps.route === 'svg') === (studio.mode === 'svg')
    )
    if (editing.value) {
      const rank = { supported: 0, unknown: 1, unsupported: 2 }
      available.sort((a, b) => rank[a.caps.edit] - rank[b.caps.edit])
    }
    return available
  })
  const optimizers = computed(() => {
    if (editing.value || studio.mode === 'svg') return []
    return models.items.flatMap((model) => {
      if (!model.enabled || model.showInImages === false || model.capabilities.image) return []
      const provider = providers.items.find((p) => p.id === model.providerId)
      if (
        !provider?.enabled ||
        !canOptimizeImagePrompt(model.modelId, model.protocol, provider.baseUrl)
      )
        return []
      return [
        {
          value: model.id,
          label:
            (provider.displayName || provider.key) + ' / ' + (model.displayName || model.modelId),
          providerKey: provider.key,
          modelId: model.modelId
        }
      ]
    })
  })
  const optimizer = computed(() => optimizers.value.find((item) => item.value === studio.optimizer))
  const menu = computed(() =>
    options.value.length
      ? options.value
      : [
          {
            value: '__no-image-models__',
            label: t('imageStudio.noModels'),
            group: t('imageStudio.noModels'),
            disabled: true
          }
        ]
  )
  const selected = computed(() => options.value.find((model) => model.value === studio.model))
  const gptImage = computed(() => selected.value?.caps.mask === true)
  const recommendedSize = computed(() =>
    suggestedSize(studio.mode, selected.value?.caps.sizes ?? [], studio.customMode)
  )
  const settings = computed(() => {
    const caps = selected.value?.caps
    const helper = optimizer.value
    const size = studio.size ?? recommendedSize.value
    return {
      ...(studio.mode === 'svg' ? { mode: 'svg' as const } : {}),
      ...(helper
        ? { promptModel: { providerKey: helper.providerKey, modelId: helper.modelId } }
        : {}),
      ...(size && caps?.sizes.includes(size) ? { size } : {}),
      ...(caps?.quality ? { quality: studio.quality } : {})
    }
  })
  function formatPrompt(prompt: string, marked = false) {
    const styled =
      studio.style && studio.mode !== 'svg'
        ? prompt + '\n\n' + t('imageOptions.style') + ' · ' + t(`imageOptions.${studio.style}`)
        : prompt
    return modePrompt(studio.mode, styled, marked, studio.customMode, settings.value.size)
  }
  const loaded = computed(() => !models.loading && !providers.loading && accountsReady.value)

  watch([options, loaded], ([available, ready]) => {
    if (!ready) return
    if (!hasSvg.value && studio.mode === 'svg') studio.changeMode('image')
    if (!available.some((option) => option.value === studio.model)) studio.model = ''
  })

  onMounted(() => {
    if (!models.items.length && !models.loading) void models.fetchList()
    if (!providers.items.length && !providers.loading) void providers.fetchList()
    void chatGpt
      .load()
      .catch(() => {})
      .finally(() => {
        accountsReady.value = true
      })
  })

  return {
    all,
    options,
    menu,
    selected,
    gptImage,
    settings,
    recommendedSize,
    hasSvg,
    optimizer,
    optimizers,
    formatPrompt
  }
}
