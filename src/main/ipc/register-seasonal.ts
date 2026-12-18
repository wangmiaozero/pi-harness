import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { noArgsSchema } from '@shared/schemas/ipc'
import type { SeasonalThemeService } from '../market/seasonal-theme'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerSeasonalIpc(
  ipc: IpcHandleRegistrar,
  wrap: <T>(fn: () => Promise<T>) => Promise<unknown>,
  seasonal: Pick<SeasonalThemeService, 'offer'>
): void {
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.seasonalThemeOffer,
    [{ args: noArgsSchema, message: 'Invalid seasonal request' }],
    async () =>
      z
        .enum(['christmas', 'springFestival'])
        .nullable()
        .parse(await seasonal.offer())
  )
}
