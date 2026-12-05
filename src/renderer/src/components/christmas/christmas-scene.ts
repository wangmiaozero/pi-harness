/** Deterministic geometry for the snowflakes and title bar lights. */

export function seededRandom(seed: number): () => number {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round = (value: number) => Math.round(value * 10) / 10

export interface Snowflake {
  left: number
  size: number
  duration: number
  delay: number
  drift: number
  opacity: number
  crystal: boolean
}

export function snowflakes(count: number, seed: number, front = false): Snowflake[] {
  const random = seededRandom(seed)
  return Array.from({ length: count }, (_, index) => {
    const crystal = !front && index % 6 === 0
    const depth = random()
    return {
      left: round(random() * 100),
      size: round(crystal ? 14 + depth * 12 : front ? 3 + depth * 4 : 2 + depth * 5),
      duration: round(crystal ? 22 + random() * 14 : front ? 9 + random() * 7 : 12 + (1 - depth) * 14),
      delay: round(-random() * 30),
      drift: round((random() - 0.5) * (front ? 160 : 120)),
      opacity: round(crystal ? 0.55 + depth * 0.35 : front ? 0.35 + depth * 0.3 : 0.45 + depth * 0.5),
      crystal
    }
  })
}

export interface GarlandBulb {
  x: number
  y: number
  color: number
  delay: number
}

/** One repeating span of the string of lights hung under the title bar. */
export const GARLAND_UNIT_WIDTH = 132
export const GARLAND_WIRE = `M0 4Q${GARLAND_UNIT_WIDTH / 2} 20 ${GARLAND_UNIT_WIDTH} 4`
export function garlandBulbs(unit: number): GarlandBulb[] {
  return [0.18, 0.5, 0.82].map((t, index) => {
    const x = GARLAND_UNIT_WIDTH * t
    const y = 4 + 32 * t * (1 - t)
    return { x: round(x), y: round(y), color: (unit * 3 + index) % 5, delay: round((unit * 3 + index) * 0.12) }
  })
}
