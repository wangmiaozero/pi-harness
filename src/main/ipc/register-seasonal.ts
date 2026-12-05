import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { noArgsSchema } from '@shared/schemas/ipc'
import { ValidationError } from '../services/errors'
import type { SeasonalThemeService } from '../market/seasonal-theme'
import type { IpcHandleRegistrar } from './trusted-ipc'

export function registerSeasonalIpc(
  ipc: IpcHandleRegistrar,
  wrap: <T>(fn: () => Promise<T>) => Promise<unknown>,
  seasonal: Pick<SeasonalThemeService, 'christmasOffer' | 'answerChristmasOffer'>
): void {
  function parseNoArgs(args: unknown[]): void {
    if (!noArgsSchema.safeParse(args).success) throw new ValidationError('Invalid seasonal request')
  }
  ipc.handle(IPC_INVOKE.seasonalChristmasOffer, (_e, ...args: unknown[]) =>
    wrap(async () => {
      parseNoArgs(args)
      return z.boolean().parse(await seasonal.christmasOffer())
    })
  )
  ipc.handle(IPC_INVOKE.seasonalChristmasOfferAnswer, (_e, ...args: unknown[]) =>
    wrap(async () => {
      parseNoArgs(args)
      await seasonal.answerChristmasOffer()
    })
  )
}
