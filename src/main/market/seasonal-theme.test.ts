import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHRISTMAS_THEME_PACKAGE,
  isChristmasOfferPeriod,
  isSpringOfferPeriod,
  parseSeasonalDate,
  seasonalThemeSchedule,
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

  function setup(options: { installed?: string[]; now?: Date; prefetchEnabled?: boolean } = {}) {
    const themes = (options.installed ?? []).map((packId) => ({ packId }))
    const market = {
      installed: vi.fn(async () => ({ themes })),
      install: vi.fn(async (name: string) => {
        themes.push({ packId: name.replace('@piharness/theme-', '') })
      })
    }
    let now = options.now ?? new Date(2026, 11, 1)
    const onError = vi.fn()
    const service = new SeasonalThemeService({
      directory,
      market,
      now: () => now,
      prefetchEnabled: options.prefetchEnabled,
      prefetchDelayMs: 0,
      onError
    })
    return {
      service,
      market,
      themes,
      onError,
      setDate(value: Date) {
        now = value
      }
    }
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
    await expect(service.offer()).resolves.toBeNull()
    expect(market.install).not.toHaveBeenCalled()
  })

  it('prompts every opening through December 31 regardless of old answers or the year', async () => {
    const file = path.join(directory, 'seasonal-themes.json')
    await fs.writeFile(file, JSON.stringify({ christmasOfferYear: 2026, extra: 'keep' }))
    for (const date of [FIRST_OFFER_DAY, new Date(2026, 11, 31, 23, 59), new Date(2029, 11, 18)]) {
      const { service, market } = setup({ installed: ['christmas'], now: date })
      await expect(service.offer()).resolves.toBe('christmas')
      await expect(service.offer()).resolves.toBe('christmas')
      expect(market.install).not.toHaveBeenCalled()
    }
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toMatchObject({
      extra: 'keep',
      christmasPrefetched: true
    })
  })

  it('installs on the first Christmas offer if the user missed the early download', async () => {
    const { service, market } = setup({ now: FIRST_OFFER_DAY })
    await expect(service.offer()).resolves.toBe('christmas')
    expect(market.install).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)
  })

  it.each([
    new Date(2026, 10, 30, 23, 59),
    new Date(2027, 2, 1),
    new Date(2028, 2, 1)
  ])('does no seasonal work on %s', async (now) => {
    const { service, market } = setup({ now })
    await expect(service.prefetch()).resolves.toBe(false)
    await expect(service.offer()).resolves.toBeNull()
    expect(market.installed).not.toHaveBeenCalled()
    expect(market.install).not.toHaveBeenCalled()
  })

  it('prepares each campaign across month boundaries without restarting the app', async () => {
    vi.useFakeTimers()
    const { service, market, setDate } = setup({ now: new Date(2026, 10, 30, 23, 59) })
    try {
      service.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(market.install).not.toHaveBeenCalled()
      setDate(new Date(2026, 11, 1))
      await expect(service.offer()).resolves.toBeNull()
      setDate(new Date(2026, 11, 18))
      await expect(service.offer()).resolves.toBe('christmas')
      expect(market.install).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)
      setDate(new Date(2027, 0, 1))
      await expect(service.offer()).resolves.toBeNull()
      expect(market.installed).toHaveBeenCalledTimes(2)
      setDate(new Date(2027, 0, 31, 23, 59))
      await expect(service.offer()).resolves.toBeNull()
      setDate(new Date(2027, 1, 1))
      await expect(service.offer()).resolves.toBe('springFestival')
      expect(market.install.mock.calls.flat()).toEqual([
        CHRISTMAS_THEME_PACKAGE,
        '@piharness/theme-spring-of-the-goat',
        '@piharness/theme-snowy-spring-festival'
      ])
      setDate(new Date(2027, 2, 1))
      await expect(service.offer()).resolves.toBeNull()
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it.each([
    { installed: [], expected: ['spring-of-the-goat', 'snowy-spring-festival'] },
    { installed: ['spring-of-the-goat'], expected: ['snowy-spring-festival'] },
    { installed: ['snowy-spring-festival'], expected: ['spring-of-the-goat'] },
    { installed: ['spring-of-the-goat', 'snowy-spring-festival'], expected: [] }
  ])(
    'downloads only missing spring packs on January 1 with $installed already installed',
    async ({ installed, expected }) => {
      const { service, market } = setup({ now: new Date(2027, 0, 1), installed })
      await expect(Promise.all([service.prefetch(), service.prefetch()])).resolves.toEqual([
        true,
        true
      ])
      expect(market.install.mock.calls.flat()).toEqual(
        expected.map((id) => '@piharness/theme-' + id)
      )
      await expect(service.offer()).resolves.toBeNull()
      const removed = setup({ now: new Date(2027, 1, 1) })
      await expect(removed.service.offer()).resolves.toBe('springFestival')
      expect(removed.market.install).not.toHaveBeenCalled()
    }
  )

  it('coalesces late installation and simultaneous February invitations', async () => {
    const { service, market } = setup({ now: new Date(2027, 1, 28, 23, 59) })
    await expect(
      Promise.all([service.offer(), service.prefetch(), service.offer()])
    ).resolves.toEqual(['springFestival', true, 'springFestival'])
    expect(market.install).toHaveBeenCalledTimes(2)
  })

  it('still installs the second pack on failure and retries only the missing one', async () => {
    const { service, market, onError } = setup({ now: new Date(2027, 0, 2) })
    market.install.mockRejectedValueOnce(new Error('offline'))
    await expect(service.prefetch()).resolves.toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    expect(market.install).toHaveBeenCalledTimes(2)
    const next = setup({ now: new Date(2027, 1, 1), installed: ['snowy-spring-festival'] })
    await expect(next.service.offer()).resolves.toBe('springFestival')
    expect(next.market.install).toHaveBeenCalledExactlyOnceWith(
      '@piharness/theme-spring-of-the-goat'
    )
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
  it('keeps the system calendar and downloads on normal installed launches', () => {
    const schedule = seasonalThemeSchedule({
      packaged: true,
      isolatedTest: false,
      date: '2026-06-01',
      localCatalog: false
    })
    expect(schedule.now).toBeUndefined()
    expect(schedule.prefetchEnabled).toBe(true)
  })

  it.each([
    { packaged: true, localCatalog: false },
    { packaged: false, localCatalog: false },
    { packaged: false, localCatalog: true }
  ])(
    'isolates the test calendar with packaged=$packaged and localCatalog=$localCatalog',
    ({ packaged, localCatalog }) => {
      const schedule = seasonalThemeSchedule({
        packaged,
        isolatedTest: true,
        date: '2026-06-01',
        localCatalog
      })
      expect(schedule.now?.()).toEqual(new Date(2026, 5, 1, 12))
      expect(schedule.prefetchEnabled).toBe(localCatalog)
    }
  )

  it('uses local dates every year, including Lunar New Year in January', () => {
    for (const year of [2026, 2027, 2030]) {
      expect(isChristmasOfferPeriod(new Date(year, 11, 17, 23, 59))).toBe(false)
      expect(isChristmasOfferPeriod(new Date(year, 11, 18))).toBe(true)
      expect(isChristmasOfferPeriod(new Date(year, 11, 31, 23, 59))).toBe(true)
      expect(isChristmasOfferPeriod(new Date(year + 1, 0, 1))).toBe(false)
    }
    expect(isSpringOfferPeriod(new Date(2027, 0, 31, 23, 59))).toBe(false)
    expect(isSpringOfferPeriod(new Date(2027, 1, 1))).toBe(true)
    expect(isSpringOfferPeriod(new Date(2027, 1, 28, 23, 59))).toBe(true)
    expect(isSpringOfferPeriod(new Date(2027, 2, 1))).toBe(false)
    expect(isSpringOfferPeriod(new Date(2028, 0, 25, 23, 59))).toBe(false)
    expect(isSpringOfferPeriod(new Date(2028, 0, 26))).toBe(true)
    expect(isSpringOfferPeriod(new Date(2028, 1, 29))).toBe(true)
    expect(isSpringOfferPeriod(new Date(2039, 1, 1))).toBe(true)
  })

  it('parses only valid local dates', () => {
    expect(parseSeasonalDate('2026-12-18')?.getDate()).toBe(18)
    expect(parseSeasonalDate('2026-02-30')).toBeNull()
    expect(parseSeasonalDate('12/25/2026')).toBeNull()
    expect(parseSeasonalDate(undefined)).toBeNull()
  })
})
