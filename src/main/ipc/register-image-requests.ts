import { IPC_INVOKE } from '@shared/ipc/channels'
import { testConnectionRequestIdSchema } from '@shared/schemas/domain'
import { ValidationError } from '../services/errors'
import type { ProviderService } from '../services/provider-service'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerImageRequests(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  providers: Pick<ProviderService, 'invokeImageModel'>
) {
  const pending = new Map<string, AbortController>()
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.modelInvokeImage,
    [{ preprocess: splitImageRequest }],
    async (_event, { requestId, body }) => {
      if (!requestId) return providers.invokeImageModel(body)
      if (pending.has(requestId)) throw new ValidationError('Image request already running')
      const controller = new AbortController()
      pending.set(requestId, controller)
      try {
        return await providers.invokeImageModel(body, controller.signal)
      } finally {
        pending.delete(requestId)
      }
    }
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.modelCancelImage,
    [{ schema: testConnectionRequestIdSchema, message: 'Invalid image request ID' }],
    (_event, requestId) => {
      pending.get(requestId)?.abort()
    }
  )
}

function splitImageRequest(input: unknown): { requestId?: string; body: unknown } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { body: input }
  const record = { ...(input as Record<string, unknown>) }
  const requestId = record.requestId
  delete record.requestId
  if (requestId === undefined) return { body: record }
  const parsed = testConnectionRequestIdSchema.safeParse(requestId)
  if (!parsed.success) throw new ValidationError('Invalid image request ID')
  return { requestId: parsed.data, body: record }
}
