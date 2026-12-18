import { COL_W, type SnowPile } from './snow-pile'
import {
  GLINT_LIFE,
  PRIZE_LIFE,
  TREE_GIFT_SLOTS,
  type Gift,
  type Particle,
  type Sleigh,
  type SnowEngine,
  type Snowball,
  type Strand,
  type Sweeper,
  type Tree
} from './snow-engine'
import { LIGHT_PALETTES } from './snow-settings'

type Ctx = CanvasRenderingContext2D

export type SpriteOpacity = (
  left: number,
  top: number,
  right: number,
  bottom: number,
  restingOn?: SnowPile | null
) => number

export const PLOW_LIVERIES = [
  { body: '#d9342b', dark: '#9e1f19', cab: '#f4f1ea', trim: '#ffc83d', blade: '#ffcf3f', beacon: '#ffae2e' },
  { body: '#f08a1c', dark: '#b45f0c', cab: '#fbe9cf', trim: '#2b2b2b', blade: '#f7d046', beacon: '#ff8a00' },
  { body: '#1f7a4a', dark: '#12502f', cab: '#f4efe0', trim: '#f2c14e', blade: '#d8312c', beacon: '#ff3b3b' },
  { body: '#2f6fd6', dark: '#1d4a99', cab: '#eaf2ff', trim: '#ffffff', blade: '#c9d6e8', beacon: '#4fb5ff' }
] as const

const GIFT_STYLES = [
  { box: '#d8343f', shade: '#a8202b', ribbon: '#ffd35a', widthK: 1.15 },
  { box: '#2f9a5a', shade: '#1f6e3f', ribbon: '#ff6b6f', widthK: 1.4 },
  { box: '#3c7be0', shade: '#2655a8', ribbon: '#f4f7ff', widthK: 0.9 },
  { box: '#f2b632', shade: '#c58a17', ribbon: '#c62a3b', widthK: 1.1 }
] as const

const PRIZES = ['\u2b50', '\ud83c\udf6c', '\ud83d\udd14', '\ud83e\uddf8'] as const

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))
const easeOut = (p: number): number => 1 - (1 - p) * (1 - p)
const easeOutBack = (p: number): number => {
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2)
}

interface Sprites {
  soft: HTMLCanvasElement
  solid: HTMLCanvasElement
  crystal: HTMLCanvasElement
}

function sprite(size: number, draw: (ctx: Ctx, size: number) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) draw(ctx, size)
  return canvas
}

function makeSprites(): Sprites {
  const soft = sprite(64, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.42, 'rgba(250,252,255,0.85)')
    g.addColorStop(0.7, 'rgba(232,243,255,0.32)')
    g.addColorStop(1, 'rgba(232,243,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
  const solid = sprite(32, (ctx, s) => {
    const g = ctx.createRadialGradient(s * 0.42, s * 0.4, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.75, '#eef4fb')
    g.addColorStop(0.92, 'rgba(214,228,244,0.9)')
    g.addColorStop(1, 'rgba(214,228,244,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
  const crystal = sprite(96, (ctx, s) => {
    const c = s / 2
    const r = s * 0.4
    ctx.translate(c, c)
    ctx.strokeStyle = 'rgba(255,255,255,0.98)'
    ctx.lineCap = 'round'
    ctx.shadowColor = 'rgba(190,225,255,0.95)'
    ctx.shadowBlur = s * 0.06
    for (let arm = 0; arm < 6; arm++) {
      ctx.save()
      ctx.rotate((arm * Math.PI) / 3)
      ctx.lineWidth = s * 0.045
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, -r)
      ctx.stroke()
      ctx.lineWidth = s * 0.03
      for (const [at, len] of [
        [0.42, 0.22],
        [0.7, 0.16]
      ] as const) {
        ctx.beginPath()
        ctx.moveTo(0, -r * at)
        ctx.lineTo(-r * len, -r * (at + len * 0.9))
        ctx.moveTo(0, -r * at)
        ctx.lineTo(r * len, -r * (at + len * 0.9))
        ctx.stroke()
      }
      ctx.restore()
    }
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.beginPath()
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 6
      const px = Math.cos(a) * r * 0.16
      const py = Math.sin(a) * r * 0.16
      if (k === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  })
  return { soft, solid, crystal }
}

let cachedSprites: Sprites | null = null

function sprites(): Sprites {
  cachedSprites ??= makeSprites()
  return cachedSprites
}

// MARK: Flakes & piles

function drawFlakes(ctx: Ctx, engine: SnowEngine, opacity: SpriteOpacity): void {
  const { soft, solid, crystal } = sprites()
  for (const f of engine.flakes) {
    if (f.alpha <= 0.01) continue
    const size = f.isClump ? f.size * 2.1 : f.drawSize
    const radius = (size / 2) * (!f.isClump && f.sparkle ? Math.SQRT2 : 1)
    const alpha = Math.min(1, f.alpha) * opacity(f.x - radius, f.y - radius, f.x + radius, f.y + radius)
    if (alpha <= 0.01) continue
    ctx.globalAlpha = alpha
    if (f.isClump) {
      ctx.drawImage(solid, f.x - size / 2, f.y - size / 2, size, size)
    } else if (f.sparkle) {
      ctx.save()
      ctx.translate(f.x, f.y)
      ctx.rotate(f.rot)
      ctx.drawImage(crystal, -size / 2, -size / 2, size, size)
      ctx.restore()
    } else {
      ctx.drawImage(soft, f.x - size / 2, f.y - size / 2, size, size)
    }
  }
  ctx.globalAlpha = 1
}

function pileRuns(pile: SnowPile): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  let start = -1
  for (let c = 0; c <= pile.count; c++) {
    const visible = c < pile.count && !pile.occ[c] && pile.h[c] > 0.25
    if (visible && start < 0) start = c
    if (!visible && start >= 0) {
      runs.push([start, c - 1])
      start = -1
    }
  }
  return runs
}

function traceTop(path: Path2D, pile: SnowPile, a: number, b: number): void {
  for (let c = a; c < b; c++) {
    const x0 = pile.colX(c)
    const y0 = pile.surface(c)
    const xm = (x0 + pile.colX(c + 1)) / 2
    const ym = (y0 + pile.surface(c + 1)) / 2
    path.quadraticCurveTo(x0, y0, xm, ym)
  }
  path.lineTo(pile.colX(b), pile.surface(b))
}

function drawPile(ctx: Ctx, pile: SnowPile): void {
  for (const [a, b] of pileRuns(pile)) {
    let peak = 0
    for (let c = a; c <= b; c++) peak = Math.max(peak, pile.h[c])
    const left = pile.minX + a * COL_W
    const right = pile.minX + (b + 1) * COL_W
    const body = new Path2D()
    body.moveTo(left, pile.topY)
    body.lineTo(pile.colX(a), pile.surface(a))
    traceTop(body, pile, a, b)
    body.lineTo(right, pile.topY)
    body.closePath()

    const g = ctx.createLinearGradient(0, pile.topY - peak, 0, pile.topY)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.55, '#f2f7fd')
    g.addColorStop(1, '#d3e1f1')
    ctx.save()
    ctx.shadowColor = 'rgba(6,18,46,0.35)'
    ctx.shadowBlur = 6
    ctx.shadowOffsetY = 1.5
    ctx.fillStyle = g
    ctx.fill(body)
    ctx.restore()

    const top = new Path2D()
    top.moveTo(pile.colX(a), pile.surface(a))
    traceTop(top, pile, a, b)
    ctx.lineWidth = 1.2
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.stroke(top)
    ctx.save()
    ctx.translate(0, 1.4)
    ctx.lineWidth = 0.9
    ctx.strokeStyle = 'rgba(255,214,140,0.32)'
    ctx.stroke(top)
    ctx.restore()
  }
}

function drawGlints(ctx: Ctx, engine: SnowEngine): void {
  for (const glint of engine.glints) {
    const p = glint.age / GLINT_LIFE
    const s = Math.sin(Math.PI * p) * 5.5
    if (s <= 0.2) continue
    ctx.save()
    ctx.translate(glint.x, glint.y)
    ctx.globalAlpha = 1 - p * 0.4
    ctx.fillStyle = '#ffe6a6'
    ctx.shadowColor = 'rgba(255,205,110,0.9)'
    ctx.shadowBlur = 6
    ctx.beginPath()
    ctx.moveTo(0, -s)
    ctx.quadraticCurveTo(0, 0, s, 0)
    ctx.quadraticCurveTo(0, 0, 0, s)
    ctx.quadraticCurveTo(0, 0, -s, 0)
    ctx.quadraticCurveTo(0, 0, 0, -s)
    ctx.fill()
    ctx.restore()
  }
}

// MARK: Snowballs & snowman

function drawBall(ctx: Ctx, ball: Snowball): void {
  const pop = clamp01(ball.popIn)
  if (pop <= 0 || ball.hidden) return
  const s = easeOutBack(pop)
  const r = ball.r
  ctx.save()
  ctx.translate(ball.x, ball.y)
  ctx.scale(s, s)
  const g = ctx.createRadialGradient(-r * 0.38, -r * 0.42, r * 0.08, 0, 0, r)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.62, '#eef4fb')
  g.addColorStop(1, '#bfd0e6')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = 0.8
  ctx.strokeStyle = 'rgba(118,148,190,0.45)'
  ctx.stroke()
  ctx.rotate(ball.rot)
  ctx.fillStyle = 'rgba(160,184,214,0.55)'
  for (let k = 0; k < 5; k++) {
    ctx.beginPath()
    ctx.arc(Math.cos(k * 1.7) * r * 0.55, Math.sin(k * 2.3) * r * 0.5, Math.max(0.6, r * 0.065), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function coal(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.fillStyle = '#1c1d22'
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawSnowmanBody(ctx: Ctx, ball: Snowball): void {
  const r = ball.r
  ctx.save()
  ctx.translate(ball.x, ball.y)
  ctx.strokeStyle = '#6b4226'
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.4, r * 0.11)
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(side * r * 0.82, -r * 0.18)
    ctx.lineTo(side * r * 1.85, -r * 0.82)
    ctx.moveTo(side * r * 1.5, -r * 0.6)
    ctx.lineTo(side * r * 1.7, -r * 1.08)
    ctx.moveTo(side * r * 1.85, -r * 0.82)
    ctx.lineTo(side * r * 2.08, -r * 0.78)
    ctx.stroke()
  }
  for (let k = 0; k < 3; k++) coal(ctx, 0, -r * 0.42 + k * r * 0.36, Math.max(1, r * 0.09))
  ctx.restore()
}

function drawSnowmanHead(ctx: Ctx, ball: Snowball): void {
  const r = ball.r
  ctx.save()
  ctx.translate(ball.x, ball.y)
  // scarf wraps the neck, so it sits at the bottom of the head
  ctx.fillStyle = '#d8323d'
  ctx.beginPath()
  ctx.ellipse(0, r * 0.86, r * 0.98, r * 0.24, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f2f2f2'
  for (let k = -2; k <= 2; k++) ctx.fillRect(k * r * 0.36 - r * 0.06, r * 0.66, r * 0.12, r * 0.4)
  ctx.fillStyle = '#c42532'
  ctx.beginPath()
  ctx.moveTo(r * 0.42, r * 0.9)
  ctx.lineTo(r * 0.78, r * 1.75)
  ctx.lineTo(r * 0.36, r * 1.72)
  ctx.lineTo(r * 0.18, r * 0.94)
  ctx.closePath()
  ctx.fill()

  coal(ctx, -r * 0.32, -r * 0.16, Math.max(1, r * 0.1))
  coal(ctx, r * 0.32, -r * 0.16, Math.max(1, r * 0.1))
  ctx.fillStyle = '#ff8a24'
  ctx.beginPath()
  ctx.moveTo(-r * 0.05, r * 0.02)
  ctx.lineTo(r * 0.72, r * 0.12)
  ctx.lineTo(-r * 0.05, r * 0.2)
  ctx.closePath()
  ctx.fill()
  for (let k = 0; k < 5; k++) {
    const a = Math.PI * (0.25 + k * 0.125)
    coal(ctx, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5 - r * 0.02, Math.max(0.7, r * 0.055))
  }

  ctx.fillStyle = '#16171c'
  ctx.fillRect(-r * 0.82, -r * 0.98, r * 1.64, r * 0.2)
  ctx.fillRect(-r * 0.54, -r * 1.86, r * 1.08, r * 0.92)
  ctx.fillStyle = '#c42532'
  ctx.fillRect(-r * 0.54, -r * 1.18, r * 1.08, r * 0.2)
  ctx.fillStyle = '#3ea86a'
  ctx.beginPath()
  ctx.arc(r * 0.32, -r * 1.1, r * 0.1, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawSnowmanPart(ctx: Ctx, ball: Snowball): void {
  if (ball.hidden) return
  if (ball.decor === 'body') drawSnowmanBody(ctx, ball)
  drawBall(ctx, ball)
  if (ball.decor === 'head' && ball.popIn > 0.4) drawSnowmanHead(ctx, ball)
}

// MARK: Gifts & trees

function drawGiftShape(ctx: Ctx, style: number, hh: number): void {
  const look = GIFT_STYLES[style % GIFT_STYLES.length]
  const w = hh * 2 * look.widthK
  const lid = hh * 0.42
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0)
  g.addColorStop(0, look.box)
  g.addColorStop(1, look.shade)
  ctx.fillStyle = g
  ctx.fillRect(-w / 2, -hh + lid * 0.8, w, hh * 2 - lid * 0.8)
  ctx.fillStyle = look.box
  ctx.fillRect(-w / 2 - 1.4, -hh, w + 2.8, lid)
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  ctx.fillRect(-w / 2 - 1.4, -hh, w + 2.8, lid * 0.35)
  ctx.fillStyle = look.ribbon
  const band = Math.max(2, w * 0.17)
  ctx.fillRect(-band / 2, -hh, band, hh * 2)
  ctx.fillRect(-w / 2, hh * 0.1 - band / 2, w, band * 0.8)
  ctx.beginPath()
  ctx.ellipse(-hh * 0.42, -hh - hh * 0.2, hh * 0.42, hh * 0.24, -0.5, 0, Math.PI * 2)
  ctx.ellipse(hh * 0.42, -hh - hh * 0.2, hh * 0.42, hh * 0.24, 0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, -hh - hh * 0.08, hh * 0.18, 0, Math.PI * 2)
  ctx.fill()
}

export function giftOpacity(gift: Gift, opacity: SpriteOpacity): number {
  const look = GIFT_STYLES[gift.style % GIFT_STYLES.length]
  const cos = Math.cos(gift.rot)
  const sin = Math.sin(gift.rot)
  // Include the bow above the lid before rotating the bounds of the gift.
  const bowHeight = gift.halfH * 0.22
  const halfWidth = gift.halfH * look.widthK + 1.4
  const halfHeight = gift.halfH + bowHeight
  const x = gift.x + bowHeight * sin
  const y = gift.y - bowHeight * cos
  const dx = halfWidth * Math.abs(cos) + halfHeight * Math.abs(sin)
  const dy = halfWidth * Math.abs(sin) + halfHeight * Math.abs(cos)
  return opacity(x - dx, y - dy, x + dx, y + dy, gift.resting ? gift.pile : null)
}

function drawGifts(ctx: Ctx, engine: SnowEngine, opacity: SpriteOpacity): void {
  for (const gift of engine.gifts) {
    if (gift.hidden) continue
    const alpha = giftOpacity(gift, opacity) * (gift.fade >= 0 ? 1 - gift.fade : 1)
    if (alpha <= 0.01) continue
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(gift.x, gift.y)
    ctx.rotate(gift.rot)
    ctx.shadowColor = 'rgba(0,0,0,0.28)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 1
    drawGiftShape(ctx, gift.style, gift.halfH)
    ctx.restore()
  }
}

const TREE_LIGHTS: ReadonlyArray<readonly [number, number]> = [
  [-18, -14],
  [-6, -20],
  [9, -16],
  [19, -12],
  [-13, -34],
  [3, -38],
  [14, -31],
  [-8, -50],
  [8, -52],
  [0, -60]
]

function drawTree(ctx: Ctx, engine: SnowEngine, tree: Tree, palette: readonly string[]): void {
  if (tree.hidden) return
  ctx.save()
  ctx.translate(tree.x, tree.y)
  ctx.rotate(tree.rot + engine.treeWobble(tree))
  ctx.scale(tree.scale, tree.scale)
  ctx.fillStyle = '#6a3f22'
  ctx.fillRect(-4, -9, 8, 9)
  const tiers = [
    { w: 31, y0: -7, y1: -36 },
    { w: 25, y0: -26, y1: -53 },
    { w: 18, y0: -44, y1: -69 }
  ]
  for (const tier of tiers) {
    const g = ctx.createLinearGradient(-tier.w, 0, tier.w, 0)
    g.addColorStop(0, '#1f7a46')
    g.addColorStop(0.55, '#16613a')
    g.addColorStop(1, '#0d4428')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(0, tier.y1)
    ctx.lineTo(tier.w, tier.y0)
    ctx.lineTo(-tier.w, tier.y0)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(250,252,255,0.94)'
    ctx.beginPath()
    ctx.moveTo(-tier.w, tier.y0)
    const bumps = 5
    for (let k = 0; k < bumps; k++) {
      const x0 = -tier.w + (k * 2 * tier.w) / bumps
      const x1 = -tier.w + ((k + 1) * 2 * tier.w) / bumps
      ctx.quadraticCurveTo((x0 + x1) / 2, tier.y0 + 4, x1, tier.y0)
    }
    ctx.lineTo(tier.w * 0.82, tier.y0 - 3)
    ctx.lineTo(-tier.w * 0.82, tier.y0 - 3)
    ctx.closePath()
    ctx.fill()
  }
  TREE_LIGHTS.forEach(([lx, ly], index) => {
    const on = 0.5 + 0.5 * Math.sin(engine.t * 2.6 + index * 1.3 + tree.phase)
    const color = palette[index % palette.length]
    ctx.globalAlpha = 0.35 + 0.65 * on
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = 6 * on
    ctx.beginPath()
    ctx.arc(lx, ly, 1.9, 0, Math.PI * 2)
    ctx.fill()
  })
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0
  tree.gifts.forEach((style, index) => {
    const [sx, sy] = TREE_GIFT_SLOTS[index % TREE_GIFT_SLOTS.length]
    ctx.save()
    ctx.translate(sx, -sy)
    drawGiftShape(ctx, style, 4.6)
    ctx.restore()
  })
  ctx.restore()
}

function drawTreeStar(ctx: Ctx, engine: SnowEngine, tree: Tree): void {
  if (tree.hidden) return
  ctx.save()
  ctx.translate(tree.x, tree.y)
  ctx.rotate(tree.rot + engine.treeWobble(tree))
  ctx.scale(tree.scale, tree.scale)
  ctx.translate(0, -72)
  ctx.rotate(Math.sin(engine.t * 1.4 + tree.phase) * 0.08)
  ctx.globalAlpha = 1
  ctx.fillStyle = '#ffd34d'
  ctx.shadowColor = 'rgba(255,214,90,0.95)'
  ctx.shadowBlur = 10
  star(ctx, 0, 0, 6.4, 2.7)
  ctx.restore()
}

function star(ctx: Ctx, x: number, y: number, outer: number, inner: number): void {
  ctx.beginPath()
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? outer : inner
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    if (k === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
    else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
  }
  ctx.closePath()
  ctx.fill()
}

function heart(ctx: Ctx, x: number, y: number, size: number): void {
  const s = size / 16
  ctx.beginPath()
  ctx.moveTo(x, y + 5 * s)
  ctx.bezierCurveTo(x - 9 * s, y - 2 * s, x - 5 * s, y - 9 * s, x, y - 4 * s)
  ctx.bezierCurveTo(x + 5 * s, y - 9 * s, x + 9 * s, y - 2 * s, x, y + 5 * s)
  ctx.fill()
}

// MARK: Plows

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

function drawPlow(ctx: Ctx, engine: SnowEngine, sweeper: Sweeper): void {
  if (sweeper.alpha <= 0) return
  const livery = PLOW_LIVERIES[sweeper.livery % PLOW_LIVERIES.length]
  ctx.save()
  ctx.globalAlpha = sweeper.alpha
  ctx.translate(sweeper.x, sweeper.y)
  ctx.rotate(sweeper.rot)
  const k = sweeper.scale * sweeper.shrink
  ctx.scale(k, k)
  if (sweeper.waveW > 0) {
    const w = sweeper.waveW
    const h = sweeper.waveH
    const g = ctx.createLinearGradient(0, -h * 1.6, 0, 0)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(1, '#d6e3f2')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(-40, 0)
    ctx.quadraticCurveTo(-40 - w * 0.2, -h * 2.1, -40 - w * 0.55, -h * 1.1)
    ctx.quadraticCurveTo(-40 - w * 0.85, -h * 0.5, -40 - w, 0)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = livery.blade
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-36, -1)
  ctx.lineTo(-46, -1)
  ctx.quadraticCurveTo(-50, -12, -44, -24)
  ctx.lineTo(-36, -22)
  ctx.quadraticCurveTo(-40, -12, -36, -1)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#3b3f46'
  ctx.fillRect(-37, -14, 10, 4)
  ctx.fillStyle = livery.body
  roundRect(ctx, -29, -24, 56, 15, 4)
  ctx.fillStyle = livery.dark
  ctx.fillRect(-29, -13, 56, 4)
  ctx.fillStyle = livery.trim
  ctx.fillRect(-27, -20, 52, 2.2)
  ctx.fillStyle = livery.cab
  roundRect(ctx, -4, -44, 26, 21, 3)
  ctx.fillStyle = '#8fd0ff'
  roundRect(ctx, -1, -41, 11, 10, 2)
  roundRect(ctx, 12, -41, 7, 10, 2)
  ctx.fillStyle = 'rgba(255,255,255,0.5)'
  ctx.fillRect(0, -40, 3, 8)
  const flash = 0.5 + 0.5 * Math.sin(engine.t * 12)
  ctx.fillStyle = livery.beacon
  ctx.shadowColor = livery.beacon
  ctx.shadowBlur = 12 * flash
  ctx.globalAlpha = sweeper.alpha * (0.45 + 0.55 * flash)
  roundRect(ctx, 5, -49, 7, 5, 2)
  ctx.shadowBlur = 0
  ctx.globalAlpha = sweeper.alpha
  for (const wx of [-16, 15]) {
    ctx.fillStyle = '#1e2026'
    ctx.beginPath()
    ctx.arc(wx, -6, 6.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#9aa3ad'
    ctx.beginPath()
    ctx.arc(wx, -6, 2.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// MARK: Santa

function drawReindeer(ctx: Ctx, x: number, y: number, age: number, index: number, leader: boolean): void {
  const gallop = Math.sin(age * 12 + index * 0.9)
  ctx.save()
  ctx.translate(x, y + Math.sin(age * 12 + index) * 1.8)
  ctx.strokeStyle = '#5d3a22'
  ctx.lineWidth = 2.2
  ctx.lineCap = 'round'
  for (const [lx, phase] of [
    [-9, 0],
    [-5, 1.2],
    [7, 2.1],
    [11, 3.2]
  ] as const) {
    const a = Math.sin(age * 12 + index * 0.9 + phase) * 0.7
    ctx.beginPath()
    ctx.moveTo(lx, 3)
    ctx.lineTo(lx + Math.sin(a) * 9, 3 + Math.cos(a) * 9)
    ctx.stroke()
  }
  ctx.fillStyle = '#8b5a36'
  ctx.beginPath()
  ctx.ellipse(0, 0, 15, 7, -0.05 * gallop, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f2e6d8'
  ctx.beginPath()
  ctx.ellipse(-14, -2, 3, 2.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#8b5a36'
  ctx.beginPath()
  ctx.moveTo(10, -3)
  ctx.lineTo(17, -13)
  ctx.lineTo(21, -10)
  ctx.lineTo(15, 1)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(21, -14, 5.5, 3.6, 0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#c8a27a'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(19, -17)
  ctx.lineTo(16, -26)
  ctx.moveTo(17.5, -22)
  ctx.lineTo(12, -25)
  ctx.moveTo(21, -17)
  ctx.lineTo(24, -26)
  ctx.moveTo(22.5, -22)
  ctx.lineTo(27, -24)
  ctx.stroke()
  coal(ctx, 22, -15.5, 0.9)
  if (leader) {
    ctx.fillStyle = '#ff3030'
    ctx.shadowColor = '#ff4040'
    ctx.shadowBlur = 10
    ctx.beginPath()
    ctx.arc(26.5, -13, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
  }
  ctx.fillStyle = '#c4242f'
  ctx.fillRect(8, -5, 3, 9)
  ctx.restore()
}

function drawSleigh(ctx: Ctx, sleigh: Sleigh): void {
  ctx.save()
  ctx.translate(sleigh.x, sleigh.y)
  ctx.scale(sleigh.dir * sleigh.scale, sleigh.scale)
  const deer = [66, 110, 154, 198]
  ctx.strokeStyle = 'rgba(246,200,90,0.9)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  for (const [index, dx] of deer.entries()) {
    ctx.moveTo(30, -16)
    ctx.lineTo(dx + 8, -4 + Math.sin(sleigh.age * 12 + index) * 1.8)
  }
  ctx.stroke()
  deer.forEach((dx, index) => drawReindeer(ctx, dx, 0, sleigh.age, index, index === deer.length - 1))

  ctx.fillStyle = '#7a4a26'
  ctx.beginPath()
  ctx.ellipse(-26, -28, 14, 12, -0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.translate(-22, -40)
  drawGiftShape(ctx, 0, 5)
  ctx.restore()
  ctx.save()
  ctx.translate(-32, -40)
  drawGiftShape(ctx, 1, 4.5)
  ctx.restore()
  ctx.save()
  ctx.translate(-14, -38)
  drawGiftShape(ctx, 2, 4)
  ctx.restore()

  ctx.fillStyle = '#d42a2f'
  ctx.beginPath()
  ctx.arc(-6, -24, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f6cfac'
  ctx.beginPath()
  ctx.arc(-3, -38, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.ellipse(-1, -33, 6, 5.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#d42a2f'
  ctx.beginPath()
  ctx.moveTo(-9, -41)
  ctx.lineTo(4, -42)
  ctx.lineTo(-10, -53)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(-10, -43, 15, 3)
  ctx.beginPath()
  ctx.arc(-10, -53, 2.4, 0, Math.PI * 2)
  ctx.fill()
  const wave = Math.sin(sleigh.age * 6) * 0.5
  ctx.strokeStyle = '#d42a2f'
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-2, -28)
  ctx.lineTo(6 + Math.cos(-1.2 + wave) * 8, -32 + Math.sin(-1.2 + wave) * 8)
  ctx.stroke()

  const body = ctx.createLinearGradient(0, -34, 0, 0)
  body.addColorStop(0, '#e23a3f')
  body.addColorStop(1, '#9b1820')
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.moveTo(-44, -32)
  ctx.quadraticCurveTo(-48, -2, -32, -2)
  ctx.lineTo(26, -2)
  ctx.quadraticCurveTo(38, -4, 36, -18)
  ctx.quadraticCurveTo(32, -12, 22, -16)
  ctx.lineTo(-30, -16)
  ctx.quadraticCurveTo(-34, -26, -44, -32)
  ctx.fill()
  ctx.strokeStyle = '#f5c454'
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-46, 6)
  ctx.lineTo(34, 6)
  ctx.quadraticCurveTo(44, 6, 42, -2)
  ctx.moveTo(-26, -2)
  ctx.lineTo(-26, 6)
  ctx.moveTo(18, -2)
  ctx.lineTo(18, 6)
  ctx.stroke()
  ctx.restore()
}

// MARK: Lights

function drawStrand(ctx: Ctx, strand: Strand, t: number, twinkle: number): void {
  ctx.lineWidth = 1.6
  ctx.strokeStyle = '#173523'
  const wire = new Path2D()
  const startX = strand.x + strand.inset
  wire.moveTo(startX - strand.inset, strand.y + 1)
  wire.lineTo(startX, strand.y + 1)
  for (let i = 0; i < strand.swags; i++) {
    const sx = startX + i * strand.stepW
    wire.quadraticCurveTo(sx + strand.stepW / 2, strand.y + 1 + strand.sag * 2, sx + strand.stepW, strand.y + 1)
  }
  ctx.stroke(wire)
  ctx.lineWidth = 0.6
  ctx.strokeStyle = 'rgba(92,160,112,0.8)'
  ctx.stroke(wire)
  for (const bulb of strand.bulbs) {
    const wave = 0.5 + 0.5 * Math.sin(t * 2.4 + bulb.phase)
    const bright = clamp01(1 - twinkle * (1 - wave) * 0.85 + bulb.boost * 0.6)
    ctx.save()
    ctx.translate(bulb.x, bulb.y)
    ctx.rotate(bulb.angle)
    ctx.fillStyle = '#34443a'
    ctx.fillRect(-2, -1, 4, 4.5)
    const glow = ctx.createRadialGradient(0, 8, 0, 0, 8, 13 + bulb.boost * 6)
    glow.addColorStop(0, bulb.color)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.42 * bright
    ctx.fillStyle = glow
    ctx.fillRect(-20, -12, 40, 40)
    ctx.globalAlpha = 0.45 + 0.55 * bright
    ctx.fillStyle = bulb.color
    ctx.beginPath()
    ctx.ellipse(0, 8, 3.6, 5.2, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.8
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.ellipse(-1.2, 6.2, 1, 1.7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

// MARK: Particles

function drawParticle(ctx: Ctx, particle: Particle): void {
  const p = clamp01(particle.age / particle.life)
  const e = easeOut(p)
  const x = particle.x0 + particle.dx * e
  const y = particle.y0 + particle.dy * e + (particle.kind === 'dot' ? 36 * p * p : 0)
  ctx.globalAlpha = 1 - p
  ctx.fillStyle = particle.color
  switch (particle.kind) {
    case 'heart':
      heart(ctx, x, y, particle.size)
      break
    case 'star':
      star(ctx, x, y, particle.size / 2, particle.size / 4.5)
      break
    case 'spark':
      ctx.shadowColor = particle.color
      ctx.shadowBlur = 6
      ctx.beginPath()
      ctx.arc(x, y, particle.size, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
      break
    case 'ring':
      ctx.strokeStyle = particle.color
      ctx.lineWidth = 2.5 * (1 - p)
      ctx.beginPath()
      ctx.arc(x, y, particle.size + 46 * e, 0, Math.PI * 2)
      ctx.stroke()
      break
    default:
      ctx.beginPath()
      ctx.arc(x, y, particle.size, 0, Math.PI * 2)
      ctx.fill()
  }
}

function drawPrizes(ctx: Ctx, engine: SnowEngine): void {
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const prize of engine.prizes) {
    const p = clamp01(prize.age / PRIZE_LIFE)
    const pop = Math.min(1, p * 6)
    ctx.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
    ctx.font = `${Math.round(14 + 10 * easeOutBack(pop))}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
    ctx.fillText(PRIZES[prize.kind % PRIZES.length], prize.x, prize.y - 40 * easeOut(p))
  }
  ctx.globalAlpha = 1
}

// MARK: Frame

export function drawSnowScene(
  ctx: Ctx,
  engine: SnowEngine,
  opacity: SpriteOpacity,
  paintMasks: readonly Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>[]
): void {
  const settings = engine.settings
  const palette = LIGHT_PALETTES[settings.lightPalette] ?? LIGHT_PALETTES[0]
  const [titlebarStrand, ...panelStrands] = engine.strands
  const balls = [...engine.balls].sort((a, b) => b.y - a.y)
  const snowmanParts = new Set<Snowball>()
  for (const ball of balls) {
    if (ball.decor === 'none') continue
    snowmanParts.add(ball)
    if (ball.below) snowmanParts.add(ball.below)
  }
  for (const strand of panelStrands) drawStrand(ctx, strand, engine.t, settings.twinkle)
  for (const tree of engine.trees) drawTree(ctx, engine, tree, palette)
  for (const pile of engine.piles.values()) drawPile(ctx, pile)
  if (engine.ground) drawPile(ctx, engine.ground)
  drawGlints(ctx, engine)
  drawGifts(ctx, engine, opacity)
  for (const ball of balls) if (!snowmanParts.has(ball)) drawBall(ctx, ball)
  for (const sweeper of engine.sweepers) if (!sweeper.ground) drawPlow(ctx, engine, sweeper)
  drawFlakes(ctx, engine, opacity)
  for (const particle of engine.particles) drawParticle(ctx, particle)
  ctx.globalAlpha = 1
  drawPrizes(ctx, engine)
  for (const { left, top, right, bottom } of paintMasks) {
    ctx.clearRect(left, top, right - left, bottom - top)
  }
  // The composer now reaches the floor. Keep the ground plow intact as it passes the hint.
  for (const sweeper of engine.sweepers) if (sweeper.ground) drawPlow(ctx, engine, sweeper)
  // The star rises above the foliage, so content masks must not crop it.
  for (const tree of engine.trees) drawTreeStar(ctx, engine, tree)
  // Paint the whole snowman, including its plain base ball, in front of the content.
  for (const ball of balls) if (snowmanParts.has(ball)) drawSnowmanPart(ctx, ball)
  // Let the titlebar strand cross the sidebar controls without clipping its bulbs or wire.
  if (titlebarStrand) drawStrand(ctx, titlebarStrand, engine.t, settings.twinkle)
  // Santa is the topmost sprite, including over the titlebar lights and every panel.
  ctx.globalAlpha = 1
  if (engine.sleigh) drawSleigh(ctx, engine.sleigh)
}
