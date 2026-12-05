import { COL_W, SnowPile } from './snow-pile'
import { LIGHT_PALETTES, type ChristmasEffectsSettings } from './snow-settings'

export interface SnowSurfaceRect {
  id: string
  left: number
  top: number
  width: number
  height: number
  garland?: boolean
}

export interface SnowLayout {
  width: number
  height: number
  titlebarBottom: number
  surfaces: SnowSurfaceRect[]
}

export const GROUND_ID = 'ground'
const GRAVITY = 900
const MAX_CLUMPS = 900
const BALL_START_R = 3
const BALL_MAX_R = 28
const MAX_BALLS = 20
const MAX_GIFTS = 40
const SWEEP_DURATION = 7
const SWEEP_INTERVAL = 180
const FIRST_SLEIGH_DELAY = 25
const SLEIGH_INTERVAL = 240
const SLEIGH_DURATION = 9
const SURFACE_INSET = 6
const GIFT_REST_SECONDS = 36

const LAYERS = [
  { size: [2.0, 3.3], speed: [24, 40], alpha: [0.36, 0.56], sway: [5, 10], wind: 0.5 },
  { size: [3.4, 5.2], speed: [44, 70], alpha: [0.65, 0.85], sway: [9, 16], wind: 0.85 },
  { size: [5.2, 8.2], speed: [75, 115], alpha: [0.88, 1.0], sway: [14, 24], wind: 1.15 }
] as const

export const GIFT_HALF_HEIGHTS = [8, 7.5, 9.5, 9] as const

/** Hang points (scene units, y up) for gifts on a tree. */
export const TREE_GIFT_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [-14, 20],
  [13, 23],
  [0, 28],
  [-11, 36],
  [11, 40],
  [-6, 48],
  [7, 52],
  [-3, 58],
  [4, 63]
]

export interface Flake {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  visual: number
  baseAlpha: number
  swayAmp: number
  swayFreq: number
  phase: number
  windFactor: number
  layer: number
  landing: 'panels' | 'composer' | 'ground'
  isClump: boolean
  sparkle: boolean
  ignoreId: string | null
  ignoreUntil: number
  canSettle: boolean
  settleBelowY: number
  discard: boolean
  rot: number
  drawSize: number
  alpha: number
}

export type BallDecor = 'none' | 'head' | 'body'

export interface Snowball {
  x: number
  y: number
  r: number
  pile: SnowPile | null
  below: Snowball | null
  falling: boolean
  dragging: boolean
  vx: number
  vy: number
  slideVx: number
  burstOnLand: boolean
  dropStartY: number
  rot: number
  decor: BallDecor
  removed: boolean
  hidden: boolean
  popIn: number
}

export interface Gift {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  rotVel: number
  style: number
  halfH: number
  scale: number
  resting: boolean
  restAge: number
  bounced: boolean
  pile: SnowPile | null
  hidden: boolean
  fade: number
}

export interface Tree {
  x: number
  y: number
  host: SnowPile | null
  frac: number
  baseScale: number
  targetScale: number
  scale: number
  gifts: number[]
  phase: number
  tapCombo: number
  lastTap: number
  wobbleStart: number
  falling: boolean
  vx: number
  vy: number
  rot: number
  rotVel: number
  shedAt: number
  hidden: boolean
}

export interface Sweeper {
  pile: SnowPile
  ground: boolean
  x: number
  y: number
  speed: number
  endX: number
  frontOffset: number
  prevFront: number
  waveMass: number
  waveW: number
  waveH: number
  scale: number
  livery: number
  finished: boolean
  outro: number
  outroFrom: { x: number; y: number }
  rot: number
  alpha: number
  shrink: number
}

export type ParticleKind = 'dot' | 'heart' | 'star' | 'spark' | 'ring'

export interface Particle {
  kind: ParticleKind
  x0: number
  y0: number
  dx: number
  dy: number
  age: number
  life: number
  size: number
  color: string
}

export interface Glint {
  x: number
  y: number
  age: number
}

export interface Prize {
  x: number
  y: number
  kind: number
  age: number
}

export interface Bulb {
  x: number
  y: number
  color: string
  phase: number
  boost: number
  angle: number
  angVel: number
  lastTouch: number
}

export interface Strand {
  x: number
  y: number
  inset: number
  stepW: number
  swags: number
  sag: number
  bulbs: Bulb[]
}

export interface Sleigh {
  x: number
  y: number
  baseY: number
  dir: number
  age: number
  startX: number
  endX: number
  scale: number
  drop: boolean
  dropAcc: number
  sparkAcc: number
}

export const SLEIGH_DURATION_SECONDS = SLEIGH_DURATION
export const GIFT_LIFETIME_SECONDS = GIFT_REST_SECONDS
export const PRIZE_LIFE = 1.8
export const GLINT_LIFE = 0.68
const TREE_SHED_COUNT = 9

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export class SnowEngine {
  width = 0
  height = 0
  titlebarBottom = 0
  t = 0
  flakes: Flake[] = []
  piles = new Map<string, SnowPile>()
  rects = new Map<string, SnowSurfaceRect>()
  ground: SnowPile | null = null
  balls: Snowball[] = []
  gifts: Gift[] = []
  trees: Tree[] = []
  sweepers: Sweeper[] = []
  particles: Particle[] = []
  glints: Glint[] = []
  prizes: Prize[] = []
  strands: Strand[] = []
  sleigh: Sleigh | null = null
  cleanupActive = false
  cleanupGraceUntil = 0
  lastSweepT = 0
  nextSleighT = FIRST_SLEIGH_DELAY
  sleighCount = 0
  onSleighArrive: (() => void) | null = null
  onGiftClaimed: ((x: number, y: number) => void) | null = null
  canClaimGift: ((gift: Gift) => boolean) | null = null
  onTreeCombo: (() => void) | null = null

  private config: ChristmasEffectsSettings
  private readonly random: () => number
  private pool: Flake[] = []
  private activeBall: Snowball | null = null
  private dragBall: Snowball | null = null
  private dragTarget = { x: 0, y: 0 }
  private dragOffset = { x: 0, y: 0 }
  private dragVel = { x: 0, y: 0 }
  private draggedTree: Tree | null = null
  private treeDown = { x: 0, y: 0 }
  private treeOffset = { x: 0, y: 0 }
  private pointer = { x: -1000, y: -1000 }
  private pointerMoved = false
  private pointerDx = 0
  private lastShakeT = -10
  private checkAcc = 0
  private strandKey = ''
  private seeded = false

  constructor(config: ChristmasEffectsSettings, random: () => number = Math.random) {
    this.config = { ...config }
    this.random = random
  }

  private rr(min: number, max: number): number {
    return min + (max - min) * this.random()
  }

  get settings(): Readonly<ChristmasEffectsSettings> {
    return this.config
  }

  get isDragging(): boolean {
    return this.dragBall !== null || this.draggedTree !== null
  }

  private get intensityFraction(): number {
    return clamp((this.config.intensity - 40) / 910, 0, 1)
  }

  private get fallSpeed(): number {
    return 1.15 + this.intensityFraction * 1.95
  }

  private get gustScale(): number {
    return 0.75 + this.intensityFraction * 1.1
  }

  private get targetFlakes(): number {
    return this.config.snowfall ? this.config.intensity : 0
  }

  private get surfaceMaxH(): number {
    return Math.max(6, this.config.driftDepth * 0.68)
  }

  // MARK: Configuration & layout

  setConfig(next: ChristmasEffectsSettings): void {
    const previous = this.config
    this.config = { ...next }
    if (previous.intensity !== next.intensity) {
      const oldSpeed = 1.15 + clamp((previous.intensity - 40) / 910, 0, 1) * 1.95
      const ratio = this.fallSpeed / oldSpeed
      for (const flake of this.flakes) if (!flake.isClump) flake.vy *= ratio
    }
    if (previous.driftDepth !== next.driftDepth) {
      for (const pile of this.piles.values()) pile.updateMaxH(this.surfaceMaxH)
      this.ground?.updateMaxH(next.driftDepth)
    }
    if (previous.snowOnPanels && !next.snowOnPanels) {
      for (const [id, pile] of this.piles) this.release(pile, 0, 0, id)
      this.piles.clear()
      this.rects.clear()
      this.strandKey = ''
    }
    if (previous.lights !== next.lights || previous.lightPalette !== next.lightPalette) this.strandKey = ''
    if (previous.trees !== next.trees) this.rebuildTrees()
    if (!next.snowballs) {
      this.activeBall = null
      this.dragBall = null
    }
    if (!previous.santa && next.santa) this.nextSleighT = Math.max(this.nextSleighT, this.t + 8)
  }

  setLayout(layout: SnowLayout, dt = 1 / 60): void {
    this.width = layout.width
    this.height = layout.height
    this.titlebarBottom = layout.titlebarBottom
    if (!this.ground || this.ground.width !== layout.width || this.ground.topY !== layout.height) {
      const old = this.ground
      const ground = new SnowPile(0, layout.height, layout.width, this.config.driftDepth)
      ground.allowMoundGrowth = true
      if (old) {
        ground.copySnow(old)
        for (const ball of this.balls) if (ball.pile === old) ball.pile = ground
        for (const gift of this.gifts) if (gift.pile === old) gift.pile = ground
        for (const tree of this.trees) if (tree.host === old) tree.host = ground
        for (const sweeper of this.sweepers) if (sweeper.pile === old) sweeper.pile = ground
      }
      this.ground = ground
    }

    const surfaces = this.config.snowOnPanels
      ? layout.surfaces.filter(
          (s) => s.width >= 60 && s.top > layout.titlebarBottom + 20 && s.top < layout.height - 10
        )
      : []
    const alive = new Set(surfaces.map((s) => s.id))
    for (const [id, pile] of this.piles) {
      if (alive.has(id)) continue
      this.release(pile, 0, 0, id)
      this.piles.delete(id)
      this.rects.delete(id)
    }
    for (const surface of surfaces) {
      const minX = surface.left + SURFACE_INSET
      const width = Math.max(24, surface.width - SURFACE_INSET * 2)
      const pile = this.piles.get(surface.id)
      const old = this.rects.get(surface.id)
      if (pile && old) {
        if (Math.abs(old.width - surface.width) > 0.5) {
          this.release(pile, 0, 0, surface.id)
          const next = new SnowPile(minX, surface.top, width, this.surfaceMaxH)
          for (const tree of this.trees) if (tree.host === pile) tree.host = next
          this.piles.set(surface.id, next)
        } else if (Math.abs(old.left - surface.left) > 0.3 || Math.abs(old.top - surface.top) > 0.3) {
          const vx = (surface.left - old.left) / Math.max(dt, 1 / 240)
          const vy = (surface.top - old.top) / Math.max(dt, 1 / 240)
          pile.minX = minX
          pile.topY = surface.top
          this.release(pile, vx, vy, surface.id)
        }
      } else {
        this.piles.set(surface.id, new SnowPile(minX, surface.top, width, this.surfaceMaxH))
      }
      this.rects.set(surface.id, surface)
    }

    const ground = this.ground
    for (let c = 0; c < ground.count; c++) {
      const x = ground.colX(c)
      let occluded = false
      for (const rect of this.rects.values()) {
        if (x >= rect.left && x <= rect.left + rect.width && rect.top <= layout.height - 1 && rect.top + rect.height >= layout.height - 1) {
          occluded = true
          break
        }
      }
      if (occluded !== ground.occ[c]) {
        ground.occ[c] = occluded
        if (occluded) ground.h[c] = 0
        ground.dirty = true
      }
    }

    this.syncStrands()
    if (this.config.trees && this.trees.length === 0) this.rebuildTrees()
    if (!this.seeded && layout.width > 0 && layout.height > 0) {
      this.seeded = true
      for (let i = 0; i < this.targetFlakes; i++) this.spawnFlake(this.rr(0, layout.height))
    }
  }

  private surfacePiles(): Array<[string, SnowPile]> {
    return [...this.piles.entries()]
  }

  private isLivePile(pile: SnowPile | null): pile is SnowPile {
    if (!pile) return false
    if (pile === this.ground) return true
    for (const value of this.piles.values()) if (value === pile) return true
    return false
  }

  // MARK: Lights

  private syncStrands(): void {
    if (!this.config.lights || this.width < 120) {
      this.strands = []
      this.strandKey = 'off'
      return
    }
    const panel = [...this.rects.values()].find((rect) => rect.garland && rect.width >= 140)
    const key = [
      this.width,
      Math.round(this.titlebarBottom),
      this.config.lightPalette,
      panel && `${Math.round(panel.left)}:${Math.round(panel.top)}:${Math.round(panel.width)}`
    ].join('|')
    if (key === this.strandKey) return
    this.strandKey = key
    this.strands = [this.makeStrand(-10, this.titlebarBottom, this.width + 20, 10, 148)]
    if (panel) this.strands.push(this.makeStrand(panel.left, panel.top, panel.width, 7, 112))
  }

  private makeStrand(x: number, y: number, width: number, sag: number, swagTarget: number): Strand {
    const inset = 14
    const span = Math.max(40, width - inset * 2)
    const swags = Math.max(2, Math.round(span / swagTarget))
    const stepW = span / swags
    const palette = LIGHT_PALETTES[this.config.lightPalette] ?? LIGHT_PALETTES[0]
    const bulbs: Bulb[] = []
    let index = 0
    for (let swag = 0; swag < swags; swag++) {
      for (let k = 0; k < 4; k++) {
        const u = (k + 0.5) / 4
        bulbs.push({
          x: x + inset + (swag + u) * stepW,
          y: y + 1 + 4 * u * (1 - u) * sag,
          color: palette[index % palette.length],
          phase: index * 0.85,
          boost: 0,
          angle: 0,
          angVel: 0,
          lastTouch: -10
        })
        index += 1
      }
    }
    return { x, y, inset, stepW, swags, sag, bulbs }
  }

  private stepStrands(dt: number): void {
    const moved = this.pointerMoved
    this.pointerMoved = false
    for (const strand of this.strands) {
      for (const bulb of strand.bulbs) {
        if (bulb.boost > 0) bulb.boost = Math.max(0, bulb.boost - dt * 1.65)
        if (
          moved &&
          this.t - bulb.lastTouch > 0.35 &&
          Math.hypot(this.pointer.x - bulb.x, this.pointer.y - (bulb.y + 5)) < 20
        ) {
          bulb.lastTouch = this.t
          bulb.boost = 1
          bulb.angVel += (this.pointerDx >= 0 ? 1 : -1) * 9
          for (let i = 0; i < 2; i++) {
            this.particles.push({
              kind: 'spark',
              x0: bulb.x,
              y0: bulb.y + 5,
              dx: this.rr(-18, 18),
              dy: this.rr(6, 22),
              age: 0,
              life: 0.55,
              size: this.rr(1.3, 2.2),
              color: bulb.color
            })
          }
        }
        const acc = -120 * bulb.angle - 7 * bulb.angVel
        bulb.angVel += acc * dt
        bulb.angle = clamp(bulb.angle + bulb.angVel * dt, -0.6, 0.6)
      }
    }
  }

  // MARK: Flakes

  private obtain(): Flake {
    const flake = this.pool.pop() ?? ({} as Flake)
    this.flakes.push(flake)
    return flake
  }

  spawnFlake(y?: number, burst = false): Flake {
    const roll = this.random()
    const layer = roll < 0.28 ? 0 : roll < 0.62 ? 1 : 2
    const spec = LAYERS[layer]
    const flake = this.obtain()
    flake.layer = layer
    // Some flakes drift in front of the message cards so the lower ledges still get snow.
    const landingRoll = this.random()
    flake.landing = landingRoll < 0.24 ? 'ground' : landingRoll < 0.44 ? 'composer' : 'panels'
    flake.isClump = false
    flake.ignoreId = null
    flake.ignoreUntil = 0
    flake.canSettle = false
    flake.settleBelowY = Number.POSITIVE_INFINITY
    flake.discard = false
    flake.size = this.rr(spec.size[0], spec.size[1]) * this.config.flakeSize
    flake.vx = burst ? this.rr(-35, 35) : 0
    flake.vy = this.rr(spec.speed[0], spec.speed[1]) * this.fallSpeed * (burst ? this.rr(1.15, 1.55) : 1)
    flake.swayAmp = this.rr(spec.sway[0], spec.sway[1])
    flake.swayFreq = this.rr(0.6, 1.6)
    flake.phase = this.rr(0, Math.PI * 2)
    flake.windFactor = spec.wind
    flake.sparkle = (layer === 2 && this.random() < 0.75) || (layer === 1 && this.random() < 0.35)
    flake.rot = flake.sparkle ? this.rr(0, 1.05) : 0
    flake.baseAlpha = this.rr(spec.alpha[0], spec.alpha[1])
    flake.visual = flake.size * 2.2 * (flake.sparkle ? 1.95 : 1.25)
    flake.x = this.rr(-40, this.width + 40)
    flake.y = y ?? -this.rr(2, 30)
    this.applyFade(flake)
    return flake
  }

  spawnClump(
    x: number,
    y: number,
    vx: number,
    vy: number,
    sourceId: string | null,
    options: { canSettle?: boolean; settleBelowY?: number; discard?: boolean } = {}
  ): void {
    const flake = this.obtain()
    flake.layer = 2
    flake.isClump = true
    flake.sparkle = false
    flake.landing = 'panels'
    flake.rot = 0
    flake.size = this.rr(2.5, 5)
    flake.vx = vx
    flake.vy = vy
    flake.swayAmp = 0
    flake.swayFreq = 0
    flake.phase = 0
    flake.windFactor = 0
    flake.ignoreId = sourceId
    flake.ignoreUntil = this.t + 0.35
    flake.canSettle = options.canSettle ?? false
    flake.settleBelowY = options.settleBelowY ?? Number.POSITIVE_INFINITY
    flake.discard = options.discard ?? false
    flake.baseAlpha = 0.95
    flake.alpha = 0.95
    flake.visual = flake.size * 2.2
    flake.drawSize = flake.visual
    flake.x = x
    flake.y = y
  }

  private applyFade(flake: Flake): void {
    const hNorm = clamp(1 - flake.y / Math.max(1, this.height), 0, 1)
    const factor = 0.45 + 0.55 * Math.min(1, hNorm / 0.75)
    flake.drawSize = flake.visual * factor
    const twinkle = flake.sparkle ? 0.62 + 0.38 * Math.sin(this.t * 4.2 + flake.phase * 3) : 1
    flake.alpha = flake.baseAlpha * factor * twinkle
  }

  private stepFlakes(dt: number): void {
    const t = this.t
    const gust = (14 * Math.sin(t * 0.11) + 9 * Math.sin(t * 0.37 + 1.3) + 6 * Math.sin(t * 0.9 + 0.4)) * this.gustScale
    const wind = this.config.wind * 150 + gust
    const surfaces = this.surfacePiles()
    const composer = surfaces.find(([id]) => this.rects.get(id)?.garland)?.[1]
    const ground = this.ground
    const baseDeposit = !this.cleanupActive && t >= this.cleanupGraceUntil
    let normal = 0
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i]
      const prevY = f.y
      if (f.isClump) {
        f.vy += GRAVITY * dt
        f.vx *= Math.max(0, 1 - 1.2 * dt)
        f.x += (f.vx + this.config.wind * 55) * dt
        f.y += f.vy * dt
      } else {
        const sway = Math.sin(t * f.swayFreq + f.phase) * f.swayAmp
        f.x += (wind * f.windFactor + sway + f.vx) * dt
        f.y += f.vy * dt
        if (f.x < -40) f.x += this.width + 80
        else if (f.x > this.width + 40) f.x -= this.width + 80
      }

      let gone = false
      const deposit = !f.discard && (f.canSettle || baseDeposit)
      const snowDepth = f.size * (f.landing === 'panels' ? 1 : 2.5)
      const ignores = (id: string): boolean =>
        f.isClump && f.ignoreId === id && (f.canSettle || t < f.ignoreUntil)
      const canLand = (pile: SnowPile): boolean => !f.canSettle || pile.topY > f.settleBelowY + 0.5
      if (f.y > prevY) {
        if (f.landing !== 'ground') {
          for (const [id, pile] of surfaces) {
            if (f.landing === 'composer' && pile !== composer) continue
            if (!canLand(pile) || ignores(id)) continue
            const c = pile.col(f.x)
            if (c === null || pile.occ[c]) continue
            const s = pile.surface(c)
            if (prevY <= s && f.y > s) {
              if (deposit) pile.add(c, f.isClump ? 1.6 : snowDepth * 0.16)
              gone = true
              break
            }
          }
        }
        if (!gone && ground && canLand(ground) && !ignores(GROUND_ID)) {
          const c = ground.col(f.x)
          if (c !== null && f.y > ground.surface(c)) {
            if (deposit && !ground.occ[c]) ground.add(c, f.isClump ? 1.6 : snowDepth * 0.12)
            gone = true
          }
        }
      }
      const landed = gone
      if (!gone) {
        if (f.landing === 'panels' && !f.canSettle) {
          for (const rect of this.rects.values()) {
            if (f.x >= rect.left && f.x <= rect.left + rect.width && f.y > rect.top + 2 && f.y < rect.top + rect.height) {
              gone = true
              break
            }
          }
        }
        if (f.y > this.height + 20) gone = true
        if (f.isClump && (f.x < -80 || f.x > this.width + 80)) gone = true
      }
      if (gone) {
        if (landed && f.sparkle && !f.isClump) this.spawnGlint(f.x, f.y - 1)
        const last = this.flakes.length - 1
        this.flakes[i] = this.flakes[last]
        this.flakes.length = last
        this.pool.push(f)
      } else if (!f.isClump) {
        if (f.sparkle) f.rot += dt * 0.5
        this.applyFade(f)
        normal += 1
      }
    }
    const deficit = Math.min(14, this.targetFlakes - normal)
    for (let i = 0; i < deficit; i++) this.spawnFlake()
  }

  private spawnGlint(x: number, y: number): void {
    if (this.glints.length >= 24) return
    this.glints.push({ x, y, age: 0 })
  }

  /** Turns a pile into falling clumps; faster moves fling the snow further. */
  release(pile: SnowPile, vx: number, vy: number, id: string): void {
    const flingX = clamp(vx * 0.5, -900, 900)
    const flingY = clamp(vy * 0.4, -500, 300)
    for (const ball of this.balls) {
      if (ball.pile !== pile) continue
      this.dropBall(ball, flingX * 0.35 + this.rr(-20, 20), clamp(flingY * 0.25, -140, 60) - this.rr(10, 45), true)
    }
    for (const gift of this.gifts) {
      if (gift.pile !== pile || !gift.resting) continue
      gift.resting = false
      gift.bounced = false
      gift.pile = null
      gift.hidden = false
      gift.vx = clamp(flingX * 0.2, -180, 180)
      gift.vy = -20
    }
    const total = pile.total
    if (total > 0.5) {
      const budget = Math.max(0, MAX_CLUMPS - this.flakes.length + this.targetFlakes)
      const k = Math.min(1, budget / Math.max(1, total / 3.5))
      for (let c = 0; c < pile.count; c++) {
        if (pile.h[c] <= 0.6) continue
        let amount = (pile.h[c] / 3.5) * k
        while (amount > 0) {
          if (amount < 1 && this.random() > amount) break
          this.spawnClump(
            pile.colX(c) + this.rr(-1.5, 1.5),
            pile.topY - this.rr(0, pile.h[c]),
            flingX + this.rr(-40, 40),
            flingY - this.rr(10, 80),
            id,
            { canSettle: true, settleBelowY: pile.topY }
          )
          amount -= 1
        }
      }
    }
    pile.clear()
  }

  /** The app window was moved sharply: the snow on it is thrown off. */
  shake(windowVx: number, windowVy: number): void {
    if (this.t - this.lastShakeT < 0.25) return
    this.lastShakeT = this.t
    for (const [id, pile] of this.piles) this.release(pile, -windowVx, -windowVy - 500, id)
    if (this.ground) this.release(this.ground, -windowVx, -windowVy - 600, GROUND_ID)
    for (const tree of this.trees) tree.wobbleStart = this.t
  }

  shakeItOff(): void {
    for (const [id, pile] of this.piles) this.release(pile, this.rr(-260, 260), -this.rr(650, 1100), id)
    if (this.ground) this.release(this.ground, this.rr(-220, 220), -this.rr(700, 1150), GROUND_ID)
    for (const ball of this.balls) {
      if (ball.falling || ball.dragging) continue
      ball.decor = 'none'
      this.dropBall(ball, this.rr(-220, 220), -this.rr(200, 380), false, true)
    }
    for (const tree of this.trees) tree.wobbleStart = this.t
  }

  snowBurst(): void {
    const composer = [...this.rects.values()].find((surface) => surface.garland)
    for (let i = 0; i < 220; i++) {
      const flake = this.spawnFlake(-this.rr(4, 240), true)
      if (flake.landing === 'composer' && composer) {
        flake.x = this.rr(composer.left, composer.left + composer.width)
        flake.y = composer.top - this.rr(28, 108)
      } else if (flake.landing === 'ground') {
        flake.y = this.height - this.rr(24, 84)
      } else {
        continue
      }
      this.applyFade(flake)
    }
  }

  clearAll(): void {
    this.pool.push(...this.flakes)
    this.flakes = []
    for (const pile of this.piles.values()) pile.clear()
    this.ground?.clear()
    this.balls = []
    this.gifts = []
    this.sweepers = []
    this.particles = []
    this.glints = []
    this.prizes = []
    this.sleigh = null
    this.activeBall = null
    this.dragBall = null
    this.cleanupActive = false
    this.cleanupGraceUntil = this.t
    for (const tree of this.trees) {
      tree.gifts = []
      tree.targetScale = tree.baseScale
    }
  }

  // MARK: Pointer

  hitTest(x: number, y: number): boolean {
    return (
      this.isDragging ||
      this.giftAt(x, y) !== null ||
      this.treeAt(x, y) !== null ||
      (this.config.snowballs && this.ballAt(x, y) !== null)
    )
  }

  pointerDown(x: number, y: number): boolean {
    this.pointer = { x, y }
    const giftIndex = this.giftAt(x, y)
    if (giftIndex !== null) {
      this.claimGift(giftIndex)
      return true
    }
    const tree = this.treeAt(x, y)
    if (tree) {
      this.draggedTree = tree
      tree.falling = false
      this.treeDown = { x, y }
      this.treeOffset = { x: tree.x - x, y: tree.y - y }
      return true
    }
    if (!this.config.snowballs) return false
    const ball = this.ballAt(x, y)
    if (!ball) return false
    if (ball.below === null && this.above(ball)) {
      ball.pile = null
      ball.slideVx = 0
      ball.dragging = true
    } else {
      let next = this.above(ball)
      while (next) {
        const upper = this.above(next)
        this.dropBall(next, this.rr(-50, 50), -this.rr(40, 100), false)
        next = upper
      }
      this.clearDecor(ball)
      ball.pile = null
      ball.below = null
      ball.slideVx = 0
      ball.dragging = true
    }
    this.dragBall = ball
    this.activeBall = null
    this.dragOffset = { x: ball.x - x, y: ball.y - y }
    this.dragTarget = { x, y }
    this.dragVel = { x: 0, y: 0 }
    return true
  }

  pointerMove(x: number, y: number): void {
    const dx = x - this.pointer.x
    this.pointerMoved = Math.hypot(dx, y - this.pointer.y) > 1.5 || this.pointerMoved
    this.pointerDx = dx
    this.pointer = { x, y }
    if (this.draggedTree) {
      this.draggedTree.x = x + this.treeOffset.x
      this.draggedTree.y = y + this.treeOffset.y
      return
    }
    if (this.dragBall) {
      this.dragTarget = { x, y }
      return
    }
    if (this.config.snowballs) this.updateRolling(x, y, dx)
  }

  pointerUp(x: number, y: number): void {
    const tree = this.draggedTree
    if (tree) {
      this.draggedTree = null
      if (Math.hypot(x - this.treeDown.x, y - this.treeDown.y) < 8) {
        this.tapTree(tree)
      } else {
        this.placeTree(tree)
      }
      return
    }
    const ball = this.dragBall
    if (!ball) return
    this.dragBall = null
    ball.dragging = false
    const target = this.above(ball) ? null : this.stackTarget(ball)
    if (target) {
      ball.below = target
      ball.vx = 0
      ball.vy = 0
      const stack = this.stack(this.base(ball))
      if (stack.length === 3) this.makeSnowman(stack)
    } else {
      this.dropBall(ball, clamp(this.dragVel.x * 0.5, -600, 600), clamp(this.dragVel.y * 0.5, -400, 400), true)
    }
  }

  pointerLeave(): void {
    this.pointer = { x: -1000, y: -1000 }
    this.activeBall = null
  }

  // MARK: Snowballs

  private newBall(x: number, y: number, r: number): Snowball {
    return {
      x,
      y,
      r,
      pile: null,
      below: null,
      falling: false,
      dragging: false,
      vx: 0,
      vy: 0,
      slideVx: 0,
      burstOnLand: false,
      dropStartY: y,
      rot: this.rr(0, Math.PI * 2),
      decor: 'none',
      removed: false,
      hidden: false,
      popIn: 1
    }
  }

  private dropBall(ball: Snowball, vx: number, vy: number, keepStack: boolean, burst = false): void {
    ball.falling = true
    ball.dragging = false
    ball.pile = null
    if (!keepStack) ball.below = null
    ball.slideVx = 0
    ball.burstOnLand = burst
    ball.dropStartY = ball.y
    ball.removed = false
    ball.vx = vx
    ball.vy = vy
  }

  ballAt(x: number, y: number): Snowball | null {
    let best: Snowball | null = null
    for (const ball of this.balls) {
      if (ball.falling || ball.hidden) continue
      const dx = x - ball.x
      const dy = y - ball.y
      if (dx * dx + dy * dy <= (ball.r + 2) ** 2 && (!best || ball.y < best.y)) best = ball
    }
    return best
  }

  above(ball: Snowball): Snowball | null {
    return this.balls.find((other) => other.below === ball) ?? null
  }

  base(ball: Snowball): Snowball {
    let current = ball
    while (current.below) current = current.below
    return current
  }

  stack(base: Snowball): Snowball[] {
    const out = [base]
    let next = this.above(base)
    while (next && out.length < 10) {
      out.push(next)
      next = this.above(next)
    }
    return out
  }

  private clearDecor(ball: Snowball): void {
    for (const part of this.stack(this.base(ball))) part.decor = 'none'
  }

  private stackTarget(ball: Snowball): Snowball | null {
    let best: Snowball | null = null
    let bestDist = Number.POSITIVE_INFINITY
    for (const other of this.balls) {
      if (other === ball || other.falling || other.dragging || other.hidden) continue
      if (this.above(other) || this.stack(this.base(other)).length >= 3) continue
      const dx = Math.abs(ball.x - other.x)
      const dy = other.y - ball.y
      if (dx < other.r * 0.9 + ball.r * 0.3 && dy > 0 && dy < other.r + ball.r + 30 && dx < bestDist) {
        best = other
        bestDist = dx
      }
    }
    return best
  }

  private makeSnowman(stack: Snowball[]): void {
    stack[0].decor = 'none'
    stack[1].decor = 'body'
    stack[2].decor = 'head'
    this.burst(stack[2].x, stack[2].y - stack[2].r * 2, true)
  }

  private mouseOver(pile: SnowPile, x: number, y: number): boolean {
    const c = pile.col(x)
    if (c === null || pile.occ[c]) return false
    return y <= pile.topY + 6 && y >= pile.topY - pile.h[c] - 14
  }

  private surfaceUnderPointer(x: number, y: number): SnowPile | null {
    for (const ball of this.balls) {
      if (ball.falling || ball.dragging || ball.hidden || ball.below || !ball.pile) continue
      const pile = ball.pile
      if (Math.abs(x - ball.x) < ball.r + 8 && y <= pile.topY + 6 && y >= pile.topY - 2 * ball.r - 8) return pile
    }
    for (const [id, pile] of this.piles) {
      if (this.mouseOver(pile, x, y)) return pile
      const rect = this.rects.get(id)
      if (rect && x >= rect.left && x <= rect.left + rect.width && y > rect.top + 6 && y < rect.top + rect.height) {
        return null
      }
    }
    if (this.ground && this.mouseOver(this.ground, x, y)) return this.ground
    return null
  }

  private updateRolling(x: number, y: number, dx: number): void {
    let pile: SnowPile | null = null
    const current = this.activeBall
    if (
      current &&
      current.pile &&
      !current.falling &&
      !this.above(current) &&
      Math.abs(y - current.pile.topY) < Math.max(42, current.r * 2 + 12) &&
      Math.abs(x - (current.x - dx)) < current.r + 36
    ) {
      pile = current.pile
    } else {
      pile = this.surfaceUnderPointer(x, y)
    }
    if (!pile) {
      this.activeBall = null
      return
    }
    if (Math.abs(dx) <= 0.2) return

    const active = this.activeBall
    if (active && active.pile === pile && !this.above(active) && Math.abs(active.x - (x - dx)) < active.r + 32) {
      // keep rolling the same ball
    } else {
      const resting = this.balls.find((ball) => !ball.falling && ball.pile === pile && Math.abs(ball.x - x) < ball.r + 10)
      if (resting) {
        if (this.above(resting)) {
          this.activeBall = null
          return
        }
        this.activeBall = resting
      } else {
        const c = pile.col(x)
        if (c === null || pile.occ[c] || pile.h[c] <= 1.5) {
          this.activeBall = null
          return
        }
        const ball = this.newBall(x, pile.topY - BALL_START_R + 1.5, BALL_START_R)
        ball.pile = pile
        this.balls.push(ball)
        this.activeBall = ball
        this.trimBalls()
      }
    }
    const ball = this.activeBall
    if (!ball) return
    const oldX = ball.x
    if (pile === this.ground) {
      const lo = pile.minX + ball.r
      const hi = pile.minX + pile.width - ball.r
      const newX = lo < hi ? clamp(x, lo, hi) : ball.x
      const moved = newX - ball.x
      if (Math.abs(moved) <= 0.01) return
      this.roll(ball, pile, newX)
      this.push(ball, oldX, moved > 0 ? 1 : -1, pile)
      return
    }
    const rollX = clamp(x, pile.minX - 2, pile.minX + pile.width + 2)
    const moved = rollX - ball.x
    const dir = Math.abs(moved) > 0.01 ? Math.sign(moved) : dx > 0 ? 1 : -1
    if (Math.abs(moved) > 0.01) {
      this.roll(ball, pile, rollX)
      this.push(ball, oldX, dir, pile)
    }
    if (x < pile.minX + 1 || x > pile.minX + pile.width - 1) {
      const offLeft = x < pile.minX + 1
      ball.x = offLeft ? pile.minX - 2 : pile.minX + pile.width + 2
      this.activeBall = null
      this.dropBall(ball, clamp(dx * 20, -220, 220) + (offLeft ? -45 : 45), -8, true)
    }
  }

  /** Rolling picks up snow from the columns the ball passes and grows it. */
  private roll(ball: Snowball, pile: SnowPile, newX: number): void {
    const moved = newX - ball.x
    if (Math.abs(moved) <= 0.01) return
    if (ball.r < BALL_MAX_R) {
      let collected = 0
      const from = Math.min(ball.x, newX) - ball.r * 0.8
      const to = Math.max(ball.x, newX) + ball.r * 0.8
      const frac = Math.min(0.6, (0.6 * Math.abs(moved)) / (1.6 * ball.r))
      const c0 = pile.col(Math.max(from, pile.minX))
      const c1 = pile.col(Math.min(to, pile.minX + pile.width - 0.1))
      if (c0 !== null && c1 !== null && c0 <= c1) {
        for (let c = c0; c <= c1; c++) {
          if (pile.occ[c]) continue
          const take = pile.h[c] * frac
          pile.h[c] -= take
          collected += take
        }
        pile.dirty = true
      }
      const area = Math.PI * ball.r * ball.r + collected * COL_W * 0.8
      ball.r = Math.min(BALL_MAX_R, Math.sqrt(area / Math.PI))
    }
    ball.x = newX
    ball.rot += moved / ball.r
  }

  private push(from: Snowball, oldX: number, dir: number, pile: SnowPile): void {
    const ahead = this.balls
      .filter((ball) => ball !== from && !ball.falling && !ball.dragging && !ball.below && ball.pile === pile && (ball.x - oldX) * dir > 0)
      .sort((a, b) => Math.abs(a.x - oldX) - Math.abs(b.x - oldX))
    let pusher = from
    for (const other of ahead) {
      const need = pusher.x + dir * (pusher.r + other.r)
      if ((need - other.x) * dir <= 0) break
      const lo = pile === this.ground ? pile.minX + other.r : pile.minX
      const hi = pile === this.ground ? pile.minX + pile.width - other.r : pile.minX + pile.width
      if (need < lo || need > hi) {
        other.x = need
        this.dropBall(other, dir * 140, -25, true)
      } else {
        this.roll(other, pile, need)
      }
      pusher = other
    }
  }

  private trimBalls(): void {
    while (this.balls.length > MAX_BALLS) {
      const index = this.balls.findIndex(
        (ball) => !ball.falling && !ball.dragging && ball.decor === 'none' && !this.above(ball) && !ball.below && ball !== this.activeBall
      )
      if (index < 0) break
      this.balls.splice(index, 1)
    }
  }

  private stepDrag(ball: Snowball, dt: number): void {
    const tx = this.dragTarget.x + this.dragOffset.x
    const ty = this.dragTarget.y + this.dragOffset.y
    if (dt > 0) {
      const blend = 1 - Math.pow(0.7, dt * 60)
      this.dragVel.x = this.dragVel.x * (1 - blend) + ((tx - ball.x) / dt) * blend
      this.dragVel.y = this.dragVel.y * (1 - blend) + ((ty - ball.y) / dt) * blend
    }
    ball.rot += (tx - ball.x) / ball.r
    ball.x = tx
    ball.y = ty
  }

  landingSurface(x: number, top: number, bottom: number): SnowPile | null {
    for (const pile of this.piles.values()) {
      const c = pile.col(x)
      if (c === null || pile.occ[c]) continue
      const s = pile.surface(c)
      if (top <= s && bottom > s) return pile
    }
    const ground = this.ground
    if (ground) {
      const c = ground.col(x)
      if (c !== null && bottom > ground.surface(c)) return ground
    }
    return null
  }

  private splat(ball: Snowball, pile: SnowPile): void {
    const c0 = pile.col(ball.x)
    if (c0 !== null) {
      const snow = (Math.PI * ball.r * ball.r * 0.7) / COL_W
      const half = Math.max(2, Math.floor((ball.r * 1.4) / COL_W))
      let sum = 0
      for (let o = -half; o <= half; o++) sum += 1 - Math.abs(o) / (half + 1)
      for (let o = -half; o <= half; o++) {
        const i = c0 + o
        if (i < 0 || i >= pile.count || pile.occ[i]) continue
        const weight = (1 - Math.abs(o) / (half + 1)) / sum
        pile.h[i] = Math.min(pile.caps[i], pile.h[i] + snow * weight)
      }
      pile.dirty = true
    }
    for (let i = 0; i < Math.min(14, Math.floor(ball.r * 0.6) + 2); i++) {
      this.spawnClump(
        ball.x + this.rr(-ball.r, ball.r),
        ball.y + ball.r * 0.5 - this.rr(0, ball.r * 0.5),
        ball.vx * 0.2 + this.rr(-90, 90),
        -this.rr(60, 180),
        null
      )
    }
  }

  private poof(ball: Snowball): void {
    for (let i = 0; i < Math.min(40, Math.floor(ball.r * 1.6)); i++) {
      this.spawnClump(
        ball.x + this.rr(-ball.r, ball.r),
        ball.y + this.rr(-ball.r * 0.5, ball.r * 0.5),
        ball.vx * 0.3 + this.rr(-90, 90),
        -this.rr(40, 170),
        null,
        { discard: true }
      )
    }
  }

  private shatterStack(ball: Snowball, pile: SnowPile): void {
    const stack = this.stack(this.base(ball))
    stack.forEach((part, index) => {
      if (index === 0) this.splat(part, pile)
      else this.poof(part)
      part.decor = 'none'
      part.below = null
      part.pile = null
      part.removed = true
    })
  }

  private stepBalls(dt: number): void {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i]
      if (ball.removed) continue
      if (ball.popIn < 1) ball.popIn = Math.min(1, ball.popIn + dt * 5)
      let gone = false
      if (ball.falling) {
        if (ball.burstOnLand) ball.decor = 'none'
        const prevBottom = ball.y + ball.r
        ball.vy += GRAVITY * dt
        ball.x += ball.vx * dt
        ball.y += ball.vy * dt
        if (ball.decor === 'none' && !this.above(ball)) ball.rot += (ball.vx * dt) / ball.r
        const pile = ball.vy > 0 ? this.landingSurface(ball.x, prevBottom, ball.y + ball.r) : null
        if (pile) {
          if (ball.burstOnLand || pile === this.ground) {
            this.shatterStack(ball, pile)
            gone = true
          } else {
            const target = !this.above(ball) && ball.decor === 'none' ? this.stackTarget(ball) : null
            if (target && Math.abs(target.y - (pile.topY - target.r)) < 60) {
              ball.falling = false
              ball.pile = null
              ball.below = target
              ball.vx = 0
              ball.vy = 0
              const stack = this.stack(this.base(ball))
              if (stack.length === 3) this.makeSnowman(stack)
            } else {
              ball.falling = false
              ball.pile = pile
              ball.slideVx = clamp(ball.vx * 0.42, -170, 170)
              ball.vx = 0
              ball.vy = 0
              ball.y = pile.topY - ball.r + 1.5
              for (let k = 0; k < 5; k++) {
                this.spawnClump(ball.x + this.rr(-ball.r, ball.r), pile.topY - 2, this.rr(-70, 70), -this.rr(30, 100), null, {
                  discard: true
                })
              }
            }
          }
        } else if (ball.y - ball.r * 2 > this.height || ball.x < -100 || ball.x > this.width + 100) {
          gone = true
        }
      } else if (ball.dragging) {
        // positioned by stepDrag
      } else if (ball.below) {
        const under = ball.below
        if (!this.balls.includes(under) || under.removed) {
          this.dropBall(ball, 0, 0, false)
        } else {
          ball.x = under.x
          ball.y = under.y - under.r - ball.r * 0.82
          ball.hidden = under.hidden
        }
      } else if (ball.pile && this.isLivePile(ball.pile)) {
        const pile = ball.pile
        if (Math.abs(ball.slideVx) > 2) {
          const nextX = ball.x + ball.slideVx * dt
          if (!this.above(ball) && ball.decor === 'none') ball.rot += (nextX - ball.x) / ball.r
          ball.x = nextX
          ball.slideVx *= Math.max(0, 1 - 6.5 * dt)
        } else {
          ball.slideVx = 0
        }
        if (pile !== this.ground && (ball.x < pile.minX || ball.x > pile.minX + pile.width)) {
          this.dropBall(ball, ball.slideVx, -5, true)
        } else {
          if (pile === this.ground) ball.x = clamp(ball.x, pile.minX + ball.r, pile.minX + pile.width - ball.r)
          const c = pile.col(ball.x)
          ball.hidden = c === null ? true : pile.occ[c]
          ball.y = pile.topY - ball.r + 1.5
        }
      } else {
        this.dropBall(ball, 0, 0, true)
      }
      if (gone) ball.removed = true
    }
    this.balls = this.balls.filter((ball) => !ball.removed)
    if (this.activeBall?.removed) this.activeBall = null
    for (const base of this.balls) {
      if (base.below || !this.above(base)) continue
      let current = base
      let next = this.above(current)
      while (next) {
        next.x = current.x
        next.y = current.y - current.r - next.r * 0.82
        next.hidden = current.hidden
        current = next
        next = this.above(current)
      }
    }
  }

  buildSnowman(): void {
    const pickOpen = (pile: SnowPile, minGap: number, margin: number): number | null => {
      if (pile.count <= margin * 2) return null
      const candidates: number[] = []
      for (let c = margin; c < pile.count - margin; c++) {
        if (pile.occ[c]) continue
        const x = pile.colX(c)
        if (!this.balls.some((ball) => !ball.falling && Math.abs(ball.x - x) < minGap)) candidates.push(c)
      }
      return candidates.length ? candidates[Math.floor(this.random() * candidates.length)] : null
    }
    let target: SnowPile | null = null
    let x = this.width / 2
    const surfaces = [...this.piles.values()].sort((a, b) => b.width - a.width)
    if (surfaces.length && this.random() < 0.75) {
      const pick = pickOpen(surfaces[0], 44, 8)
      if (pick !== null) {
        target = surfaces[0]
        x = target.colX(pick)
      }
    }
    if (!target && this.ground) {
      const pick = pickOpen(this.ground, 55, 14)
      if (pick !== null) {
        target = this.ground
        x = target.colX(pick)
      }
    }
    if (!target && surfaces.length) {
      const pile = surfaces[0]
      target = pile
      x = pile.colX(Math.floor(pile.count / 2))
    }
    if (!target) return
    const radii = target === this.ground ? [22, 16, 11.5] : [17, 12.5, 9]
    const stack: Snowball[] = []
    radii.forEach((r, index) => {
      const ball = this.newBall(x, 0, r)
      if (index === 0) {
        ball.pile = target
        ball.y = (target as SnowPile).topY - r + 1.5
      } else {
        const under = stack[index - 1]
        ball.below = under
        ball.y = under.y - under.r - r * 0.82
      }
      ball.popIn = -index * 0.4
      this.balls.push(ball)
      stack.push(ball)
    })
    this.makeSnowman(stack)
    this.trimBalls()
  }

  // MARK: Particles

  burst(x: number, y: number, hearts: boolean): void {
    const count = hearts ? 8 : 10
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + this.rr(-0.2, 0.2)
      const dist = this.rr(24, 46)
      const symbol = hearts && i % 2 === 0
      this.particles.push({
        kind: symbol ? (i % 4 === 0 ? 'star' : 'heart') : 'dot',
        x0: x,
        y0: y,
        dx: Math.cos(angle) * dist,
        dy: -(Math.abs(Math.sin(angle)) * dist + 14),
        age: 0,
        life: 0.48,
        size: symbol ? this.rr(11, 15) : this.rr(2.2, 4),
        color: symbol ? (i % 4 === 0 ? '#ffd642' : '#ff709e') : 'rgba(253,253,253,0.95)'
      })
    }
  }

  private ring(x: number, y: number): void {
    this.particles.push({ kind: 'ring', x0: x, y0: y, dx: 0, dy: 0, age: 0, life: 0.85, size: 16, color: 'rgba(92,245,199,0.88)' })
  }

  private stepParticles(dt: number): void {
    for (const particle of this.particles) particle.age += dt
    this.particles = this.particles.filter((particle) => particle.age < particle.life)
    for (const glint of this.glints) glint.age += dt
    this.glints = this.glints.filter((glint) => glint.age < GLINT_LIFE)
    for (const prize of this.prizes) prize.age += dt
    this.prizes = this.prizes.filter((prize) => prize.age < PRIZE_LIFE)
  }

  // MARK: Santa & gifts

  startSleigh(force = false): void {
    if (this.sleigh && !force) return
    if (!force && this.cleanupActive) return
    this.sleighCount += 1
    const dir = this.random() < 0.5 ? 1 : -1
    const scale = this.width < 1100 ? 0.6 : 0.72
    const margin = 280 * scale
    const baseY = clamp(this.height * this.rr(0.14, 0.24), this.titlebarBottom + 56, Math.max(this.titlebarBottom + 56, this.height * 0.42))
    const dropChance = 0.5 + 0.48 * Math.pow(0.74, this.sleighCount - 1)
    this.sleigh = {
      x: dir > 0 ? -margin : this.width + margin,
      y: baseY,
      baseY,
      dir,
      age: 0,
      startX: dir > 0 ? -margin : this.width + margin,
      endX: dir > 0 ? this.width + margin : -margin,
      scale,
      drop: force || this.random() < dropChance,
      dropAcc: 0.22,
      sparkAcc: 0
    }
    this.onSleighArrive?.()
  }

  private stepSleigh(dt: number): void {
    const sleigh = this.sleigh
    if (!sleigh) return
    sleigh.age += dt
    const p = clamp(sleigh.age / SLEIGH_DURATION, 0, 1)
    const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
    sleigh.x = sleigh.startX + (sleigh.endX - sleigh.startX) * eased
    sleigh.y = sleigh.baseY + 6 * Math.sin((sleigh.age * Math.PI * 2) / 1.5)
    const k = sleigh.scale / 0.76
    sleigh.sparkAcc += dt
    while (sleigh.sparkAcc >= 0.09) {
      sleigh.sparkAcc -= 0.09
      this.particles.push({
        kind: 'spark',
        x0: sleigh.x - sleigh.dir * this.rr(68, 92) * k,
        y0: sleigh.y + this.rr(-16, 22) * k,
        dx: -sleigh.dir * this.rr(24, 52),
        dy: this.rr(-12, 20),
        age: 0,
        life: 0.55,
        size: this.rr(1.4, 3),
        color: this.random() < 0.5 ? 'rgba(255,219,87,0.92)' : 'rgba(209,240,255,0.88)'
      })
    }
    if (sleigh.drop && sleigh.x > 10 && sleigh.x < this.width - 10) {
      sleigh.dropAcc += dt
      if (sleigh.dropAcc >= 0.28) {
        sleigh.dropAcc = 0
        const batch = 2 + Math.floor(this.random() * 2)
        for (let i = 0; i < batch && this.gifts.length < MAX_GIFTS; i++) {
          const style = Math.floor(this.random() * 4)
          this.gifts.push({
            x: sleigh.x - sleigh.dir * this.rr(32, 58) * k + this.rr(-12, 12),
            y: sleigh.y + this.rr(4, 14),
            vx: sleigh.dir * this.rr(-55, 75) + this.rr(-45, 45),
            vy: -this.rr(20, 95),
            rot: 0,
            rotVel: this.rr(-3.4, 3.4),
            style,
            halfH: GIFT_HALF_HEIGHTS[style],
            scale: 1,
            resting: false,
            restAge: 0,
            bounced: false,
            pile: null,
            hidden: false,
            fade: -1
          })
        }
        this.burst(sleigh.x - sleigh.dir * 44 * k, sleigh.y + 2, true)
      }
    }
    if (sleigh.age >= SLEIGH_DURATION) this.sleigh = null
  }

  private dropGift(x: number, y: number, vx: number, vy: number, style: number, scale: number): void {
    this.gifts.push({
      x,
      y,
      vx,
      vy,
      rot: 0,
      rotVel: this.rr(-4.5, 4.5),
      style,
      halfH: GIFT_HALF_HEIGHTS[style % 4] * scale,
      scale,
      resting: false,
      restAge: 0,
      bounced: false,
      pile: null,
      hidden: false,
      fade: -1
    })
  }

  private stepGifts(dt: number): void {
    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const gift = this.gifts[i]
      if (!gift.resting) {
        const prevY = gift.y
        gift.vy += GRAVITY * 0.34 * dt
        gift.vx += this.config.wind * 28 * dt
        gift.x += gift.vx * dt
        gift.y += gift.vy * dt
        gift.rot += gift.rotVel * dt
        const surface = gift.vy > 0 ? this.landingSurface(gift.x, prevY + gift.halfH - 1, gift.y + gift.halfH) : null
        if (surface) {
          const c = surface.col(gift.x)
          const sy = (c === null ? surface.topY : surface.surface(c)) - gift.halfH + 1
          gift.y = Math.min(gift.y, sy)
          if (!gift.bounced && Math.abs(gift.vy) > 95) {
            gift.bounced = true
            gift.vy = -Math.abs(gift.vy) * 0.28
            gift.vx *= 0.45
            gift.rotVel *= 0.25
          } else {
            gift.resting = true
            gift.pile = surface
            gift.vx = 0
            gift.vy = 0
            gift.rotVel = 0
            for (let k = 0; k < 4; k++) {
              this.spawnClump(gift.x + this.rr(-6, 6), sy + gift.halfH, this.rr(-50, 50), -this.rr(30, 80), null, { discard: true })
            }
          }
        }
        if (gift.y > this.height + 45 || gift.x < -60 || gift.x > this.width + 60) {
          this.gifts.splice(i, 1)
          continue
        }
      } else {
        gift.rot *= Math.max(0, 1 - dt * 14)
        const pile = gift.pile
        const c = pile && this.isLivePile(pile) ? pile.col(gift.x) : null
        if (pile && c !== null) {
          gift.hidden = pile.occ[c]
          gift.y = pile.surface(c) - gift.halfH + 1
        } else {
          gift.resting = false
          gift.bounced = false
          gift.pile = null
          gift.hidden = false
          gift.vx = this.rr(-25, 25)
          gift.vy = -10
        }
        gift.restAge += dt
        if (gift.restAge > GIFT_REST_SECONDS) {
          gift.fade = Math.min(1, (gift.restAge - GIFT_REST_SECONDS) / 0.8)
          if (gift.fade >= 1) this.gifts.splice(i, 1)
        }
      }
    }
  }

  giftAt(x: number, y: number): number | null {
    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const gift = this.gifts[i]
      if (gift.hidden || gift.fade >= 0) continue
      const dx = x - gift.x
      const dy = y - gift.y
      if (dx * dx + dy * dy <= 22 * 22 && (this.canClaimGift?.(gift) ?? true)) return i
    }
    return null
  }

  private claimGift(index: number): void {
    const [gift] = this.gifts.splice(index, 1)
    this.burst(gift.x, gift.y - 10, true)
    this.prizes.push({ x: gift.x, y: gift.y - 10, kind: Math.floor(this.random() * 4), age: 0 })
    let best: Tree | null = null
    let bestDist = Number.POSITIVE_INFINITY
    for (const tree of this.trees) {
      if (tree.falling || tree.gifts.length >= TREE_SHED_COUNT || tree.shedAt > 0) continue
      const dist = Math.abs(tree.x - gift.x)
      if (dist < bestDist) {
        best = tree
        bestDist = dist
      }
    }
    if (best) this.hangGift(best, gift.style)
    this.onGiftClaimed?.(gift.x, gift.y)
  }

  // MARK: Trees

  rebuildTrees(): void {
    this.trees = []
    if (!this.config.trees || this.width < 200 || !this.ground) return
    const host = [...this.piles.values()].filter((pile) => pile.width >= 260).sort((a, b) => b.width - a.width)[0]
    const fracs: Array<[number, number]> = [
      [0.05, 0],
      [0.95, 1.7]
    ]
    for (const [frac, phase] of fracs) {
      const pile = host ?? this.ground
      const scale = host ? 0.8 : 1
      this.trees.push({
        x: pile.minX + pile.width * frac,
        y: pile.topY + 1,
        host: pile,
        frac,
        baseScale: scale,
        targetScale: scale,
        scale: 0.1,
        gifts: [],
        phase,
        tapCombo: 0,
        lastTap: -10,
        wobbleStart: -10,
        falling: false,
        vx: 0,
        vy: 0,
        rot: 0,
        rotVel: 0,
        shedAt: 0,
        hidden: false
      })
    }
  }

  treeAt(x: number, y: number): Tree | null {
    if (!this.config.trees) return null
    for (let i = this.trees.length - 1; i >= 0; i--) {
      const tree = this.trees[i]
      if (tree.falling || tree.hidden) continue
      if (Math.abs(x - tree.x) <= 28 * tree.scale && y <= tree.y && y >= tree.y - 80 * tree.scale) return tree
    }
    return null
  }

  tapTree(tree: Tree): void {
    tree.wobbleStart = this.t
    const topY = tree.y - 46 * tree.scale
    this.burst(tree.x, topY, true)
    for (let i = 0; i < 8; i++) {
      this.spawnClump(tree.x + this.rr(-16, 16), tree.y - this.rr(18, 52) * tree.scale, this.rr(-85, 85), -this.rr(45, 130), null, {
        discard: true
      })
    }
    tree.tapCombo = this.t - tree.lastTap < 2.4 ? tree.tapCombo + 1 : 1
    tree.lastTap = this.t
    if (tree.tapCombo >= 3) {
      tree.tapCombo = 0
      this.ring(tree.x, topY)
      for (let i = 0; i < 18; i++) this.burst(tree.x + this.rr(-26, 26), topY + this.rr(-26, 10), false)
      this.onTreeCombo?.()
    }
  }

  hangGift(tree: Tree, style: number): void {
    tree.gifts.push(style)
    tree.targetScale = Math.min(tree.baseScale * 2.26, tree.baseScale * (1 + tree.gifts.length * 0.14))
    this.tapTree(tree)
    if (tree.gifts.length >= TREE_SHED_COUNT) tree.shedAt = this.t + 0.65
  }

  private placeTree(tree: Tree): void {
    for (const pile of this.piles.values()) {
      if (pile.width > 70 && tree.x >= pile.minX + 16 && tree.x <= pile.minX + pile.width - 16 && Math.abs(tree.y - pile.topY) < 28) {
        this.hostTree(tree, pile, 0.8)
        return
      }
    }
    tree.host = null
    tree.falling = true
    tree.vx = 0
    tree.vy = 0
    tree.rotVel = 0
  }

  private hostTree(tree: Tree, pile: SnowPile, baseScale: number): void {
    tree.host = pile
    tree.frac = clamp((tree.x - pile.minX) / Math.max(1, pile.width), 0, 1)
    tree.falling = false
    tree.vx = 0
    tree.vy = 0
    tree.rotVel = 0
    tree.baseScale = baseScale
    tree.targetScale = Math.min(baseScale * 2.26, baseScale * (1 + tree.gifts.length * 0.14))
  }

  private stepTrees(dt: number): void {
    const posBlend = 1 - Math.pow(0.0004, dt)
    const scaleBlend = 1 - Math.pow(0.003, dt)
    for (const tree of this.trees) {
      if (tree.shedAt > 0 && this.t >= tree.shedAt) {
        tree.shedAt = 0
        this.burst(tree.x, tree.y - 62 * tree.scale, true)
        tree.gifts.forEach((style, index) => {
          const [sx, sy] = TREE_GIFT_SLOTS[index % TREE_GIFT_SLOTS.length]
          this.dropGift(tree.x + sx * tree.scale, tree.y - sy * tree.scale, this.rr(-95, 95), -this.rr(90, 175), style, 0.76)
        })
        tree.gifts = []
        tree.targetScale = tree.baseScale
      }
      if (tree !== this.draggedTree) {
        if (tree.falling) {
          const prevY = tree.y
          tree.vy += GRAVITY * 0.65 * dt
          tree.x += tree.vx * dt
          tree.y += tree.vy * dt
          tree.rot += tree.rotVel * dt
          let landed = false
          for (const pile of this.piles.values()) {
            if (pile.width > 70 && tree.x >= pile.minX + 16 && tree.x <= pile.minX + pile.width - 16 && prevY <= pile.topY + 4 && tree.y >= pile.topY + 1) {
              tree.y = pile.topY + 1
              this.hostTree(tree, pile, 0.8)
              landed = true
              break
            }
          }
          if (!landed && this.ground && tree.y >= this.ground.topY - 2) {
            tree.y = this.ground.topY - 2
            tree.x = clamp(tree.x, 36, this.width - 36)
            this.hostTree(tree, this.ground, 1)
            landed = true
          }
          if (landed) {
            for (let i = 0; i < 8; i++) {
              this.spawnClump(tree.x + this.rr(-16, 16), tree.y - 6, this.rr(-90, 90), -this.rr(50, 140), null, { discard: true })
            }
          }
        } else if (tree.host) {
          if (this.isLivePile(tree.host)) {
            const tx = tree.host.minX + tree.host.width * tree.frac
            const ty = tree.host === this.ground ? tree.host.topY - 2 : tree.host.topY + 1
            tree.x += (tx - tree.x) * posBlend
            tree.y += (ty - tree.y) * posBlend
            const c = tree.host.col(tree.x)
            tree.hidden = c !== null && tree.host.occ[c]
          } else {
            tree.host = null
            tree.hidden = false
            tree.falling = true
            tree.vx = this.rr(-30, 30)
            tree.vy = -25
            tree.rotVel = this.rr(-1.2, 1.2)
          }
        }
        if (!tree.falling) tree.rot *= Math.max(0, 1 - dt * 10)
      }
      tree.scale += (tree.targetScale - tree.scale) * scaleBlend
    }
  }

  treeWobble(tree: Tree): number {
    const age = this.t - tree.wobbleStart
    if (age < 0 || age > 0.6) return 0
    return 0.11 * Math.sin(age * 22) * Math.exp(-age * 5)
  }

  // MARK: Snowplow

  startCleanup(force = false): void {
    if (this.cleanupActive || !this.ground) return
    this.cleanupActive = true
    this.lastSweepT = this.t
    const add = (pile: SnowPile, ground: boolean, scale: number, always: boolean): void => {
      if (!always && !pile.hasSnow()) return
      const margin = 78 * scale
      const startX = ground ? pile.minX + pile.width + margin : pile.minX + Math.max(20 * scale, pile.width - 18 * scale)
      const endX = ground ? pile.minX - margin : pile.minX + 4 * scale
      const duration = Math.min(SWEEP_DURATION, Math.max(1.8, (SWEEP_DURATION * pile.width) / Math.max(1, this.width)))
      const frontOffset = 42 * scale
      this.sweepers.push({
        pile,
        ground,
        x: startX,
        y: pile.topY,
        speed: (endX - startX) / duration,
        endX,
        frontOffset,
        prevFront: startX - frontOffset,
        waveMass: 0,
        waveW: 0,
        waveH: 0,
        scale,
        livery: this.config.plowLivery,
        finished: false,
        outro: -1,
        outroFrom: { x: 0, y: 0 },
        rot: 0,
        alpha: ground ? 1 : 0,
        shrink: 1
      })
      if (!ground) this.burst(startX, pile.topY - 14, false)
    }
    add(this.ground, true, 1, force)
    for (const pile of this.piles.values()) add(pile, false, 0.65, false)
    if (this.sweepers.every((sweeper) => sweeper.finished)) this.finishCleanup()
  }

  private finishCleanup(): void {
    this.cleanupActive = false
    this.cleanupGraceUntil = this.t + 1.2
    for (const pile of this.piles.values()) pile.clear()
    this.ground?.clear()
  }

  private burstColumns(sweeper: Sweeper, from: number, to: number, budget: { value: number }): number {
    const pile = sweeper.pile
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)
    let collected = 0
    for (let c = 0; c < pile.count; c++) {
      const x = pile.colX(c)
      if (x < lo || x >= hi || pile.occ[c] || pile.h[c] <= 0.4) continue
      const height = pile.h[c]
      collected += height
      pile.h[c] = 0
      pile.dirty = true
      let amount = height / 4.5
      while (amount > 0 && budget.value > 0) {
        if (amount < 1 && this.random() > amount) break
        this.spawnClump(x + this.rr(-2, 2), pile.topY - this.rr(0, Math.min(14, height)), this.rr(-320, -140), -this.rr(90, 220), null, {
          discard: true
        })
        amount -= 1
        budget.value -= 1
      }
    }
    return collected
  }

  private poofBalls(pile: SnowPile, from: number, to: number): void {
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)
    for (const ball of this.balls) {
      if (ball.dragging || ball.falling || ball.pile !== pile || ball.x < lo || ball.x > hi) continue
      for (const part of this.stack(ball)) {
        part.vx = this.rr(-340, -180)
        part.decor = 'none'
        this.poof(part)
        part.removed = true
      }
    }
    this.balls = this.balls.filter((ball) => !ball.removed)
  }

  private stepCleanup(dt: number): void {
    const budget = { value: Math.max(0, MAX_CLUMPS - this.flakes.length + this.targetFlakes) }
    for (const sweeper of this.sweepers) {
      if (sweeper.finished) {
        sweeper.outro += dt
        if (sweeper.ground) {
          sweeper.alpha = Math.max(0, 1 - sweeper.outro / 0.3)
        } else {
          const p = Math.min(1, sweeper.outro / 0.72)
          const e = p * p
          const sc = sweeper.scale
          const { x: x0, y: y0 } = sweeper.outroFrom
          const cx = x0 - 24 * sc
          const cy = y0 + 2
          const x1 = x0 - 54 * sc
          const y1 = y0 + 210
          sweeper.x = (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * cx + e * e * x1
          sweeper.y = (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * cy + e * e * y1
          sweeper.rot = -0.96 * p
          sweeper.shrink = 1 - 0.45 * p
          sweeper.alpha = sweeper.outro < 0.32 ? 1 : Math.max(0, 1 - (sweeper.outro - 0.32) / 0.4)
        }
        continue
      }
      const pile = sweeper.pile
      if (!this.isLivePile(pile)) {
        sweeper.finished = true
        sweeper.ground = true
        sweeper.outro = 0
        continue
      }
      if (sweeper.alpha < 1) sweeper.alpha = Math.min(1, sweeper.alpha + dt / 0.16)
      sweeper.y = pile.topY
      sweeper.x += sweeper.speed * dt
      const front = sweeper.x - sweeper.frontOffset
      const gathered = this.burstColumns(sweeper, sweeper.prevFront, front, budget)
      this.poofBalls(pile, sweeper.prevFront, front)
      sweeper.prevFront = front
      let waveMass = clamp(sweeper.waveMass * (1 - dt * 1.4) + gathered * 0.28, 0, 32)
      let w = 18 + waveMass * 1.5
      const h = 5 + waveMass * 0.72
      if (!sweeper.ground) {
        const maxLocalX = (sweeper.x - pile.minX) / sweeper.scale
        if (maxLocalX < 37 + w) {
          const shed = Math.min(waveMass, Math.max(4, waveMass * 9) * dt)
          waveMass = Math.max(0, waveMass - shed)
          const drops = Math.min(6, Math.max(1, Math.ceil(shed * 0.9)))
          for (let i = 0; i < drops && budget.value > 0; i++) {
            this.spawnClump(pile.minX - this.rr(0, 6), pile.topY - this.rr(0, 8), this.rr(-95, -22), this.rr(-35, 35), null, {
              canSettle: true,
              settleBelowY: pile.topY
            })
            budget.value -= 1
          }
          w = Math.max(0, Math.min(w, maxLocalX - 37))
        }
      }
      sweeper.waveMass = waveMass
      sweeper.waveW = waveMass > 0.6 && w >= 3 ? w : 0
      sweeper.waveH = h
      if (sweeper.x <= sweeper.endX) {
        sweeper.finished = true
        sweeper.outro = 0
        sweeper.waveW = 0
        sweeper.outroFrom = { x: sweeper.x, y: sweeper.y }
        if (!sweeper.ground) {
          for (let i = 0; i < 12; i++) {
            this.spawnClump(pile.minX + this.rr(-5, 4), pile.topY - this.rr(2, 12), this.rr(-110, -25), this.rr(-65, 20), null, {
              canSettle: true,
              settleBelowY: pile.topY
            })
          }
          this.burst(sweeper.x - 10, sweeper.y - 12, false)
        }
      }
    }
    this.sweepers = this.sweepers.filter((sweeper) => !(sweeper.finished && sweeper.alpha <= 0))
    if (this.cleanupActive && this.sweepers.every((sweeper) => sweeper.finished)) this.finishCleanup()
  }

  // MARK: Frame

  step(dt: number): void {
    this.t += dt
    this.stepStrands(dt)
    this.stepFlakes(dt)
    this.stepSleigh(dt)
    this.stepGifts(dt)
    this.stepTrees(dt)
    if (this.dragBall) this.stepDrag(this.dragBall, dt)
    this.stepBalls(dt)
    if (this.sweepers.length) this.stepCleanup(dt)
    this.checkAcc += dt
    if (this.checkAcc >= 1) {
      this.checkAcc = 0
      if (
        !this.cleanupActive &&
        this.config.autoPlow &&
        this.ground &&
        (this.ground.fullness() >= 0.8 || this.t - this.lastSweepT >= SWEEP_INTERVAL)
      ) {
        this.startCleanup()
      }
      if (this.config.santa && !this.sleigh && !this.cleanupActive && this.t >= this.nextSleighT) {
        this.nextSleighT = this.t + SLEIGH_INTERVAL
        this.startSleigh()
      }
    }
    for (const pile of this.piles.values()) if (pile.dirty) pile.dirty = pile.relax()
    if (this.ground?.dirty) this.ground.dirty = this.ground.relax()
    this.stepParticles(dt)
  }
}
