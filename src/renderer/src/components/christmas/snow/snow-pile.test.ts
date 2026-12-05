import { describe, expect, it } from 'vitest'
import { COL_W, SnowPile } from './snow-pile'

describe('SnowPile', () => {
  it('spreads new snow over neighbouring columns and never exceeds the caps', () => {
    const pile = new SnowPile(0, 100, 300, 12)
    const c = 50
    pile.add(c, 2)
    expect(pile.h[c]).toBeCloseTo(2)
    expect(pile.h[c - 1]).toBeCloseTo(1.5)
    expect(pile.h[c + 3]).toBeCloseTo(0.4)
    expect(pile.h[c + 4]).toBe(0)
    for (let i = 0; i < 200; i++) pile.add(c, 2)
    pile.h.forEach((value, index) => expect(value).toBeLessThanOrEqual(pile.caps[index] + 1e-9))
    expect(pile.surface(c)).toBeCloseTo(100 - pile.h[c])
  })

  it('tapers the caps at both ends so drifts look rounded', () => {
    const pile = new SnowPile(0, 0, 300, 12)
    expect(pile.caps[0]).toBeLessThan(pile.caps[Math.floor(pile.count / 2)])
    expect(pile.caps[pile.count - 1]).toBeLessThan(pile.caps[Math.floor(pile.count / 2)])
  })

  it('lets steep snow slump sideways until the slope settles', () => {
    const pile = new SnowPile(0, 0, 90, 20)
    pile.h[10] = 10
    let rounds = 0
    while (pile.relax() && rounds < 500) rounds += 1
    expect(rounds).toBeLessThan(500)
    for (let i = 0; i < pile.count - 1; i++) {
      expect(Math.abs(pile.h[i] - pile.h[i + 1])).toBeLessThanOrEqual(1.05)
    }
  })

  it('keeps covered columns empty', () => {
    const pile = new SnowPile(0, 0, 90, 20)
    pile.occ[12] = true
    pile.add(12, 3)
    expect(pile.h[12]).toBe(0)
    expect(pile.h[11]).toBeGreaterThan(0)
  })

  it('reports fullness and copies snow into a resized pile', () => {
    const pile = new SnowPile(0, 0, 120, 10)
    expect(pile.fullness()).toBe(0)
    pile.h = pile.caps.slice()
    expect(pile.fullness()).toBeCloseTo(1)
    const wider = new SnowPile(0, 0, 120 + COL_W * 4, 10)
    wider.copySnow(pile)
    expect(wider.h[5]).toBeCloseTo(Math.min(wider.caps[5], pile.h[5]))
    pile.clear()
    expect(pile.hasSnow()).toBe(false)
  })

  it('maps x positions to columns and back', () => {
    const pile = new SnowPile(30, 0, 60, 10)
    expect(pile.col(29)).toBeNull()
    expect(pile.col(30)).toBe(0)
    expect(pile.col(89.9)).toBe(pile.count - 1)
    expect(pile.col(91)).toBeNull()
    expect(pile.colX(0)).toBeCloseTo(30 + COL_W / 2)
  })
})
