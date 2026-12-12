import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { ImageModelRequest } from '@shared/ipc/api-types'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { rasterizeSvgImageResult } from '@renderer/utils/svg-rasterize'
import {
  createStudioImage,
  readImageLibrary,
  removeStudioImage,
  writeStudioImage,
  type StudioImage
} from './library'

function isImageCancelled(failure: unknown): boolean {
  if (!failure || typeof failure !== 'object') return false
  const record = failure as { details?: unknown; context?: unknown }
  return [record.details, record.context].some(
    (value) =>
      !!value && typeof value === 'object' && (value as { cancelled?: boolean }).cancelled === true
  )
}

export interface PendingStudioImage {
  prompt: string
  modelLabel: string
  /** The image being edited, or null for a new image. */
  parentId: string | null
  result: Promise<StudioImage | null>
}

export const useImageStudio = defineStore('image-studio', () => {
  const images = shallowRef<StudioImage[]>([])
  const prompt = ref('')
  /** The instruction typed in the editor for the image being edited. */
  const editPrompt = ref('')
  const model = ref('')
  const quality = ref<NonNullable<ImageModelRequest['quality']>>('auto')
  const source = shallowRef<ImageModelRequest['sourceImage']>()
  const section = ref<'featured' | 'templates' | 'library'>('featured')
  const running = ref(false)
  const pending = shallowRef<PendingStudioImage | null>(null)
  const loadingLibrary = ref(false)
  const libraryError = ref(false)
  const error = ref('')
  let load: Promise<void> | undefined
  let activeRequestId: string | null = null

  function loadLibrary(): Promise<void> {
    if (load) return load
    loadingLibrary.value = true
    libraryError.value = false
    load = readImageLibrary()
      .then((saved) => {
        images.value = saved.sort((a, b) => b.createdAt - a.createdAt)
      })
      .catch(() => {
        libraryError.value = true
        load = undefined
      })
      .finally(() => {
        loadingLibrary.value = false
      })
    return load
  }

  async function save(work: StudioImage): Promise<void> {
    try {
      await writeStudioImage(work)
    } catch {
      libraryError.value = true
    }
    // A library read that is still running must finish first, or it would drop this image.
    if (load) await load
    if (!images.value.some((item) => item.id === work.id)) images.value = [work, ...images.value]
  }

  function run(
    input: ImageModelRequest,
    meta: {
      modelLabel: string
      displayPrompt?: string
      parent?: Pick<StudioImage, 'id' | 'rootId'>
    } = {
      modelLabel: input.modelId
    }
  ): Promise<StudioImage | null> {
    if (running.value) return Promise.resolve(null)
    const requestId = crypto.randomUUID()
    const displayPrompt = meta.displayPrompt?.trim() || input.prompt
    activeRequestId = requestId
    running.value = true
    error.value = ''
    section.value = 'library'
    const result = generate(requestId, input, displayPrompt, meta.parent)
    pending.value = {
      prompt: displayPrompt,
      modelLabel: meta.modelLabel,
      parentId: meta.parent?.id ?? null,
      result
    }
    return result
  }

  async function generate(
    requestId: string,
    input: ImageModelRequest,
    displayPrompt: string,
    parent?: Pick<StudioImage, 'id' | 'rootId'>
  ): Promise<StudioImage | null> {
    try {
      await loadLibrary()
      if (activeRequestId !== requestId) return null
      const output = await callApi(() => getApi().models.invokeImage({ ...input, requestId }))
      if (activeRequestId !== requestId) return null
      const result = await rasterizeSvgImageResult(output, input.size)
      if (activeRequestId !== requestId) return null
      const work = createStudioImage({
        prompt: displayPrompt,
        modelId: input.modelId,
        base64: result.base64,
        mimeType: result.mimeType,
        fallbackModelId: result.fallbackModelId,
        origin: 'studio',
        parent
      })
      await save(work)
      return activeRequestId === requestId ? work : null
    } catch (failure) {
      if (activeRequestId === requestId && !isImageCancelled(failure)) {
        error.value = getErrorMessage(failure)
      }
      return null
    } finally {
      if (activeRequestId === requestId) {
        activeRequestId = null
        running.value = false
        pending.value = null
      }
    }
  }

  /** Keep an image generated elsewhere, such as in chat. Failures never reach the caller. */
  async function keep(input: {
    prompt: string
    modelId: string
    base64: string
    mimeType: string
    origin: NonNullable<StudioImage['origin']>
  }): Promise<void> {
    try {
      await save(createStudioImage(input))
    } catch {
      libraryError.value = true
    }
  }

  async function stop(): Promise<void> {
    const requestId = activeRequestId
    if (!requestId) return
    activeRequestId = null
    running.value = false
    pending.value = null
    error.value = ''
    await callApi(() => getApi().models.cancelImage(requestId)).catch(() => undefined)
  }

  async function remove(id: string): Promise<void> {
    try {
      await removeStudioImage(id)
      images.value = images.value.filter((work) => work.id !== id)
    } catch {
      libraryError.value = true
    }
  }

  return {
    images,
    prompt,
    editPrompt,
    model,
    quality,
    source,
    section,
    running,
    pending,
    error,
    stop,
    loadingLibrary,
    libraryError,
    loadLibrary,
    run,
    keep,
    remove
  }
})
