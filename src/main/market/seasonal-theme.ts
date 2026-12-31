import path from 'node:path'
import { SPRING_THEME_PACKS } from '@shared/market/style-packs'
import type { SeasonalThemeOffer } from '@shared/market/types'
import { nextLocalMidnight, reservePrefetch } from '../services/prefetch-limit'
import { JsonStore } from '../services/storage'

export const CHRISTMAS_THEME_PACK_ID = 'christmas'
export const CHRISTMAS_THEME_PACKAGE = '@piharness/theme-christmas'
const PREFETCH_DELAY_MS = 20_000
const PREFETCH_RETRY_DELAY_MS = 30 * 60_000

const packs = {
  christmasPrefetched: CHRISTMAS_THEME_PACK_ID,
  springOfTheGoatPrefetched: SPRING_THEME_PACKS.springOfTheGoat,
  snowySpringFestivalPrefetched: SPRING_THEME_PACKS.snowySpringFestival
} as const
type PrefetchKey = keyof typeof packs
type SeasonalThemeState = Record<PrefetchKey, boolean>

export interface SeasonalThemeMarket {
  installed(): Promise<{ themes: ReadonlyArray<{ packId: string }> }>
  prefetch(name: string): Promise<boolean>
}

export interface SeasonalThemeOptions {
  directory: string
  market: SeasonalThemeMarket
  now?: () => Date
  prefetchEnabled?: boolean
  prefetchDelayMs?: number
  onError?: (error: unknown) => void
}

export function isChristmasOfferPeriod(date: Date): boolean {
  return date.getMonth() === 11 && date.getDate() >= 18
}

const lunarMonth = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric' })

export function isSpringOfferPeriod(date: Date): boolean {
  // Keep the February window and include Lunar New Year when it falls in January.
  return date.getMonth() === 1 || (date.getMonth() === 0 && lunarMonth.format(date) === '1')
}

function season(date: Date): SeasonalThemeOffer | null {
  if (date.getMonth() === 11) return 'christmas'
  if (date.getMonth() <= 1) return 'springFestival'
  return null
}

/** Only development and isolated startup tests may override the local calendar. */
export function seasonalThemeSchedule(options: {
  packaged: boolean
  isolatedTest: boolean
  date: string | undefined
  localCatalog: boolean
}): Pick<SeasonalThemeOptions, 'now' | 'prefetchEnabled'> {
  if (options.packaged && !options.isolatedTest) return { prefetchEnabled: true }
  const date = parseSeasonalDate(options.date)
  return { now: date ? () => date : undefined, prefetchEnabled: options.localCatalog }
}

/** Parses a local `YYYY-MM-DD` date. */
export function parseSeasonalDate(value: string | undefined): Date | null {
  const match = value?.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(year, month - 1, day, 12)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null
}

export class SeasonalThemeService {
  private readonly store: JsonStore<SeasonalThemeState>
  private pending: { season: SeasonalThemeOffer; task: Promise<boolean> } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private lifecycle: 'idle' | 'started' | 'stopped' = 'idle'
  private readonly retryAt = new Map<PrefetchKey, number>()
  private readonly completed = new Set<PrefetchKey>()
  private lastMonth: number | null = null
  private christmasReady = false

  constructor(private readonly options: SeasonalThemeOptions) {
    this.store = new JsonStore<SeasonalThemeState>(
      path.join(options.directory, 'seasonal-themes.json'),
      {
        christmasPrefetched: false,
        springOfTheGoatPrefetched: false,
        snowySpringFestivalPrefetched: false
      }
    )
  }

  start(): void {
    if (this.options.prefetchEnabled === false || this.lifecycle === 'started') return
    this.lifecycle = 'started'
    this.schedulePrefetch(this.options.prefetchDelayMs ?? PREFETCH_DELAY_MS)
  }

  stop(): void {
    this.lifecycle = 'stopped'
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** A manual install or removal is final, even outside the campaign month. */
  async recordManualChange(name: string, installed: boolean): Promise<void> {
    const key = (Object.keys(packs) as PrefetchKey[]).find(
      (key) => name === `@piharness/theme-${packs[key]}`
    )
    if (!key) return
    if (key === 'christmasPrefetched') this.christmasReady = installed
    await this.markComplete(key)
  }

  private async markComplete(key: PrefetchKey): Promise<void> {
    if (this.completed.has(key)) return
    this.completed.add(key)
    if (this.retryAt.delete(key) && this.timer) {
      clearTimeout(this.timer)
      this.timer = null
      this.scheduleRetry()
    }
    try {
      if (!(await this.store.read())[key]) await this.store.update({ [key]: true })
    } catch (error) {
      // A bookkeeping failure cannot turn a successful install into a failed one.
      this.options.onError?.(error)
    }
  }

  prefetch(): Promise<boolean> {
    if (this.lifecycle === 'stopped') return Promise.resolve(false)
    const today = this.now()
    const current = season(today)
    if (this.pending?.season === current) return this.pending.task
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.retryAt.clear()
    this.lastMonth = monthId(today)
    if (!current) return Promise.resolve(false)
    const task = this.runPrefetch(current).finally(() => {
      if (this.pending?.task !== task) return
      this.pending = null
      this.scheduleRetry()
    })
    this.pending = { season: current, task }
    return task
  }

  /** Called on window open and every minute, including across month boundaries. */
  async offer(): Promise<SeasonalThemeOffer | null> {
    const today = this.now()
    const christmas = isChristmasOfferPeriod(today)
    const spring = isSpringOfferPeriod(today)
    if (!christmas && !spring) {
      // The first background check still waits for the normal startup delay.
      if (
        this.lifecycle === 'started' &&
        this.lastMonth !== null &&
        this.lastMonth !== monthId(today)
      ) {
        void this.prefetch()
      }
      return null
    }
    if (this.lastMonth !== monthId(today)) await this.prefetch()
    else if (this.pending) await this.pending.task
    const now = this.now()
    if (christmas && isChristmasOfferPeriod(now) && this.christmasReady) return 'christmas'
    // A removed pack can still be chosen explicitly without silently reinstalling it.
    return spring && isSpringOfferPeriod(now) ? 'springFestival' : null
  }

  private async runPrefetch(current: SeasonalThemeOffer): Promise<boolean> {
    if (current === 'christmas') {
      if (this.completed.has('christmasPrefetched')) return this.christmasReady
      this.christmasReady = await this.ensureInstalled('christmasPrefetched')
      return this.christmasReady
    }
    // Sequential installs both write to the market index. Failure of one must not block the other.
    const goat = await this.ensureInstalled('springOfTheGoatPrefetched')
    if (this.lifecycle === 'stopped' || season(this.now()) !== current) return false
    const snow = await this.ensureInstalled('snowySpringFestivalPrefetched')
    return goat && snow
  }

  private async ensureInstalled(key: PrefetchKey): Promise<boolean> {
    if (this.completed.has(key)) return true
    const packId = packs[key]
    let retryTomorrow = true
    let now = this.now()
    try {
      const catalog = await this.options.market.installed().catch((error: unknown) => ({ error }))
      const prefetched = (await this.store.read())[key]
      if (this.completed.has(key)) return true
      if ('error' in catalog || !catalog.themes.some((theme) => theme.packId === packId)) {
        // Respect a user's uninstall, including one after a manual installation.
        if (prefetched || this.options.prefetchEnabled === false) return false
        // If the counter cannot be persisted, leave manual installs available.
        now = this.now()
        const attempt = await reservePrefetch(this.options.directory, packId, now)
        if (this.lifecycle === 'stopped') return false
        if (this.completed.has(key)) return true
        if (attempt === 'exhausted') {
          this.retryAt.set(key, nextLocalMidnight(now))
          return false
        }
        retryTomorrow = attempt === 'last'
        if ('error' in catalog) throw catalog.error
        if (!(await this.options.market.prefetch(`@piharness/theme-${packId}`))) return false
      }
      await this.markComplete(key)
      return true
    } catch (error) {
      if (this.completed.has(key)) return true
      this.options.onError?.(error)
      const tomorrow = nextLocalMidnight(now)
      const retry = retryTomorrow ? tomorrow : this.now().getTime() + PREFETCH_RETRY_DELAY_MS
      this.retryAt.set(key, Math.min(retry, tomorrow))
      return false
    }
  }

  private scheduleRetry(): void {
    if (!this.retryAt.size) return
    const next = Math.min(...this.retryAt.values())
    this.schedulePrefetch(Math.max(0, next - this.now().getTime()))
  }

  private schedulePrefetch(delay: number): void {
    if (this.lifecycle !== 'started' || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.prefetch()
    }, delay)
    this.timer.unref?.()
  }

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }
}

function monthId(date: Date): number {
  return date.getFullYear() * 12 + date.getMonth()
}
