import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type {
  VideoGenerationRequest,
  VideoOutputTarget,
  VideoSourceImage,
  VideoTaskView
} from '@shared/video/types'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { useMediaSessions } from '@renderer/features/media-sessions/store'
import { readVideoTurns, videoTurnImageUrl, writeVideoTurn, type VideoTurnRecord } from './turn-store'

function isCancelled(failure: unknown): boolean {
  if (!failure || typeof failure !== 'object') return false
  const record = failure as { details?: unknown; context?: unknown }
  return [record.details, record.context].some(
    (value) =>
      !!value && typeof value === 'object' && (value as { cancelled?: boolean }).cancelled === true
  )
}

export interface VideoPromptInput {
  providerKey: string
  modelId: string
  prompt: string
  mode: 't2v' | 'i2v'
  sourceImage?: VideoSourceImage
  /** Data URL used for the user bubble thumbnail. */
  imageUrl?: string
  size?: string
  aspectRatio?: string
  resolution?: string
  duration?: number
  generateAudio?: boolean
  /** Passed straight through: the media sidebar chose it. */
  target?: VideoOutputTarget
  /** Only set when the user confirmed a second paid attempt (usage log checked). */
  resubmit?: boolean
}

/**
 * One chat-style turn: what the user asked for and the task it produced.
 * The task record carries no prompt, so the user's side of a restored turn is
 * read from the renderer-side turn store.
 */
export interface VideoTimelineEntry {
  key: string
  operationId: string | null
  /** Media session that owns the turn; older tasks carry the record's value. */
  sessionId: string | null
  prompt: string
  mode: 't2v' | 'i2v'
  imageUrl: string | null
  task: VideoTaskView | null
  error: string
  pending: boolean
  createdAt: number
}

export const useVideoStudio = defineStore('video-studio', () => {
  const mediaSessions = useMediaSessions()
  const entries = shallowRef<VideoTimelineEntry[]>([])
  /** The timeline shows one media session at a time. */
  const visibleEntries = computed(() => {
    const activeId = mediaSessions.active.video ?? null
    // No active session shows nothing: turns of a deleted session must not
    // reappear just because the session list is empty.
    if (!activeId) return []
    return entries.value.filter(
      (entry) => mediaSessions.ownerOf('video', entry.sessionId) === activeId
    )
  })
  const prompt = ref('')
  const generateAudio = ref(false)
  const source = shallowRef<VideoSourceImage | null>(null)
  const sourceUrl = ref('')
  const running = ref(false)
  const loading = ref(false)
  let activeKey: string | null = null
  let activeRequestId: string | null = null
  let load: Promise<void> | undefined

  function sortEntries(): void {
    entries.value = [...entries.value].sort((a, b) => a.createdAt - b.createdAt)
  }

  function patchEntry(key: string, patch: Partial<VideoTimelineEntry>): void {
    entries.value = entries.value.map((entry) =>
      entry.key === key ? { ...entry, ...patch } : entry
    )
  }

  function findByOperation(operationId: string): VideoTimelineEntry | undefined {
    return entries.value.find((entry) => entry.operationId === operationId)
  }

  function mergeTask(task: VideoTaskView): void {
    const existing = findByOperation(task.operationId)
    if (existing) {
      patchEntry(existing.key, { task, pending: false, error: '' })
      return
    }
    entries.value = [
      ...entries.value,
      {
        key: crypto.randomUUID(),
        operationId: task.operationId,
        sessionId: task.sessionId,
        prompt: '',
        mode: task.mode,
        imageUrl: null,
        task,
        error: '',
        pending: false,
        createdAt: task.createdAt
      }
    ]
    sortEntries()
  }

  /** Rebuild the user side of restored turns from the prompt history. */
  async function attachSavedTurns(): Promise<void> {
    const operationIds = new Set(
      entries.value.flatMap((entry) => (entry.operationId ? [entry.operationId] : []))
    )
    if (!operationIds.size) return
    const saved = await readVideoTurns().catch(() => [] as VideoTurnRecord[])
    const turns = new Map(
      saved
        .filter((turn) => operationIds.has(turn.operationId))
        .map((turn) => [turn.operationId, turn])
    )
    if (!turns.size) return
    entries.value = entries.value.map((entry) => {
      const turn = entry.operationId ? turns.get(entry.operationId) : undefined
      if (!turn) return entry
      return {
        ...entry,
        prompt: entry.prompt || turn.prompt,
        imageUrl:
          entry.imageUrl ??
          (turn.hasReferenceImage && entry.operationId
            ? videoTurnImageUrl(entry.operationId)
            : null)
      }
    })
  }

  function loadTasks(): Promise<void> {
    if (load) return load
    loading.value = true
    load = callApi(() => getApi().video.list(50))
      .then(async (list) => {
        for (const task of [...list].sort((a, b) => a.createdAt - b.createdAt)) mergeTask(task)
        sortEntries()
        await attachSavedTurns()
      })
      .catch(() => {
        load = undefined
      })
      .finally(() => {
        loading.value = false
      })
    return load
  }

  function setSource(image: VideoSourceImage | null, url = ''): void {
    source.value = image
    sourceUrl.value = url
  }

  async function run(input: VideoPromptInput): Promise<void> {
    if (running.value) return
    const key = crypto.randomUUID()
    const requestId = crypto.randomUUID()
    const sessionId = mediaSessions.ensure('video')
    activeKey = key
    activeRequestId = requestId
    running.value = true
    entries.value = [
      ...entries.value,
      {
        key,
        operationId: null,
        sessionId,
        prompt: input.prompt,
        mode: input.mode,
        imageUrl: input.imageUrl ?? null,
        task: null,
        error: '',
        pending: true,
        createdAt: Date.now()
      }
    ]
    try {
      const request: VideoGenerationRequest & { requestId: string } = {
        providerKey: input.providerKey,
        modelId: input.modelId,
        mode: input.mode,
        prompt: input.prompt,
        sessionId,
        requestId,
        ...(input.sourceImage ? { sourceImage: input.sourceImage } : {}),
        ...(input.size ? { size: input.size } : {}),
        ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
        ...(input.resolution ? { resolution: input.resolution } : {}),
        ...(input.duration ? { duration: input.duration } : {}),
        // The switch is an instruction: `false` means "ask for a silent
        // video", so the boolean is forwarded as sent.
        ...(input.generateAudio === undefined ? {} : { generateAudio: input.generateAudio }),
        ...(input.resubmit ? { resubmit: true } : {}),
        ...(input.target ? { target: input.target } : {})
      }
      const result = await callApi(() => getApi().video.generate(request))
      if (activeKey !== key) return
      patchEntry(key, {
        operationId: result.task.operationId,
        task: result.task,
        pending: false
      })
      // Keep the user's side of the turn across a reload, the way the task
      // record keeps the assistant's result. The run is not finished until
      // this settles, so a reload right after the result cannot lose it.
      await writeVideoTurn({
        operationId: result.task.operationId,
        prompt: input.prompt,
        mode: input.mode,
        sessionId,
        ...(input.imageUrl ? { referenceImageUrl: input.imageUrl } : {})
      }).catch(() => undefined)
    } catch (failure) {
      const message = isCancelled(failure) ? '' : getErrorMessage(failure)
      if (activeKey === key) patchEntry(key, { pending: false, error: message })
    } finally {
      if (activeKey === key) {
        activeKey = null
        activeRequestId = null
        running.value = false
      }
    }
  }

  async function stop(): Promise<void> {
    const requestId = activeRequestId
    const key = activeKey
    if (!requestId) return
    activeKey = null
    activeRequestId = null
    running.value = false
    await callApi(() => getApi().video.cancel(requestId)).catch(() => undefined)
    if (key) patchEntry(key, { pending: false })
    load = undefined
    await loadTasks().catch(() => undefined)
  }

  /** Read-only: re-query an existing task (and retry its download when needed). */
  async function query(operationId: string): Promise<void> {
    try {
      const result = await callApi(() => getApi().video.query(operationId))
      mergeTask(result.task)
    } catch (failure) {
      // The failure belongs to the turn that asked, not to the composer.
      const existing = findByOperation(operationId)
      if (existing) patchEntry(existing.key, { error: getErrorMessage(failure) })
    }
  }

  return {
    entries,
    visibleEntries,
    prompt,
    generateAudio,
    source,
    sourceUrl,
    running,
    loading,
    loadTasks,
    setSource,
    run,
    stop,
    query
  }
})
