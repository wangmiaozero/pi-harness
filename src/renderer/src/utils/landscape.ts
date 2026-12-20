import { shallowRef } from 'vue'
import { z } from 'zod'

export const landscapeSkins = {
  'ming-yongle-sunset': {
    title: '大明·永乐',
    verse: '山河万里',
    second: '永乐风云',
    seal: '朱棣'
  }
}
export function landscapeFor(id?: string) {
  return id && Object.hasOwn(landscapeSkins, id)
    ? landscapeSkins[id as keyof typeof landscapeSkins]
    : undefined
}
export const ranges = {
  rider: [0, 100, 100],
  position: [0, 25, 0],
  mapSize: [45, 140, 100],
  mapOpacity: [0, 100, 92],
  brightness: [70, 125, 100],
  saturation: [0, 150, 100],
  reading: [65, 100, 82],
  size: [55, 140, 100],
  opacity: [0, 100, 100],
  x: [-5, 15, 0],
  y: [-4, 20, 0]
} as const
export const ornaments = [
  'map',
  'sky',
  'dragons',
  'banner',
  'clouds',
  'waves',
  'plum',
  'title',
  'verse'
] as const
export const motions = ['sun', 'mist', 'shimmer', 'dust', 'banner'] as const
const options = z.object({
  title: z.string().max(10),
  verse: z.string().max(8),
  second: z.string().max(8),
  seal: z.string().max(4),
  ink: z.string().regex(/^#[0-9a-f]{6}$/i),
  hidden: z.array(z.enum(ornaments)).max(ornaments.length),
  stopped: z.array(z.enum(motions)).max(motions.length),
  values: z.partialRecord(
    z.enum(Object.keys(ranges) as (keyof typeof ranges)[]),
    z.number().int().min(-5).max(150)
  )
})
export type LandscapeOptions = z.infer<typeof options>
const cache = shallowRef<Record<string, LandscapeOptions>>({})
const key = (id: string, preset: string) => 'scene-landscape:' + id + ':' + preset

export function landscapeOptions(
  id: string,
  preset: string,
  reset = false
): LandscapeOptions | undefined {
  const words = landscapeFor(id)
  if (!words) return
  const slot = key(id, preset)
  if (!reset) {
    if (cache.value[slot]) return cache.value[slot]
    try {
      const saved = options.safeParse(JSON.parse(localStorage.getItem(slot) ?? 'null'))
      if (saved.success) return saved.data
    } catch {
      /* Invalid or unavailable local storage uses the preset. */
    }
  }
  const quiet = preset === 'quiet'
  return {
    ...words,
    ink: '#201408',
    hidden: [],
    stopped: quiet ? [...motions] : [],
    values: quiet
      ? { saturation: 50, reading: 97, mapOpacity: 65, rider: 78 }
      : preset === 'storm'
        ? { saturation: 128, brightness: 91 }
        : {}
  }
}
export function saveLandscape(id: string, preset: string, value: LandscapeOptions) {
  const slot = key(id, preset)
  const checked = options.parse(value)
  cache.value = { ...cache.value, [slot]: checked }
  try {
    localStorage.setItem(slot, JSON.stringify(checked))
  } catch {
    /* Retain in memory when storage is unavailable. */
  }
}
export function landscapeStyle(p: LandscapeOptions) {
  const style: Record<string, string> = { '--art-ink': p.ink }
  for (const k of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max, initial] = ranges[k]
    style['--art-' + k] = String(Math.min(max, Math.max(min, p.values[k] ?? initial)) / 100)
  }
  for (const k of p.hidden) style['--show-' + k] = 'none'
  for (const k of p.stopped) style['--motion-' + k] = 'none'
  return style
}
