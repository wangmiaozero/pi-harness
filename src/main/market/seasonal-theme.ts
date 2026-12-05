import path from 'node:path'
import { JsonStore } from '../services/storage'

export const CHRISTMAS_THEME_PACKAGE = '@piharness/theme-christmas'
export const CHRISTMAS_THEME_PACK_ID = 'christmas'
const PREFETCH_DELAY_MS = 20_000
const PREFETCH_RETRY_DELAY_MS = 30 * 60_000

interface SeasonalThemeState {
  christmasPrefetched: boolean
  christmasOfferYear: number | null
}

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
  const day = date.getDate()
  return date.getMonth() === 11 && day >= 18 && day <= 25
}

/** Parses a local `YYYY-MM-DD` date used to preview seasonal behavior in development. */
export function parseSeasonalDate(value: string | undefined): Date | null {
  const match = value?.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(year, month - 1, day, 12)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null
}

/**
 * Downloads the Christmas theme quietly once and offers it from December 18 through 25.
 * A theme the user removed is not downloaded again.
 */
export class SeasonalThemeService {
  private readonly store: JsonStore<SeasonalThemeState>
  private prefetching: Promise<boolean> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private started = false

  constructor(private readonly options: SeasonalThemeOptions) {
    this.store = new JsonStore(path.join(options.directory, 'seasonal-themes.json'), {
      christmasPrefetched: false,
      christmasOfferYear: null
    })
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

  /** Resolves whether the Christmas theme is installed afterwards. */
  prefetch(): Promise<boolean> {
    this.prefetching ??= this.runPrefetch().finally(() => {
      this.prefetching = null
    })
    return this.prefetching
  }

  async christmasOffer(): Promise<boolean> {
    const today = this.now()
    if (!isChristmasOfferPeriod(today)) return false
    const state = await this.store.read()
    if (state.christmasOfferYear === today.getFullYear()) return false
    return this.prefetch()
  }

  async answerChristmasOffer(): Promise<void> {
    await this.store.update({ christmasOfferYear: this.now().getFullYear() })
  }

  private async runPrefetch(): Promise<boolean> {
    try {
      if (await this.installed()) {
        await this.markPrefetched()
        return true
      }
      if (this.options.prefetchEnabled === false) return false
      if ((await this.store.read()).christmasPrefetched) return false
      await this.options.market.install(CHRISTMAS_THEME_PACKAGE)
      await this.markPrefetched()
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

  private async installed(): Promise<boolean> {
    const { themes } = await this.options.market.installed()
    return themes.some((theme) => theme.packId === CHRISTMAS_THEME_PACK_ID)
  }

  private async markPrefetched(): Promise<void> {
    if ((await this.store.read()).christmasPrefetched) return
    await this.store.update({ christmasPrefetched: true })
  }

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }
}
