import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { noArgsSchema } from '@shared/schemas/ipc'
import type { SeasonalThemeService } from '../market/seasonal-theme'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

export function registerSeasonalIpc(
  ipc: IpcHandleRegistrar,
  wrap: <T>(fn: () => Promise<T>) => Promise<unknown>,
  seasonal: Pick<SeasonalThemeService, 'christmasOffer' | 'answerChristmasOffer'>
): void {
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.seasonalChristmasOffer,
    [{ args: noArgsSchema, message: 'Invalid seasonal request' }],
    async () => z.boolean().parse(await seasonal.christmasOffer())
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.seasonalChristmasOfferAnswer,
    [{ args: noArgsSchema, message: 'Invalid seasonal request' }],
    async () => {
      await seasonal.answerChristmasOffer()
    }
  )
}
