import { describe, expect, it, vi } from 'vitest'
import { SnowEngine, type SnowLayout } from './snow-engine'
import { DEFAULT_CHRISTMAS_EFFECTS, LIGHT_PALETTES, type ChristmasEffectsSettings } from './snow-settings'

function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DT = 1 / 60

function layout(top = 400): SnowLayout {
  return {
    width: 800,
    height: 600,
    titlebarBottom: 40,
    surfaces: [{ id: 'composer', left: 100, top, width: 500, height: 120, garland: true }]
  }
}

function makeEngine(overrides: Partial<ChristmasEffectsSettings> = {}): SnowEngine {
  const engine = new SnowEngine(
    { ...DEFAULT_CHRISTMAS_EFFECTS, santa: false, autoPlow: false, ...overrides },
    seeded(7)
  )
  engine.setLayout(layout())
  return engine
}

function run(engine: SnowEngine, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    engine.step(DT)
    each?.()
  }
}

function fill(engine: SnowEngine, depth: number): void {
  const pile = engine.piles.get('composer')
  if (!pile) throw new Error('composer pile missing')
  for (let c = 0; c < pile.count; c++) pile.h[c] = Math.min(pile.caps[c], depth)
}

describe('SnowEngine', () => {
  it('settles falling snow on panel tops and on the window floor', () => {
    const engine = makeEngine()
    expect(engine.flakes.length).toBe(DEFAULT_CHRISTMAS_EFFECTS.intensity)
    run(engine, 30)
    expect(engine.piles.get('composer')?.total).toBeGreaterThan(0)
    expect(engine.ground?.total).toBeGreaterThan(0)
  })

  it('brings a snow burst to the composer and floor below a wide message card', () => {
    const engine = makeEngine({ snowfall: false })
    engine.setLayout({
      width: 1640,
      height: 1080,
      titlebarBottom: 52,
      surfaces: [
        { id: 'message', left: 540, top: 320, width: 730, height: 420 },
        { id: 'composer', left: 240, top: 852, width: 1400, height: 192, garland: true }
      ]
    })
    engine.snowBurst()
    run(engine, 2.5)

    for (const pile of [engine.piles.get('composer')!, engine.ground!]) {
      const middle = pile.h.filter((_, column) => pile.colX(column) >= 680 && pile.colX(column) <= 1120)
      const covered = middle.filter((height) => height > 0.25)
      expect(covered.length / middle.length).toBeGreaterThan(0.25)
      expect(middle.reduce((total, height) => total + height, 0) / middle.length).toBeGreaterThan(0.5)
    }
  })

  it('ignores surfaces that are too narrow or tucked under the title bar', () => {
    const engine = new SnowEngine(DEFAULT_CHRISTMAS_EFFECTS, seeded(1))
    engine.setLayout({
      width: 800,
      height: 600,
      titlebarBottom: 40,
      surfaces: [
        { id: 'top', left: 0, top: 44, width: 400, height: 80 },
        { id: 'narrow', left: 0, top: 300, width: 40, height: 80 }
      ]
    })
    expect(engine.piles.size).toBe(0)
  })

  it('throws settled snow off a panel when it moves', () => {
    const engine = makeEngine()
    fill(engine, 6)
    engine.setLayout(layout(380), DT)
    expect(engine.piles.get('composer')?.total).toBe(0)
    expect(engine.flakes.some((flake) => flake.isClump)).toBe(true)
  })

  it('drops panel snow when panel snow is switched off', () => {
    const engine = makeEngine()
    fill(engine, 6)
    engine.setConfig({ ...engine.settings, snowOnPanels: false })
    engine.setLayout(layout())
    expect(engine.piles.size).toBe(0)
    expect(engine.flakes.some((flake) => flake.isClump)).toBe(true)
  })

  it('rolls a growing snowball while the pointer sweeps across settled snow', () => {
    const engine = makeEngine({ trees: false })
    fill(engine, 8)
    const pile = engine.piles.get('composer')
    if (!pile) throw new Error('composer pile missing')
    const before = pile.total
    for (let x = 200; x <= 320; x += 4) engine.pointerMove(x, pile.topY - 4)
    expect(engine.balls).toHaveLength(1)
    expect(engine.balls[0].r).toBeGreaterThan(3)
    expect(engine.balls[0].x).toBeCloseTo(320)
    expect(pile.total).toBeLessThan(before)
  })

  it('does not roll snowballs when they are switched off', () => {
    const engine = makeEngine({ trees: false, snowballs: false })
    fill(engine, 8)
    const pile = engine.piles.get('composer')
    if (!pile) throw new Error('composer pile missing')
    for (let x = 200; x <= 320; x += 4) engine.pointerMove(x, pile.topY - 4)
    expect(engine.balls).toHaveLength(0)
  })

  it('builds a three-ball snowman and rebuilds it after the head is dragged back on', () => {
    const engine = makeEngine({ trees: false })
    engine.buildSnowman()
    expect(engine.balls).toHaveLength(3)
    const [base, body, head] = engine.balls
    expect(body.below).toBe(base)
    expect(head.below).toBe(body)
    expect([base.decor, body.decor, head.decor]).toEqual(['none', 'body', 'head'])

    expect(engine.hitTest(head.x, head.y)).toBe(true)
    expect(engine.pointerDown(head.x, head.y)).toBe(true)
    expect(engine.isDragging).toBe(true)
    expect(engine.balls.map((ball) => ball.decor)).toEqual(['none', 'none', 'none'])

    const targetY = body.y - body.r - head.r
    engine.pointerMove(body.x, targetY)
    engine.step(DT)
    engine.pointerUp(body.x, targetY)
    expect(engine.isDragging).toBe(false)
    expect(head.below).toBe(body)
    expect(head.decor).toBe('head')
    expect(body.decor).toBe('body')
  })

  it('shakes all settled snow off', () => {
    const engine = makeEngine()
    fill(engine, 6)
    engine.ground?.h.fill(4)
    engine.shakeItOff()
    expect(engine.piles.get('composer')?.total).toBe(0)
    expect(engine.ground?.total).toBe(0)
    expect(engine.flakes.filter((flake) => flake.isClump).length).toBeGreaterThan(50)
  })

  it('lets Santa drop gifts that grow the nearest tree when clicked', () => {
    const engine = makeEngine()
    const arrive = vi.fn()
    const claim = vi.fn<(x: number, y: number) => void>()
    engine.onSleighArrive = arrive
    engine.onGiftClaimed = claim
    engine.startSleigh(true)
    expect(arrive).toHaveBeenCalledTimes(1)
    run(engine, 12)
    expect(engine.sleigh).toBeNull()
    const gift = engine.gifts.find((item) => item.resting && !item.hidden)
    expect(gift).toBeDefined()
    if (!gift) return
    expect(engine.hitTest(gift.x, gift.y)).toBe(true)
    expect(claim).not.toHaveBeenCalled()
    const claimedGift = engine.gifts[engine.giftAt(gift.x, gift.y)!]
    const count = engine.gifts.length
    expect(engine.pointerDown(gift.x, gift.y)).toBe(true)
    expect(claim).toHaveBeenCalledExactlyOnceWith(claimedGift.x, claimedGift.y)
    expect(engine.gifts).toHaveLength(count - 1)
    expect(engine.prizes).toHaveLength(1)
    const decorated = engine.trees.find((tree) => tree.gifts.length === 1)
    expect(decorated).toBeDefined()
    expect(decorated?.targetScale).toBeGreaterThan(decorated?.baseScale ?? Infinity)
  })

  it('sends Santa on his own once the first delay passes', () => {
    const engine = makeEngine({ santa: true })
    run(engine, 27)
    expect(engine.sleighCount).toBe(1)
  })

  it('sheds a fully decorated tree', () => {
    const engine = makeEngine()
    const tree = engine.trees[0]
    for (let i = 0; i < 9; i++) engine.hangGift(tree, i % 4)
    expect(tree.shedAt).toBeGreaterThan(0)
    run(engine, 1)
    expect(tree.gifts).toHaveLength(0)
    expect(engine.gifts.length).toBeGreaterThanOrEqual(9)
  })

  it('plows the floor clear and then lets snow settle again', () => {
    const engine = makeEngine({ snowfall: false })
    engine.ground?.h.fill(10)
    engine.startCleanup(true)
    expect(engine.cleanupActive).toBe(true)
    expect(engine.sweepers.length).toBeGreaterThan(0)
    let elapsed = 0
    while (engine.cleanupActive && elapsed < 15) {
      engine.step(DT)
      elapsed += DT
    }
    expect(engine.cleanupActive).toBe(false)
    expect(engine.ground?.total).toBe(0)
  })

  it('starts the plow by itself when the floor fills up', () => {
    const engine = makeEngine({ snowfall: false, autoPlow: true })
    const ground = engine.ground
    if (!ground) throw new Error('ground missing')
    for (let c = 0; c < ground.count; c++) ground.h[c] = ground.caps[c]
    run(engine, 1.1)
    expect(engine.cleanupActive).toBe(true)
  })

  it('hangs light strands at the title bar and composer while snow settles on other panels', () => {
    const engine = makeEngine()
    const scene = layout()
    scene.surfaces.unshift(
      { id: 'tabs', left: 52, top: 130, width: 220, height: 40 },
      { id: 'message', left: 410, top: 220, width: 310, height: 40 }
    )
    engine.setLayout(scene)
    expect(engine.piles.size).toBe(3)
    expect(engine.strands.map(({ y }) => y)).toEqual([40, 400])
    engine.setConfig({ ...engine.settings, lightPalette: 2 })
    engine.setLayout(scene)
    const palette: readonly string[] = LIGHT_PALETTES[2]
    expect(engine.strands[0].bulbs.every((bulb) => palette.includes(bulb.color))).toBe(true)
    engine.setConfig({ ...engine.settings, lights: false })
    engine.setLayout(scene)
    expect(engine.strands).toHaveLength(0)
  })

  it('clears everything on request', () => {
    const engine = makeEngine()
    run(engine, 5)
    engine.buildSnowman()
    engine.clearAll()
    expect(engine.flakes).toHaveLength(0)
    expect(engine.balls).toHaveLength(0)
    expect(engine.ground?.total).toBe(0)
  })
})
