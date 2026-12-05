import { reactive, watch } from 'vue'

export const LIGHT_PALETTES = [
  ['#ff3d38', '#ffc747', '#3dd666', '#ffe6ad'],
  ['#ffdb8f', '#ffb84d', '#ffedc7'],
  ['#9ee0ff', '#57b3ff', '#f0faff'],
  ['#ff4d85', '#52ebb8', '#ffb3d9', '#faf5ff']
] as const

export const PLOW_LIVERY_COUNT = 4

export interface ChristmasEffectsSettings {
  snowfall: boolean
  intensity: number
  flakeSize: number
  wind: number
  driftDepth: number
  snowOnPanels: boolean
  snowballs: boolean
  lights: boolean
  lightPalette: number
  twinkle: number
  trees: boolean
  santa: boolean
  sleighBells: boolean
  autoPlow: boolean
  plowLivery: number
}

export const DEFAULT_CHRISTMAS_EFFECTS: Readonly<ChristmasEffectsSettings> = Object.freeze({
  snowfall: true,
  intensity: 220,
  flakeSize: 1,
  wind: 0,
  driftDepth: 16,
  snowOnPanels: true,
  snowballs: true,
  lights: true,
  lightPalette: 0,
  twinkle: 0.45,
  trees: true,
  santa: true,
  sleighBells: false,
  autoPlow: true,
  plowLivery: 0
})

export const EFFECT_LIMITS = {
  intensity: [40, 600],
  flakeSize: [0.55, 1.65],
  wind: [-1, 1],
  driftDepth: [8, 32],
  twinkle: [0, 1]
} as const

const STORAGE_KEY = 'pi-harness.christmas-effects.v1'

function clampNumber(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function pickIndex(value: unknown, count: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count ? value : fallback
}

export function normalizeChristmasEffects(raw: unknown): ChristmasEffectsSettings {
  const source = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const flag = (key: keyof ChristmasEffectsSettings): boolean =>
    typeof source[key] === 'boolean' ? (source[key] as boolean) : (DEFAULT_CHRISTMAS_EFFECTS[key] as boolean)
  const d = DEFAULT_CHRISTMAS_EFFECTS
  return {
    snowfall: flag('snowfall'),
    intensity: Math.round(clampNumber(source.intensity, EFFECT_LIMITS.intensity, d.intensity)),
    flakeSize: clampNumber(source.flakeSize, EFFECT_LIMITS.flakeSize, d.flakeSize),
    wind: clampNumber(source.wind, EFFECT_LIMITS.wind, d.wind),
    driftDepth: clampNumber(source.driftDepth, EFFECT_LIMITS.driftDepth, d.driftDepth),
    snowOnPanels: flag('snowOnPanels'),
    snowballs: flag('snowballs'),
    lights: flag('lights'),
    lightPalette: pickIndex(source.lightPalette, LIGHT_PALETTES.length, d.lightPalette),
    twinkle: clampNumber(source.twinkle, EFFECT_LIMITS.twinkle, d.twinkle),
    trees: flag('trees'),
    santa: flag('santa'),
    sleighBells: flag('sleighBells'),
    autoPlow: flag('autoPlow'),
    plowLivery: pickIndex(source.plowLivery, PLOW_LIVERY_COUNT, d.plowLivery)
  }
}

function load(): ChristmasEffectsSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return normalizeChristmasEffects(raw ? JSON.parse(raw) : null)
  } catch {
    return normalizeChristmasEffects(null)
  }
}

export type ChristmasEffectAction = 'santa' | 'plow' | 'snowman' | 'shake' | 'burst' | 'clear'

let shared: ChristmasEffectsSettings | null = null
const listeners = new Set<(action: ChristmasEffectAction) => void>()

export function useChristmasEffects(): ChristmasEffectsSettings {
  if (!shared) {
    const state = reactive(load())
    watch(
      state,
      (value) => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
        } catch {
          // Storage can be full or unavailable; the effects still work for this session.
        }
      },
      { deep: true }
    )
    shared = state
  }
  return shared
}

export function resetChristmasEffects(): void {
  Object.assign(useChristmasEffects(), DEFAULT_CHRISTMAS_EFFECTS)
}

export function requestChristmasAction(action: ChristmasEffectAction): void {
  for (const listener of listeners) listener(action)
}

export function onChristmasAction(listener: (action: ChristmasEffectAction) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
