import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { PROMPT_STUDIO_SPECS } from '@shared/prompt-studio/specs'
import { isValidPromptStudioPromptLimit } from '@shared/prompt-studio/limits'
import {
  MAX_PROMPT_STUDIO_IMAGES,
  type PromptStudioImage,
  type PromptStudioMessage,
  type PromptStudioResult
} from '@shared/prompt-studio/types'
import type { AppLocale } from '@shared/constants/language'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { i18n } from '@renderer/i18n'
import { readPromptImage } from './image-files'
import {
  promptLimitForModel,
  readPromptLimits,
  writePromptLimits,
  type PromptLimitOverrides
} from './prompt-limits'
import {
  MAX_PROMPT_HISTORY,
  clearPromptHistory,
  prunePromptHistory,
  readPromptHistory,
  readPromptHistoryImages,
  removePromptHistory,
  writePromptHistory,
  type PromptHistoryEntry
} from './history'

const MAX_HISTORY = 12

/** One selectable writer model, grouped by its provider. */
export interface PromptWriterModel {
  providerKey: string
  modelId: string
  label: string
  group: string
}

/**
 * Prompt Studio state. It lives in a store, not the view, so switching the
 * media tab keeps the draft, the reference images, the last result and the
 * follow-up conversation.
 */
export const usePromptStudio = defineStore('prompt-studio', () => {
  const modelSlug = ref(PROMPT_STUDIO_SPECS[0]!.slug)
  /** Per-target-model prompt ceilings; a missing key means the default 2500. */
  const promptLimits = ref<PromptLimitOverrides>(readPromptLimits())
  /** The ceiling applied to the currently selected target model. */
  const modelPromptLimit = computed(() => promptLimitForModel(promptLimits.value, modelSlug.value))
  /** `providerKey/modelId` of the writer model; empty means the active model. */
  const writerModelKey = ref('')
  const writerModels = shallowRef<PromptWriterModel[]>([])
  const description = ref('')
  const instruction = ref('')
  const images = shallowRef<PromptStudioImage[]>([])
  const result = shallowRef<PromptStudioResult | null>(null)
  const history = ref<PromptStudioMessage[]>([])
  const running = ref(false)
  const error = ref('')
  /** Attachment problems stay separate so generating does not hide them. */
  const imageError = ref('')
  /** Generated prompts saved locally; the media sidebar lists them. */
  const historyEntries = shallowRef<PromptHistoryEntry[]>([])
  const historyLoading = ref(false)
  const activeHistoryId = ref('')
  let historyLoad: Promise<void> | undefined
  let writerLoad: Promise<void> | undefined

  /** Enabled models of the configured providers, grouped by provider. */
  function loadWriterModels(): Promise<void> {
    if (writerLoad) return writerLoad
    writerLoad = Promise.all([getApi().models.list(), getApi().providers.list()])
      .then(([models, providers]) => {
        const byId = new Map(providers.map((provider) => [provider.id, provider]))
        const options: PromptWriterModel[] = []
        for (const model of models) {
          if (!model.enabled) continue
          const provider = byId.get(model.providerId)
          const providerKey = provider?.key ?? model.providerId
          if (!providerKey) continue
          options.push({
            providerKey,
            modelId: model.modelId,
            label: model.displayName || model.modelId,
            group: provider?.displayName || providerKey
          })
        }
        writerModels.value = options
        const selected = options.some(
          (option) => `${option.providerKey}/${option.modelId}` === writerModelKey.value
        )
        // There is no "follow active" entry: keep the current choice or take the first model.
        if (!selected) {
          const first = options[0]
          writerModelKey.value = first ? `${first.providerKey}/${first.modelId}` : ''
        }
      })
      .catch(() => undefined)
      .finally(() => {
        // The list is small; read it again next time the tab opens.
        writerLoad = undefined
      })
    return writerLoad
  }

  /** The selected writer, or undefined to let main use the active chat model. */
  function writerSelection(): { providerKey: string; modelId: string } | undefined {
    const slash = writerModelKey.value.indexOf('/')
    if (slash <= 0) return undefined
    const providerKey = writerModelKey.value.slice(0, slash)
    const modelId = writerModelKey.value.slice(slash + 1)
    return providerKey && modelId ? { providerKey, modelId } : undefined
  }

  function loadHistory(): Promise<void> {
    if (historyLoad) return historyLoad
    historyLoading.value = true
    historyLoad = readPromptHistory()
      .then((entries) => {
        historyEntries.value = entries
      })
      .catch(() => {
        historyLoad = undefined
      })
      .finally(() => {
        historyLoading.value = false
      })
    return historyLoad
  }

  async function rememberHistory(id = ''): Promise<void> {
    const current = result.value
    if (!current) return
    const entry: PromptHistoryEntry = {
      id: id || crypto.randomUUID(),
      createdAt: id
        ? (historyEntries.value.find((item) => item.id === id)?.createdAt ?? Date.now())
        : Date.now(),
      modelSlug: modelSlug.value,
      description: description.value.trim(),
      result: { ...current }
    }
    activeHistoryId.value = entry.id
    try {
      await writePromptHistory(entry, [...images.value])
      historyEntries.value = [
        entry,
        ...historyEntries.value.filter((item) => item.id !== entry.id)
      ].sort((a, b) => b.createdAt - a.createdAt)
      await prunePromptHistory()
      historyEntries.value = historyEntries.value.slice(0, MAX_PROMPT_HISTORY)
    } catch {
      /* a full or unavailable store must not fail a successful generation */
    }
  }

  /** Clicking a saved prompt restores the request, its images and the result. */
  async function restoreHistory(entry: PromptHistoryEntry): Promise<void> {
    modelSlug.value = entry.modelSlug
    description.value = entry.description
    result.value = { ...entry.result }
    history.value = []
    instruction.value = ''
    error.value = ''
    imageError.value = ''
    activeHistoryId.value = entry.id
    images.value = await readPromptHistoryImages(entry.id).catch(() => [])
  }

  async function removeHistory(id: string): Promise<void> {
    historyEntries.value = historyEntries.value.filter((entry) => entry.id !== id)
    if (activeHistoryId.value === id) activeHistoryId.value = ''
    await removePromptHistory(id).catch(() => undefined)
  }

  /** Clears the saved prompts listed in the media sidebar; the draft stays. */
  async function clearHistory(): Promise<void> {
    historyEntries.value = []
    activeHistoryId.value = ''
    await clearPromptHistory().catch(() => undefined)
  }

  function locale(): AppLocale {
    return i18n.global.locale.value as AppLocale
  }

  /** `null` restores the default; an unusable value is ignored. */
  function setPromptLimit(value: number | null): void {
    const next = { ...promptLimits.value }
    if (value === null) {
      delete next[modelSlug.value]
    } else {
      if (!isValidPromptStudioPromptLimit(value)) return
      next[modelSlug.value] = value
    }
    promptLimits.value = next
    writePromptLimits(next)
  }

  function reset(): void {
    description.value = ''
    instruction.value = ''
    images.value = []
    result.value = null
    history.value = []
    error.value = ''
    imageError.value = ''
    activeHistoryId.value = ''
  }

  async function addImages(files: File[]): Promise<void> {
    imageError.value = ''
    const accepted: PromptStudioImage[] = []
    for (const file of files) {
      if (images.value.length + accepted.length >= MAX_PROMPT_STUDIO_IMAGES) {
        imageError.value = i18n.global.t('promptStudio.imagesLimit', {
          max: MAX_PROMPT_STUDIO_IMAGES
        })
        break
      }
      try {
        accepted.push(await readPromptImage(file))
      } catch (failure) {
        const key = failure instanceof Error ? failure.message : ''
        imageError.value = key.startsWith('promptStudio.') ? i18n.global.t(key) : key
      }
    }
    if (accepted.length) images.value = [...images.value, ...accepted]
  }

  function removeImage(index: number): void {
    imageError.value = ''
    images.value = images.value.filter((_, position) => position !== index)
  }

  async function generate(): Promise<void> {
    const text = description.value.trim()
    if (running.value || !text) return
    running.value = true
    error.value = ''
    try {
      const writer = writerSelection()
      const next = await callApi(() =>
        getApi().promptStudio.generate({
          modelSlug: modelSlug.value,
          description: text,
          targetLanguage: locale(),
          maxPromptLength: modelPromptLimit.value,
          ...(images.value.length ? { images: images.value } : {}),
          ...(writer ? { writer } : {})
        })
      )
      result.value = next
      history.value = []
      instruction.value = ''
      await rememberHistory()
    } catch (failure) {
      error.value = getErrorMessage(failure)
    } finally {
      running.value = false
    }
  }

  async function adjust(): Promise<void> {
    const text = instruction.value.trim()
    const current = result.value
    if (running.value || !current || !text) return
    running.value = true
    error.value = ''
    try {
      const writer = writerSelection()
      const next = await callApi(() =>
        getApi().promptStudio.adjust({
          modelSlug: modelSlug.value,
          description: description.value.trim(),
          targetLanguage: locale(),
          maxPromptLength: modelPromptLimit.value,
          result: {
            prompt: current.prompt,
            translation: current.translation,
            negative: current.negative,
            params: current.params,
            note: current.note,
            reply: current.reply
          },
          instruction: text,
          history: history.value.slice(-MAX_HISTORY),
          ...(images.value.length ? { images: images.value } : {}),
          ...(writer ? { writer } : {})
        })
      )
      const turns: PromptStudioMessage[] = [
        { role: 'user', text },
        { role: 'assistant', text: next.reply || next.note }
      ]
      history.value = [...history.value, ...turns].slice(-MAX_HISTORY)
      result.value = next
      instruction.value = ''
      await rememberHistory(activeHistoryId.value)
    } catch (failure) {
      error.value = getErrorMessage(failure)
    } finally {
      running.value = false
    }
  }

  return {
    modelSlug,
    promptLimits,
    modelPromptLimit,
    setPromptLimit,
    writerModelKey,
    writerModels,
    description,
    instruction,
    images,
    result,
    history,
    running,
    error,
    imageError,
    historyEntries,
    historyLoading,
    activeHistoryId,
    reset,
    addImages,
    removeImage,
    generate,
    adjust,
    loadHistory,
    loadWriterModels,
    restoreHistory,
    removeHistory,
    clearHistory
  }
})
