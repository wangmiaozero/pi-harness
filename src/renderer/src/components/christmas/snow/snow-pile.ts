/** A strip of snow resting on a horizontal edge, stored as a column height map (y grows downwards). */
export const COL_W = 3

export class SnowPile {
  minX: number
  topY: number
  width: number
  maxH: number
  h: number[]
  caps: number[]
  occ: boolean[]
  allowMoundGrowth = false
  dirty = false

  constructor(minX: number, topY: number, width: number, maxH: number) {
    this.minX = minX
    this.topY = topY
    this.width = width
    this.maxH = maxH
    const count = Math.max(1, Math.ceil(width / COL_W))
    this.h = new Array<number>(count).fill(0)
    this.occ = new Array<boolean>(count).fill(false)
    this.caps = SnowPile.makeCaps(count, maxH)
  }

  /** Columns taper at both ends so the snow looks rounded instead of cut off. */
  private static makeCaps(count: number, maxH: number): number[] {
    return Array.from({ length: count }, (_, i) => {
      const edgeDist = Math.min(i + 0.5, count - i - 0.5) * COL_W
      return maxH * Math.sqrt(Math.min(1, edgeDist / (maxH * 2.2)))
    })
  }

  get count(): number {
    return this.h.length
  }

  get total(): number {
    let sum = 0
    for (const value of this.h) sum += value
    return sum
  }

  col(x: number): number | null {
    const c = Math.floor((x - this.minX) / COL_W)
    return c >= 0 && c < this.count ? c : null
  }

  colX(c: number): number {
    return this.minX + (c + 0.5) * COL_W
  }

  /** Y of the snow top in column c. */
  surface(c: number): number {
    return this.topY - this.h[c]
  }

  updateMaxH(maxH: number): void {
    if (Math.abs(maxH - this.maxH) <= 0.2) return
    this.maxH = maxH
    this.caps = SnowPile.makeCaps(this.count, maxH)
    for (let i = 0; i < this.count; i++) {
      if (this.h[i] > this.caps[i]) {
        this.h[i] = this.caps[i]
        this.dirty = true
      }
    }
  }

  add(c: number, amount: number): void {
    const spread: Array<[number, number]> = [
      [0, 1],
      [-1, 0.75],
      [1, 0.75],
      [-2, 0.45],
      [2, 0.45],
      [-3, 0.2],
      [3, 0.2]
    ]
    for (const [offset, weight] of spread) {
      const i = c + offset
      if (i < 0 || i >= this.count || this.occ[i]) continue
      const next = this.h[i] + amount * weight
      if (this.allowMoundGrowth && next >= this.caps[i] * 0.94) {
        const wave = 0.72 + 0.28 * Math.sin(i * 0.045)
        const ceiling = this.maxH * (1.2 + 0.3 * wave)
        const edgeDist = Math.min(i + 0.5, this.count - i - 0.5) * COL_W
        const maxCap = ceiling * Math.sqrt(Math.min(1, edgeDist / (ceiling * 1.8)))
        if (this.caps[i] < maxCap) this.caps[i] = Math.min(maxCap, this.caps[i] + amount * weight * 0.35)
      }
      this.h[i] = Math.min(this.caps[i], next)
    }
    this.dirty = true
  }

  copySnow(from: SnowPile): void {
    for (let i = 0; i < this.count; i++) {
      const c = from.col(this.colX(i))
      if (c !== null) this.h[i] = Math.min(this.caps[i], from.h[c])
    }
    this.dirty = true
  }

  /** Lets snow slump sideways where the slope is too steep. Returns whether anything moved. */
  relax(): boolean {
    let moved = false
    for (let i = 0; i < this.count - 1; i++) {
      if (this.occ[i] || this.occ[i + 1]) continue
      const d = this.h[i] - this.h[i + 1]
      if (Math.abs(d) <= 1) continue
      const m = (Math.abs(d) - 1) * 0.3 * Math.sign(d)
      this.h[i] = Math.max(0, Math.min(this.caps[i], this.h[i] - m))
      this.h[i + 1] = Math.max(0, Math.min(this.caps[i + 1], this.h[i + 1] + m))
      if (Math.abs(m) > 0.02) moved = true
    }
    return moved
  }

  /** Average fill (0..1) of the visible columns. */
  fullness(): number {
    let sum = 0
    let n = 0
    for (let i = 0; i < this.count; i++) {
      if (this.occ[i] || this.caps[i] <= 1) continue
      sum += this.h[i] / this.caps[i]
      n += 1
    }
    return n > 0 ? sum / n : 0
  }

  hasSnow(threshold = 0.4): boolean {
    return this.h.some((value) => value > threshold)
  }

  clear(): void {
    this.h.fill(0)
    this.dirty = true
  }
}
