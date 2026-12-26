import path from 'node:path'
import { SPRING_THEME_PACKS } from '@shared/market/style-packs'
import type { SeasonalThemeOffer } from '@shared/market/types'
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
  install(name: string): Promise<unknown>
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
  private started = false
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
    if (this.options.prefetchEnabled === false || this.started) return
    this.started = true
    this.schedulePrefetch(this.options.prefetchDelayMs ?? PREFETCH_DELAY_MS)
  }

  stop(): void {
    this.started = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  prefetch(): Promise<boolean> {
    const today = this.now()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.lastMonth = monthId(today)
    const current = season(today)
    if (!current) return Promise.resolve(false)
    if (this.pending?.season === current) return this.pending.task
    const task = this.runPrefetch(current).finally(() => {
      if (this.pending?.task === task) this.pending = null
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
      if (this.started && this.lastMonth !== null && this.lastMonth !== monthId(today)) {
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
      this.christmasReady = await this.ensureInstalled('christmasPrefetched')
      return this.christmasReady
    }
    // Sequential installs both write to the market index. Failure of one must not block the other.
    const goat = await this.ensureInstalled('springOfTheGoatPrefetched')
    if (season(this.now()) !== current) return false
    const snow = await this.ensureInstalled('snowySpringFestivalPrefetched')
    return goat && snow
  }

  private async ensureInstalled(key: PrefetchKey): Promise<boolean> {
    try {
      const packId = packs[key]
      const { themes } = await this.options.market.installed()
      const prefetched = (await this.store.read())[key]
      if (!themes.some((theme) => theme.packId === packId)) {
        // Respect a user's uninstall, including one after a manual installation.
        if (prefetched || this.options.prefetchEnabled === false) return false
        await this.options.market.install(`@piharness/theme-${packId}`)
      }
      if (!prefetched) await this.store.update({ [key]: true })
      return true
    } catch (error) {
      this.options.onError?.(error)
      this.schedulePrefetch(PREFETCH_RETRY_DELAY_MS)
      return false
    }
  }

  private schedulePrefetch(delay: number): void {
    if (!this.started || this.timer) return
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
