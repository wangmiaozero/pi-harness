import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHRISTMAS_THEME_PACKAGE,
  isChristmasOfferPeriod,
  parseSeasonalDate,
  SeasonalThemeService
} from './seasonal-theme'

vi.mock('../services/logger', () => ({ log: { config: { warn: vi.fn() } } }))

const FIRST_OFFER_DAY = new Date(2026, 11, 18, 9)

describe('SeasonalThemeService', () => {
  let directory: string

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-harness-seasonal-'))
  })

  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true })
  })

  function setup(options: { installed?: boolean; now?: Date; prefetchEnabled?: boolean } = {}) {
    const themes: Array<{ packId: string }> = options.installed ? [{ packId: 'christmas' }] : []
    const market = {
      installed: vi.fn(async () => ({ themes })),
      install: vi.fn(async () => {
        themes.push({ packId: 'christmas' })
      })
    }
    const onError = vi.fn()
    const service = new SeasonalThemeService({
      directory,
      market,
      now: () => options.now ?? new Date(2026, 6, 1),
      prefetchEnabled: options.prefetchEnabled,
      prefetchDelayMs: 0,
      onError
    })
    return { service, market, themes, onError }
  }

  it('downloads the Christmas theme once and never again after the user removes it', async () => {
    const first = setup()
    await expect(first.service.prefetch()).resolves.toBe(true)
    expect(first.market.install).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)

    const removed = setup()
    await expect(removed.service.prefetch()).resolves.toBe(false)
    expect(removed.market.install).not.toHaveBeenCalled()
  })

  it('shares one download between concurrent callers', async () => {
    const { service, market } = setup()
    const results = await Promise.all([service.prefetch(), service.prefetch()])
    expect(results).toEqual([true, true])
    expect(market.install).toHaveBeenCalledOnce()
  })

  it('retries on the next start after a failed download', async () => {
    const failed = setup()
    failed.market.install.mockRejectedValueOnce(new Error('offline'))
    await expect(failed.service.prefetch()).resolves.toBe(false)
    expect(failed.onError).toHaveBeenCalledOnce()

    const retried = setup()
    await expect(retried.service.prefetch()).resolves.toBe(true)
    expect(retried.market.install).toHaveBeenCalledOnce()
  })

  it('retries a failed background download while the app stays open', async () => {
    vi.useFakeTimers()
    const { service, market, onError } = setup()
    market.installed.mockRejectedValueOnce(new Error('offline'))
    try {
      service.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(onError).toHaveBeenCalledOnce()
      expect(market.install).not.toHaveBeenCalled()

      await vi.advanceTimersToNextTimerAsync()
      expect(market.installed).toHaveBeenCalledTimes(2)
      await expect(service.prefetch()).resolves.toBe(true)
      expect(market.install).toHaveBeenCalledOnce()
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it('does not download when prefetching is disabled', async () => {
    const { service, market } = setup({ prefetchEnabled: false, now: FIRST_OFFER_DAY })
    service.start()
    await expect(service.christmasOffer()).resolves.toBe(false)
    expect(market.install).not.toHaveBeenCalled()
  })

  it('offers the installed theme starting on December 18 once per year', async () => {
    const { service } = setup({ installed: true, now: FIRST_OFFER_DAY })
    await expect(service.christmasOffer()).resolves.toBe(true)
    await service.answerChristmasOffer()
    await expect(service.christmasOffer()).resolves.toBe(false)

    const nextYear = setup({ installed: true, now: new Date(2027, 11, 25, 20) })
    await expect(nextYear.service.christmasOffer()).resolves.toBe(true)
  })

  it('does not offer the theme on other days', async () => {
    const { service, market } = setup({ installed: true, now: new Date(2026, 11, 17, 23) })
    await expect(service.christmasOffer()).resolves.toBe(false)
    expect(market.installed).not.toHaveBeenCalled()
  })

  it('downloads the theme on December 18 when it is still missing', async () => {
    const { service, market } = setup({ now: FIRST_OFFER_DAY })
    await expect(service.christmasOffer()).resolves.toBe(true)
    expect(market.install).toHaveBeenCalledOnce()
  })

  it('starts the quiet download after the startup delay', async () => {
    vi.useFakeTimers()
    try {
      const { service, market } = setup()
      service.start()
      expect(market.installed).not.toHaveBeenCalled()
      await vi.runAllTimersAsync()
      expect(market.installed).toHaveBeenCalled()
      await expect(service.prefetch()).resolves.toBe(true)
      service.stop()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('seasonal dates', () => {
  it('recognizes December 18 through 25 in local time', () => {
    expect(isChristmasOfferPeriod(new Date(2026, 11, 17, 23, 59))).toBe(false)
    expect(isChristmasOfferPeriod(new Date(2026, 11, 18, 0, 0))).toBe(true)
    expect(isChristmasOfferPeriod(new Date(2026, 11, 25, 23, 59))).toBe(true)
    expect(isChristmasOfferPeriod(new Date(2026, 11, 26, 0, 0))).toBe(false)
  })

  it('parses only valid local dates', () => {
    expect(parseSeasonalDate('2026-12-18')?.getDate()).toBe(18)
    expect(parseSeasonalDate('2026-02-30')).toBeNull()
    expect(parseSeasonalDate('12/25/2026')).toBeNull()
    expect(parseSeasonalDate(undefined)).toBeNull()
  })
})
