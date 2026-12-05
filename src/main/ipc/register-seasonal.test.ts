import { describe, expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerSeasonalIpc } from './register-seasonal'
import type { IpcHandleRegistrar } from './trusted-ipc'

describe('seasonal theme IPC', () => {
  function setup() {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
    const ipc = {
      handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(channel, handler)
    } as unknown as IpcHandleRegistrar
    const christmasOffer = vi.fn(async () => true)
    const answerChristmasOffer = vi.fn(async () => undefined)
    registerSeasonalIpc(ipc, (fn) => fn(), { christmasOffer, answerChristmasOffer })
    return { handlers, christmasOffer, answerChristmasOffer }
  }

  it('reports and records the Christmas offer without arguments', async () => {
    const { handlers, christmasOffer, answerChristmasOffer } = setup()
    await expect(handlers.get(IPC_INVOKE.seasonalChristmasOffer)!({})).resolves.toBe(true)
    await handlers.get(IPC_INVOKE.seasonalChristmasOfferAnswer)!({})
    expect(christmasOffer).toHaveBeenCalledOnce()
    expect(answerChristmasOffer).toHaveBeenCalledOnce()
  })

  it('rejects renderer-supplied dates or years before touching state', async () => {
    const { handlers, christmasOffer, answerChristmasOffer } = setup()
    await expect(
      handlers.get(IPC_INVOKE.seasonalChristmasOffer)!({}, { date: '2026-12-25' })
    ).rejects.toThrow('Invalid seasonal request')
    await expect(
      handlers.get(IPC_INVOKE.seasonalChristmasOfferAnswer)!({}, 2026)
    ).rejects.toThrow('Invalid seasonal request')
    expect(christmasOffer).not.toHaveBeenCalled()
    expect(answerChristmasOffer).not.toHaveBeenCalled()
  })
})
