import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import type { LocalProviderGateway } from '../services/local-provider-gateway'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

const startInput = z.strictObject({ port: z.number().int().min(0).max(65535) })

export function registerLocalProviderGateway(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  gateway: Pick<LocalProviderGateway, 'status' | 'start' | 'stop' | 'copyKey'>,
  copy: (value: string) => void
): void {
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerGatewayState,
    [{ schema: z.undefined(), message: 'Invalid gateway status request' }],
    () => gateway.status()
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerGatewayStart,
    [{ schema: startInput, message: 'Invalid gateway port' }],
    (_event, parsed) => gateway.start(parsed.port)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerGatewayStop,
    [{ schema: z.undefined(), message: 'Invalid gateway stop request' }],
    () => gateway.stop()
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.providerGatewayCopyKey,
    [{ schema: z.undefined(), message: 'Invalid gateway key request' }],
    () => gateway.copyKey(copy)
  )
}
