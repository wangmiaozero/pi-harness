import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { ImageModelRequest } from '@shared/ipc/api-types'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { useMediaOutput } from '@renderer/features/media-output/use-media-output'
import { useMediaSessions } from '@renderer/features/media-sessions/store'
import { rasterizeSvgImageResult } from '@renderer/utils/svg-rasterize'
import { blobToBase64 } from './image-files'
import { readImageLibrary, removeStudioImage, writeStudioImage, type StudioImage } from './library'

function isImageCancelled(failure: unknown): boolean {
  if (!failure || typeof failure !== 'object') return false
  const record = failure as { details?: unknown; context?: unknown }
  return [record.details, record.context].some(
    (value) =>
      !!value && typeof value === 'object' && (value as { cancelled?: boolean }).cancelled === true
  )
}

/**
 * A generation that failed before an image existed. The request stays in the
 * thread with the error under it, the way a chat turn does, so the prompt is
 * never lost when the provider refuses it.
 */
export interface FailedImageTurn {
  prompt: string
  modelId: string
  sessionId: string
  error: string
  createdAt: number
}

export const useImageStudio = defineStore('image-studio', () => {
  const images = shallowRef<StudioImage[]>([])
  const prompt = ref('')
  const model = ref('')
  const quality = ref<NonNullable<ImageModelRequest['quality']>>('auto')
  const source = shallowRef<ImageModelRequest['sourceImage']>()
  const running = ref(false)
  const loadingLibrary = ref(false)
  const libraryError = ref(false)
  const error = ref('')
  const failedTurn = shallowRef<FailedImageTurn | null>(null)
  /** The destination is chosen in the media sidebar, not here. */
  const output = useMediaOutput()
  const mediaSessions = useMediaSessions()
  const lastSavedPath = ref('')
  /** The gallery shows one media session; the library keeps every image. */
  const galleryImages = computed(() => {
    const activeId = mediaSessions.active.image ?? null
    // No active session shows nothing: items of a deleted session must not
    // reappear just because the session list is empty.
    if (!activeId) return []
    return images.value.filter(
      (work) => mediaSessions.ownerOf('image', work.sessionId) === activeId
    )
  })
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

  async function run(input: ImageModelRequest): Promise<void> {
    if (running.value) return
    const requestId = crypto.randomUUID()
    activeRequestId = requestId
    running.value = true
    error.value = ''
    failedTurn.value = null
    try {
      await loadLibrary()
      const output = await callApi(() => getApi().models.invokeImage({ ...input, requestId }))
      if (activeRequestId !== requestId) return
      const result = await rasterizeSvgImageResult(output, input.size)
      const work: StudioImage = {
        id: crypto.randomUUID(),
        prompt: input.prompt,
        modelId: input.modelId,
        createdAt: Date.now(),
        sessionId: mediaSessions.ensure('image'),
        image: new Blob(
          [Uint8Array.from(atob(result.base64), (character) => character.charCodeAt(0))],
          { type: result.mimeType }
        ),
        fallbackModelId: result.fallbackModelId
      }
      try {
        await writeStudioImage(work)
      } catch {
        libraryError.value = true
      }
      images.value = [work, ...images.value]
      // The library keeps the gallery; the disk copy is what the user picked.
      await saveToDisk(work)
    } catch (failure) {
      if (activeRequestId === requestId && !isImageCancelled(failure)) {
        // The failure belongs to the turn, not to the composer: the composer
        // keeps the prompt so it can be sent again.
        failedTurn.value = {
          prompt: input.prompt,
          modelId: input.modelId,
          sessionId: mediaSessions.ensure('image'),
          error: getErrorMessage(failure),
          createdAt: Date.now()
        }
      }
    } finally {
      if (activeRequestId === requestId) {
        activeRequestId = null
        running.value = false
      }
    }
  }

  async function saveToDisk(work: StudioImage): Promise<void> {
    try {
      const base64 = await blobToBase64(work.image)
      const saved = await callApi(() =>
        getApi().models.saveImage({
          scope: output.scope.value,
          ...(output.scope.value === 'project' && output.projectRoot.value
            ? { projectRoot: output.projectRoot.value }
            : {}),
          mimeType: work.image.type,
          base64,
          name: work.modelId.replace(/[^\w.-]+/g, '-').slice(0, 60)
        })
      )
      lastSavedPath.value = saved.path
    } catch (failure) {
      // A failed disk write must not lose the image that was already generated.
      error.value = getErrorMessage(failure)
    }
  }

  async function stop(): Promise<void> {
    const requestId = activeRequestId
    if (!requestId) return
    activeRequestId = null
    running.value = false
    error.value = ''
    failedTurn.value = null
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
    galleryImages,
    prompt,
    model,
    quality,
    source,
    running,
    error,
    failedTurn,
    stop,
    loadingLibrary,
    libraryError,
    lastSavedPath,
    loadLibrary,
    run,
    remove
  }
})
