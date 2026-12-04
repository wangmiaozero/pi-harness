import type { GiftOccasion } from '@shared/workspace/celebration-gift'

export type FireworkColor = readonly [number, number, number]

export interface FireworkLaunch {
  at: number
  x: number
  y: number
  large: boolean
  color: FireworkColor
}

export interface FireworkSpark {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
  color: FireworkColor
  /** Twinkle phase in radians; negative for sparks that fade without twinkling. */
  twinkle: number
}

export interface FireworksOptions {
  startDelay?: number
  onDone?: () => void
  random?: () => number
}

/** Moment the lid comes off, shared by the box animation and the first firework. */
export const GIFT_UNBOX_BURST_MS = 700

export const GIFT_FIREWORK_PALETTES: Record<GiftOccasion, readonly FireworkColor[]> = {
  birthday: [
    [255, 214, 128],
    [255, 132, 186],
    [190, 150, 255],
    [255, 170, 110],
    [255, 246, 228]
  ],
  christmas: [
    [255, 86, 86],
    [255, 212, 120],
    [118, 226, 148],
    [236, 248, 255],
    [255, 140, 120]
  ]
}

const LAUNCH_TIMES = [0, 280, 560, 860, 1180, 1520, 1900]
const LAUNCH_X = [0.5, 0.24, 0.76, 0.36, 0.64, 0.18, 0.82]
const GLITTER: FireworkColor = [255, 250, 236]
const ROCKET_SECONDS = 0.55
const MAX_SPARKS = 900
const MAX_SHOW_MS = 6_000

export function planFireworks(
  width: number,
  height: number,
  palette: readonly FireworkColor[],
  random: () => number = Math.random
): FireworkLaunch[] {
  return LAUNCH_TIMES.map((at, index) => ({
    at,
    x: width * (LAUNCH_X[index] + (random() - 0.5) * 0.08),
    y: height * (0.14 + random() * 0.26),
    large: index === 0 || index === LAUNCH_TIMES.length - 1 || random() < 0.5,
    color: palette[index % palette.length]
  }))
}

export function explode(
  launch: Pick<FireworkLaunch, 'x' | 'y' | 'large' | 'color'>,
  scale: number,
  random: () => number = Math.random
): FireworkSpark[] {
  const count = launch.large ? 76 : 46
  const speed = (launch.large ? 210 : 150) * scale
  const size = (launch.large ? 2.1 : 1.7) * Math.max(scale, 0.6)
  const sparks: FireworkSpark[] = []
  for (let index = 0; index < count; index++) {
    const angle = (index / count) * Math.PI * 2 + (random() - 0.5) * 0.18
    const velocity = speed * (0.55 + random() * 0.45)
    sparks.push({
      x: launch.x,
      y: launch.y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      age: 0,
      life: 1.05 + random() * 0.6,
      size,
      color: launch.color,
      twinkle: -1
    })
  }
  for (let index = 0; index < count / 4; index++) {
    const angle = random() * Math.PI * 2
    const velocity = speed * random() * 0.6
    sparks.push({
      x: launch.x,
      y: launch.y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      age: 0,
      life: 1.4 + random() * 0.5,
      size: size * 0.7,
      color: GLITTER,
      twinkle: random() * Math.PI * 2
    })
  }
  return sparks
}

export function stepSparks(sparks: FireworkSpark[], dt: number, gravity: number): FireworkSpark[] {
  const drag = Math.pow(0.32, dt)
  return sparks.filter((spark) => {
    spark.age += dt
    if (spark.age >= spark.life) return false
    spark.vx *= drag
    spark.vy = spark.vy * drag + gravity * dt
    spark.x += spark.vx * dt
    spark.y += spark.vy * dt
    return true
  })
}

function rgba([r, g, b]: FireworkColor, alpha: number) {
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`
}

/**
 * Plays one fireworks show on a transparent canvas and calls `onDone` once the
 * last spark fades. The returned function cancels the show without calling `onDone`.
 */
export function playFireworks(
  canvas: HTMLCanvasElement,
  palette: readonly FireworkColor[],
  { startDelay = 0, onDone, random = Math.random }: FireworksOptions = {}
): () => void {
  let finished = false
  let frame = 0
  const stop = () => {
    if (finished) return
    finished = true
    cancelAnimationFrame(frame)
  }
  const context = canvas.getContext('2d')
  const { width, height } = canvas.getBoundingClientRect()
  if (!context || width <= 0 || height <= 0) {
    queueMicrotask(() => {
      if (finished) return
      finished = true
      onDone?.()
    })
    return stop
  }

  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.lineCap = 'round'
  const scale = Math.min(width, height) / 320
  const gravity = 120 * scale
  const launches = planFireworks(width, height, palette, random)
  const rockets: Array<FireworkLaunch & { progress: number }> = []
  const startY = height + 6
  const rocketY = (rocket: { y: number; progress: number }) =>
    startY + (rocket.y - startY) * (1 - (1 - rocket.progress) ** 2)
  let sparks: FireworkSpark[] = []
  let next = 0
  const start = performance.now()
  let last = start

  const draw = (now: number) => {
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.05)
    last = now
    const elapsed = now - start
    while (next < launches.length && elapsed >= startDelay + launches[next].at) {
      rockets.push({ ...launches[next], progress: 0 })
      next++
    }

    // Fading the previous frame instead of clearing it leaves short trails behind each spark.
    context.globalCompositeOperation = 'destination-out'
    context.fillStyle = `rgba(0,0,0,${(1 - Math.pow(0.74, dt * 60)).toFixed(3)})`
    context.fillRect(0, 0, width, height)
    context.globalCompositeOperation = 'lighter'

    for (let index = rockets.length - 1; index >= 0; index--) {
      const rocket = rockets[index]
      const from = rocketY(rocket)
      rocket.progress = Math.min(rocket.progress + dt / ROCKET_SECONDS, 1)
      const to = rocketY(rocket)
      context.strokeStyle = rgba(rocket.color, 0.9)
      context.lineWidth = 1.6 * Math.max(scale, 0.6)
      context.beginPath()
      context.moveTo(rocket.x, from + 10 * scale)
      context.lineTo(rocket.x, to)
      context.stroke()
      if (rocket.progress >= 1) {
        rockets.splice(index, 1)
        if (sparks.length < MAX_SPARKS) sparks.push(...explode(rocket, scale, random))
      }
    }

    sparks = stepSparks(sparks, dt, gravity)
    for (const spark of sparks) {
      const fade = (1 - spark.age / spark.life) ** 1.5
      const alpha =
        spark.twinkle < 0
          ? fade
          : fade * (0.45 + 0.55 * Math.abs(Math.sin(spark.age * 18 + spark.twinkle)))
      context.strokeStyle = rgba(spark.color, alpha)
      context.lineWidth = spark.size * (1 - (0.5 * spark.age) / spark.life)
      context.beginPath()
      context.moveTo(spark.x - spark.vx * 0.035, spark.y - spark.vy * 0.035)
      context.lineTo(spark.x, spark.y)
      context.stroke()
    }

    const done = next >= launches.length && rockets.length === 0 && sparks.length === 0
    if (done || elapsed > startDelay + MAX_SHOW_MS) {
      context.globalCompositeOperation = 'source-over'
      context.clearRect(0, 0, width, height)
      finished = true
      onDone?.()
      return
    }
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
  return stop
}
