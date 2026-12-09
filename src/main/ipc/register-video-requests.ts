import { IPC_INVOKE } from '@shared/ipc/channels'
import { testConnectionRequestIdSchema } from '@shared/schemas/domain'
import { videoTaskListSchema, videoTaskQuerySchema, videoTurnImageSchema } from '@shared/schemas/video'
import { ValidationError } from '../services/errors'
import type { VideoService } from '../services/video/video-service'
import type { VideoTurnCache } from '../services/video/video-turn-cache'
import type { IpcHandleRegistrar } from './trusted-ipc'

/**
 * Video IPC never accepts a filesystem path or a credential. Generate is the
 * only paid call; query/list/cancel are local or read-only upstream reads.
 */
export function registerVideoRequests(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  video: Pick<VideoService, 'generate' | 'query' | 'list'>,
  turnImages?: Pick<VideoTurnCache, 'save'>
) {
  const pending = new Map<string, AbortController>()

  ipc.handle(IPC_INVOKE.videoGenerate, (_event, input: unknown) =>
    wrap(async () => {
      const { requestId, body } = splitVideoRequest(input)
      if (!requestId) return video.generate(body)
      if (pending.has(requestId)) throw new ValidationError('Video request already running')
      const controller = new AbortController()
      pending.set(requestId, controller)
      try {
        return await video.generate(body, controller.signal)
      } finally {
        pending.delete(requestId)
      }
    })
  )

  ipc.handle(IPC_INVOKE.videoQuery, (_event, input: unknown) =>
    wrap(async () => {
      const parsed = videoTaskQuerySchema.safeParse(input)
      if (!parsed.success) throw new ValidationError('Invalid video task query')
      return video.query(parsed.data.operationId)
    })
  )

  ipc.handle(IPC_INVOKE.videoList, (_event, input: unknown) =>
    wrap(async () => {
      const parsed = videoTaskListSchema.safeParse(input)
      if (!parsed.success) throw new ValidationError('Invalid video task list query')
      return video.list(parsed.data?.limit)
    })
  )

  ipc.handle(IPC_INVOKE.videoCancel, (_event, input: unknown) =>
    wrap(async () => {
      const parsed = testConnectionRequestIdSchema.safeParse(input)
      if (!parsed.success) throw new ValidationError('Invalid video request ID')
      pending.get(parsed.data)?.abort()
    })
  )

  // The reference image is cached as a file under user data, never inside the
  // task record: the renderer stores only the index entry it gets back.
  ipc.handle(IPC_INVOKE.videoSaveTurnImage, (_event, input: unknown) =>
    wrap(async () => {
      if (!turnImages) throw new ValidationError('Video turn cache is unavailable')
      const parsed = videoTurnImageSchema.safeParse(input)
      if (!parsed.success) throw new ValidationError('Invalid video turn image')
      await turnImages.save(parsed.data)
    })
  )
}

function splitVideoRequest(input: unknown): { requestId?: string; body: unknown } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { body: input }
  const record = { ...(input as Record<string, unknown>) }
  const requestId = record.requestId
  delete record.requestId
  if (requestId === undefined) return { body: record }
  const parsed = testConnectionRequestIdSchema.safeParse(requestId)
  if (!parsed.success) throw new ValidationError('Invalid video request ID')
  return { requestId: parsed.data, body: record }
}
