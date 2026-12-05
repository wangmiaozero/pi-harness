import { describe, expect, it } from 'vitest'
import { GARLAND_UNIT_WIDTH, garlandBulbs, snowflakes } from './christmas-scene'

describe('Christmas scene geometry', () => {
  it('draws the same snow on every launch', () => {
    expect(snowflakes(64, 1225)).toEqual(snowflakes(64, 1225))
  })

  it('keeps foreground snow small and sparse so text stays readable', () => {
    const front = snowflakes(22, 4242, true)
    expect(front.some((flake) => flake.crystal)).toBe(false)
    expect(Math.max(...front.map((flake) => flake.size))).toBeLessThanOrEqual(7)
    expect(Math.max(...front.map((flake) => flake.opacity))).toBeLessThanOrEqual(0.65)
  })

  it('hangs garland bulbs on the wire inside each span', () => {
    for (const bulb of garlandBulbs(3)) {
      expect(bulb.x).toBeGreaterThan(0)
      expect(bulb.x).toBeLessThan(GARLAND_UNIT_WIDTH)
      expect(bulb.y).toBeGreaterThanOrEqual(4)
      expect(bulb.y).toBeLessThanOrEqual(12)
    }
  })
})
