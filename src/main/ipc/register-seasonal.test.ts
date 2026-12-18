import { describe, expect, it, vi } from 'vitest'
import type { SeasonalThemeOffer } from '@shared/market/types'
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
    const offer = vi.fn<() => Promise<SeasonalThemeOffer | null>>()
    registerSeasonalIpc(ipc, (fn) => fn(), { offer })
    return { request: handlers.get(IPC_INVOKE.seasonalThemeOffer)!, offer }
  }

  it.each(['christmas', 'springFestival', null] as const)(
    'reports %s without renderer arguments',
    async (result) => {
      const { request, offer } = setup()
      offer.mockResolvedValue(result)
      await expect(request({})).resolves.toBe(result)
      expect(offer).toHaveBeenCalledExactlyOnceWith()
    }
  )

  it('rejects renderer-supplied dates, package names and years before touching state', async () => {
    const { request, offer } = setup()
    for (const arg of [{ date: '2027-02-01' }, '@piharness/theme-christmas', 2027]) {
      await expect(request({}, arg)).rejects.toThrow('Invalid seasonal request')
    }
    expect(offer).not.toHaveBeenCalled()
  })

  it('rejects an unexpected response from the service', async () => {
    const { request, offer } = setup()
    offer.mockResolvedValue('unknown' as never)
    await expect(request({})).rejects.toThrow()
  })
})
