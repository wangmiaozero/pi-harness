import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  isGptImageModel,
  imageProviderApi,
  isImageStudioModel
} from '@shared/models/image-model'
import { isSelectableChatGptModel } from '@shared/providers/account-management'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { useModelsStore } from '@renderer/stores/models'
import { useProvidersStore } from '@renderer/stores/providers'
import { useImageStudio } from './store'

export interface ImageModelOption {
  value: string
  label: string
  group: string
  providerKey: string
  modelId: string
  gptImage: boolean
}

/** Image models from configured providers and ChatGPT accounts, and the studio's selection among them. */
export function useImageModels() {
  const { t } = useI18n()
  const studio = useImageStudio()
  const models = useModelsStore()
  const providers = useProvidersStore()
  const chatGpt = useChatGptAccounts()
  const accountsReady = ref(false)

  const options = computed<ImageModelOption[]>(() => {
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
      return [
        {
          value: model.id,
          label: model.displayName || model.modelId,
          group,
          providerKey: provider.key,
          modelId: model.modelId,
          gptImage:
            imageProviderApi(provider.baseUrl, model.protocol) === 'compatible' &&
            isGptImageModel(model.modelId)
        }
      ]
    })
    const accounts = chatGpt.items.flatMap((account) => {
      if (account.routingOnly) return []
      const group = `ChatGPT · ${chatGpt.displayLabel(account)}`
      return account.models.flatMap((model) => {
        if (
          !isSelectableChatGptModel(model) ||
          !isGptImageModel(model.id)
        )
          return []
        return [
          {
            value: `${account.id}/${model.id}`,
            label: model.name || model.id,
            group,
            providerKey: account.id,
            modelId: model.id,
            gptImage: true
          }
        ]
      })
    })
    return [...configured, ...accounts]
  })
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
  /** Quality and edit masks only apply to GPT image models. */
  const gptImage = computed(() => selected.value?.gptImage === true)
  const loaded = computed(() => !models.loading && !providers.loading && accountsReady.value)

  watch([options, loaded], ([available, ready]) => {
    if (ready && !available.some((option) => option.value === studio.model)) studio.model = ''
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

  return { options, menu, selected, gptImage }
}
