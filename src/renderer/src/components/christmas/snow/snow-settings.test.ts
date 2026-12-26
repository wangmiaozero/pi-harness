// @vitest-environment jsdom
import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_CHRISTMAS_EFFECTS,
  LIGHT_PALETTES,
  normalizeChristmasEffects,
  onChristmasAction,
  requestChristmasAction,
  resetChristmasEffects,
  useChristmasEffects
} from './snow-settings'

describe('Christmas effect settings', () => {
  it('falls back to defaults for missing or malformed values', () => {
    expect(normalizeChristmasEffects(null)).toEqual(DEFAULT_CHRISTMAS_EFFECTS)
    expect(normalizeChristmasEffects('nope')).toEqual(DEFAULT_CHRISTMAS_EFFECTS)
    const result = normalizeChristmasEffects({
      snowfall: 'yes',
      intensity: Number.NaN,
      lightPalette: 1.5,
      plowLivery: -1,
      unknown: true
    })
    expect(result).toEqual(DEFAULT_CHRISTMAS_EFFECTS)
  })

  it('clamps numbers into their ranges and keeps valid choices', () => {
    const result = normalizeChristmasEffects({
      snowfall: false,
      intensity: 5000,
      flakeSize: 0,
      wind: -4,
      driftDepth: 99,
      twinkle: 2,
      lightPalette: LIGHT_PALETTES.length - 1,
      plowLivery: 3
    })
    expect(result).toMatchObject({
      snowfall: false,
      intensity: 600,
      flakeSize: 0.55,
      wind: -1,
      driftDepth: 32,
      twinkle: 1,
      lightPalette: LIGHT_PALETTES.length - 1,
      plowLivery: 3
    })
  })

  it('persists changes and resets to defaults', async () => {
    const settings = useChristmasEffects()
    expect(useChristmasEffects()).toBe(settings)
    settings.intensity = 300
    settings.lightPalette = 2
    await nextTick()
    const stored = JSON.parse(localStorage.getItem('pi-harness.christmas-effects.v1') ?? '{}')
    expect(stored).toMatchObject({ intensity: 300, lightPalette: 2 })
    resetChristmasEffects()
    expect({ ...settings }).toEqual(DEFAULT_CHRISTMAS_EFFECTS)
  })

  it('delivers actions to subscribers until they unsubscribe', () => {
    const listener = vi.fn()
    const stop = onChristmasAction(listener)
    requestChristmasAction('santa')
    stop()
    requestChristmasAction('plow')
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('santa')
  })
})
