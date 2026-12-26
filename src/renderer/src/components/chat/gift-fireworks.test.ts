// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  explode,
  GIFT_FIREWORK_PALETTES,
  planFireworks,
  playFireworks,
  stepSparks
} from './gift-fireworks'

const palette = GIFT_FIREWORK_PALETTES.birthday

function fakeCanvas(context: Partial<CanvasRenderingContext2D> | null, width = 640, height = 400) {
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    getBoundingClientRect: () => ({ width, height })
  } as unknown as HTMLCanvasElement
}

function fakeContext() {
  return {
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn()
  }
}

function frameQueue() {
  const callbacks = new Map<number, FrameRequestCallback>()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => callbacks.delete(handle))
  vi.spyOn(performance, 'now').mockReturnValue(0)
  return {
    get pending() {
      return callbacks.size
    },
    run(time: number) {
      const queued = [...callbacks.values()]
      callbacks.clear()
      for (const callback of queued) callback(time)
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('gift fireworks', () => {
  it('plans staggered launches across the upper part of the scene', () => {
    const launches = planFireworks(600, 400, palette)
    expect(launches).toHaveLength(7)
    expect(launches.map(({ at }) => at)).toEqual([...launches.map(({ at }) => at)].sort((a, b) => a - b))
    for (const launch of launches) {
      expect(launch.x).toBeGreaterThan(0)
      expect(launch.x).toBeLessThan(600)
      expect(launch.y).toBeGreaterThanOrEqual(400 * 0.14)
      expect(launch.y).toBeLessThanOrEqual(400 * 0.4)
      expect(palette).toContain(launch.color)
    }
    expect(launches[0].large).toBe(true)
    expect(launches.at(-1)?.large).toBe(true)
  })

  it('bursts into colored sparks plus twinkling glitter that fall and fade', () => {
    const sparks = explode({ x: 120, y: 80, large: true, color: palette[1] }, 1, () => 0.5)
    expect(sparks).toHaveLength(76 + 19)
    expect(sparks.every(({ x, y, age }) => x === 120 && y === 80 && age === 0)).toBe(true)
    expect(sparks.filter(({ twinkle }) => twinkle >= 0)).toHaveLength(19)

    const [spark] = sparks
    const vy = spark.vy
    const [moved] = stepSparks([spark], 0.1, 100)
    expect(moved.vy).toBeGreaterThan(vy * Math.pow(0.32, 0.1))
    expect(stepSparks([{ ...spark, age: spark.life - 0.01 }], 0.05, 100)).toEqual([])
  })

  it('plays the whole show, clears the canvas and reports completion once', () => {
    const frames = frameQueue()
    const context = fakeContext()
    const onDone = vi.fn()
    playFireworks(fakeCanvas(context), palette, { startDelay: 700, onDone })

    let time = 0
    while (frames.pending > 0 && time < 10_000) frames.run((time += 16))

    expect(onDone).toHaveBeenCalledTimes(1)
    expect(time).toBeLessThan(700 + 6_000)
    expect(context.stroke).toHaveBeenCalled()
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 640, 400)
  })

  it('stops without reporting completion when cancelled', () => {
    const frames = frameQueue()
    const onDone = vi.fn()
    const stop = playFireworks(fakeCanvas(fakeContext()), palette, { onDone })
    frames.run(16)
    stop()
    expect(frames.pending).toBe(0)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('finishes right away when the canvas cannot draw', async () => {
    const onDone = vi.fn()
    playFireworks(fakeCanvas(null), palette, { onDone })
    expect(onDone).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
