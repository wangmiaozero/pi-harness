import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { providerKeySchema } from '@shared/schemas/domain'
import type { ProviderService } from '../services/provider-service'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerProviderGatewaySwitch(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  providers: Pick<ProviderService, 'setGateway'>
) {
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerSetGateway,
    [
      { schema: providerKeySchema, message: 'Invalid provider key' },
      { schema: z.boolean(), message: 'Invalid gateway state' }
    ],
    (_event, key, enabled) => providers.setGateway(key, enabled)
  )
}
