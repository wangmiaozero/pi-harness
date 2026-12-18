import { IPC_INVOKE } from '@shared/ipc/channels'
import { testConnectionRequestIdSchema, testConnectionSchema } from '@shared/schemas/domain'
import { ValidationError } from '../services/errors'
import type { ProviderService } from '../services/provider-service'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerProviderConnection(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  providers: Pick<ProviderService, 'testConnection'>
) {
  const pending = new Map<string, AbortController>()
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerTestConnection,
    [{ schema: testConnectionSchema, message: 'Invalid test input' }],
    async (_event, parsed) => {
      const { requestId, ...test } = parsed
      if (!requestId) return providers.testConnection(test)
      if (pending.has(requestId)) throw new ValidationError('Connection test already running')
      const controller = new AbortController()
      pending.set(requestId, controller)
      try {
        return await providers.testConnection(test, controller.signal)
      } finally {
        pending.delete(requestId)
      }
    }
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerCancelConnectionTest,
    [{ schema: testConnectionRequestIdSchema, message: 'Invalid connection test ID' }],
    (_event, requestId) => {
      pending.get(requestId)?.abort()
    }
  )
}
