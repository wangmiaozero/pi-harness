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
      prefetch: vi.fn(async (name: string) => {
        themes.push({ packId: name.replace('@piharness/theme-', '') })
        return true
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
    expect(first.market.prefetch).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)

    const removed = setup()
    await expect(removed.service.prefetch()).resolves.toBe(false)
    expect(removed.market.prefetch).not.toHaveBeenCalled()
  })

  it('stops before downloading when the installed index cannot be read', async () => {
    const { service, market, onError } = setup()
    const error = new Error('Cannot read index.json')
    market.installed.mockRejectedValueOnce(error)
    await expect(service.prefetch()).resolves.toBe(false)
    expect(market.prefetch).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(error)
  })

  it('shares one download between concurrent callers', async () => {
    const { service, market } = setup()
    const results = await Promise.all([service.prefetch(), service.prefetch()])
    expect(results).toEqual([true, true])
    expect(market.prefetch).toHaveBeenCalledOnce()
  })

  it('retries on the next start after a failed download', async () => {
    const failed = setup()
    failed.market.prefetch.mockRejectedValueOnce(new Error('offline'))
    await expect(failed.service.prefetch()).resolves.toBe(false)
    expect(failed.onError).toHaveBeenCalledOnce()

    const retried = setup()
    await expect(retried.service.prefetch()).resolves.toBe(true)
    expect(retried.market.prefetch).toHaveBeenCalledOnce()
  })

  it('persists three attempts across launches and still recognizes a manual install', async () => {
    for (let launch = 1; launch <= 4; launch++) {
      const { service, market } = setup({ now: FIRST_OFFER_DAY })
      market.prefetch.mockRejectedValue(new Error('offline'))
      await expect(Promise.all([service.offer(), service.prefetch()])).resolves.toEqual([
        null,
        false
      ])
      expect(market.prefetch).toHaveBeenCalledTimes(launch <= 3 ? 1 : 0)
    }
    const manual = setup({ now: FIRST_OFFER_DAY, installed: ['christmas'] })
    await expect(manual.service.offer()).resolves.toBe('christmas')
    expect(manual.market.prefetch).not.toHaveBeenCalled()
    const removed = setup({ now: new Date(2026, 11, 19) })
    await expect(removed.service.offer()).resolves.toBeNull()
    expect(removed.market.prefetch).not.toHaveBeenCalled()
  })

  it('waits for each local midnight after three failures and stops retrying on success', async () => {
    vi.useFakeTimers()
    const { service, market, setDate } = setup()
    market.prefetch.mockRejectedValue(new Error('offline'))
    const halfHour = 30 * 60_000
    try {
      service.start()
      for (let day = 1; day <= 2; day++) {
        for (let attempt = 0; attempt < 3; attempt++) {
          setDate(new Date(2026, 11, day, 0, attempt * 30))
          const elapsed = attempt > 0 ? halfHour : day === 1 ? 0 : 1
          await vi.advanceTimersByTimeAsync(elapsed)
          expect(market.installed).toHaveBeenCalledTimes((day - 1) * 3 + attempt + 1)
          await expect(service.prefetch()).resolves.toBe(false)
        }
        setDate(new Date(2026, 11, day, 23, 59, 59, 999))
        await vi.advanceTimersByTimeAsync(23 * 60 * 60_000 - 1)
        expect(market.installed).toHaveBeenCalledTimes(day * 3)
        expect(market.prefetch).toHaveBeenCalledTimes(day * 3)
      }
      setDate(new Date(2026, 11, 3))
      market.prefetch.mockResolvedValueOnce(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(market.installed).toHaveBeenCalledTimes(7)
      await expect(service.prefetch()).resolves.toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it('cancels a pending retry immediately after a manual download, even if removed before restart', async () => {
    vi.useFakeTimers()
    const { service, market } = setup({ now: FIRST_OFFER_DAY })
    market.prefetch.mockRejectedValueOnce(new Error('offline'))
    try {
      service.start()
      await expect(service.prefetch()).resolves.toBe(false)
      expect(vi.getTimerCount()).toBe(1)
      await service.recordManualChange(CHRISTMAS_THEME_PACKAGE, true)
      expect(vi.getTimerCount()).toBe(0)
      await expect(service.offer()).resolves.toBe('christmas')
      await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
      expect(market.installed).toHaveBeenCalledOnce()
      expect(market.prefetch).toHaveBeenCalledOnce()
      await service.recordManualChange(CHRISTMAS_THEME_PACKAGE, false)
      await expect(service.offer()).resolves.toBeNull()
      const removed = setup({ now: new Date(2026, 11, 19) })
      await expect(removed.service.offer()).resolves.toBeNull()
      expect(removed.market.prefetch).not.toHaveBeenCalled()
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it('keeps the other spring retry when one pack is downloaded manually', async () => {
    vi.useFakeTimers()
    const { service, market } = setup({ now: new Date(2027, 0, 1) })
    market.prefetch.mockRejectedValue(new Error('offline'))
    try {
      service.start()
      await expect(service.prefetch()).resolves.toBe(false)
      await service.recordManualChange('@piharness/theme-spring-of-the-goat', true)
      market.prefetch.mockClear().mockResolvedValue(true)
      await vi.advanceTimersByTimeAsync(30 * 60_000)
      expect(market.installed).toHaveBeenCalledTimes(3)
      await expect(service.prefetch()).resolves.toBe(true)
      expect(market.prefetch).toHaveBeenCalledExactlyOnceWith(
        '@piharness/theme-snowy-spring-festival'
      )
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it('counts spring packs independently and keeps the invitation available when offline', async () => {
    const now = new Date(2027, 1, 1)
    const { service, market, setDate } = setup({ now })
    market.prefetch.mockRejectedValue(new Error('offline'))
    for (let i = 0; i < 4; i++) await service.prefetch()
    expect(market.prefetch.mock.calls.flat()).toEqual(
      Array(3)
        .fill(['@piharness/theme-spring-of-the-goat', '@piharness/theme-snowy-spring-festival'])
        .flat()
    )
    await expect(service.offer()).resolves.toBe('springFestival')
    setDate(new Date(2027, 1, 2))
    market.prefetch.mockResolvedValue(true)
    await expect(service.prefetch()).resolves.toBe(true)
    expect(market.prefetch).toHaveBeenCalledTimes(8)
  })

  it('skips background traffic when the counter is unreadable and preserves the file', async () => {
    const file = path.join(directory, 'prefetch-attempts.json')
    await fs.writeFile(file, '{broken')
    const { service, market, onError } = setup({ now: FIRST_OFFER_DAY })
    await expect(service.offer()).resolves.toBeNull()
    expect(market.prefetch).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledOnce()
    expect(await fs.readFile(file, 'utf8')).toBe('{broken')
  })

  it('retries a failed background download while the app stays open', async () => {
    vi.useFakeTimers()
    const { service, market, onError } = setup()
    market.installed.mockRejectedValueOnce(new Error('offline'))
    try {
      service.start()
      await vi.advanceTimersByTimeAsync(0)
      await expect(service.prefetch()).resolves.toBe(false)
      expect(onError).toHaveBeenCalledOnce()
      expect(market.prefetch).not.toHaveBeenCalled()

      await vi.advanceTimersToNextTimerAsync()
      expect(market.installed).toHaveBeenCalledTimes(2)
      await expect(service.prefetch()).resolves.toBe(true)
      expect(market.prefetch).toHaveBeenCalledOnce()
    } finally {
      service.stop()
      vi.useRealTimers()
    }
  })

  it('does not download when prefetching is disabled', async () => {
    const { service, market } = setup({ prefetchEnabled: false, now: FIRST_OFFER_DAY })
    service.start()
    await expect(service.offer()).resolves.toBeNull()
    expect(market.prefetch).not.toHaveBeenCalled()
  })

  it('prompts every opening through December 31 regardless of old answers or the year', async () => {
    const file = path.join(directory, 'seasonal-themes.json')
    await fs.writeFile(file, JSON.stringify({ christmasOfferYear: 2026, extra: 'keep' }))
    for (const date of [FIRST_OFFER_DAY, new Date(2026, 11, 31, 23, 59), new Date(2029, 11, 18)]) {
      const { service, market } = setup({ installed: ['christmas'], now: date })
      await expect(service.offer()).resolves.toBe('christmas')
      await expect(service.offer()).resolves.toBe('christmas')
      expect(market.prefetch).not.toHaveBeenCalled()
    }
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toMatchObject({
      extra: 'keep',
      christmasPrefetched: true
    })
  })

  it('installs on the first Christmas offer if the user missed the early download', async () => {
    const { service, market } = setup({ now: FIRST_OFFER_DAY })
    await expect(service.offer()).resolves.toBe('christmas')
    expect(market.prefetch).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)
  })

  it.each([new Date(2026, 10, 30, 23, 59), new Date(2027, 2, 1), new Date(2028, 2, 1)])(
    'does no seasonal work on %s',
    async (now) => {
      const { service, market } = setup({ now })
      await expect(service.prefetch()).resolves.toBe(false)
      await expect(service.offer()).resolves.toBeNull()
      expect(market.installed).not.toHaveBeenCalled()
      expect(market.prefetch).not.toHaveBeenCalled()
    }
  )

  it('prepares each campaign across month boundaries without restarting the app', async () => {
    vi.useFakeTimers()
    const { service, market, setDate } = setup({ now: new Date(2026, 10, 30, 23, 59) })
    try {
      service.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(market.prefetch).not.toHaveBeenCalled()
      setDate(new Date(2026, 11, 1))
      await expect(service.offer()).resolves.toBeNull()
      setDate(new Date(2026, 11, 18))
      await expect(service.offer()).resolves.toBe('christmas')
      expect(market.prefetch).toHaveBeenCalledExactlyOnceWith(CHRISTMAS_THEME_PACKAGE)
      setDate(new Date(2027, 0, 1))
      await expect(service.offer()).resolves.toBeNull()
      expect(market.installed).toHaveBeenCalledTimes(2)
      setDate(new Date(2027, 0, 31, 23, 59))
      await expect(service.offer()).resolves.toBeNull()
      setDate(new Date(2027, 1, 1))
      await expect(service.offer()).resolves.toBe('springFestival')
      expect(market.prefetch.mock.calls.flat()).toEqual([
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
      expect(market.prefetch.mock.calls.flat()).toEqual(
        expected.map((id) => '@piharness/theme-' + id)
      )
      await expect(service.offer()).resolves.toBeNull()
      const removed = setup({ now: new Date(2027, 1, 1) })
      await expect(removed.service.offer()).resolves.toBe('springFestival')
      expect(removed.market.prefetch).not.toHaveBeenCalled()
    }
  )

  it('coalesces late installation and simultaneous February invitations', async () => {
    const { service, market } = setup({ now: new Date(2027, 1, 28, 23, 59) })
    await expect(
      Promise.all([service.offer(), service.prefetch(), service.offer()])
    ).resolves.toEqual(['springFestival', true, 'springFestival'])
    expect(market.prefetch).toHaveBeenCalledTimes(2)
  })

  it('still installs the second pack on failure and retries only the missing one', async () => {
    const { service, market, onError } = setup({ now: new Date(2027, 0, 2) })
    market.prefetch.mockRejectedValueOnce(new Error('offline'))
    await expect(service.prefetch()).resolves.toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    expect(market.prefetch).toHaveBeenCalledTimes(2)
    const next = setup({ now: new Date(2027, 1, 1), installed: ['snowy-spring-festival'] })
    await expect(next.service.offer()).resolves.toBe('springFestival')
    expect(next.market.prefetch).toHaveBeenCalledExactlyOnceWith(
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
