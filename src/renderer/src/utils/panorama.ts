import { shallowRef, type ComputedRef, type InjectionKey } from 'vue'
import { z } from 'zod'
import type { ThemeScene } from '@shared/market/theme-scene'

export const panoramaMotion: InjectionKey<ComputedRef<{ enabled: boolean; focused: boolean }>> =
  Symbol('panoramaMotion')

export type Panorama = NonNullable<ThemeScene['panorama']>
export const decorations = [
  'train',
  'bell',
  'branches',
  'flowers',
  'bike',
  'birds',
  'clouds',
  'glow',
  'leaves',
  'petals',
  'title',
  'subtitle'
] as const
export const movement = [
  'train',
  'bell',
  'branches',
  'flowers',
  'clouds',
  'water',
  'shimmer',
  'rain'
] as const
export const sliders = {
  position: [-12, 10, 0],
  flowers: [50, 135, 100],
  brightness: [65, 125, 100],
  saturation: [0, 150, 100],
  reading: [55, 100, 71],
  glass: [65, 100, 86],
  interval: [90, 180, 120],
  train: [50, 180, 100],
  speed: [50, 160, 100],
  count: [0, 12, 6],
  size: [60, 140, 100],
  opacity: [0, 100, 100],
  x: [-3, 30, 0],
  y: [-3, 25, 0]
} as const
export const posterLayers = [
  'left',
  'right',
  'coupe',
  'lights',
  'reflection',
  'palms',
  'tower',
  'skyline',
  'hotel',
  'sign',
  'sun',
  'boat',
  'air',
  'birds',
  'clouds',
  'glow',
  'title',
  'subtitle',
  'stars',
  'map'
] as const
export const posterMotion = [
  'palms',
  'lights',
  'sign',
  'boat',
  'air',
  'birds',
  'clouds',
  'water',
  'shimmer',
  'rain',
  'petals'
] as const
export const posterRanges = {
  brightness: sliders.brightness,
  saturation: sliders.saturation,
  reading: sliders.reading,
  glass: sliders.glass,
  blur: [0, 18, 8],
  speed: sliders.speed,
  count: sliders.count,
  wind: [20, 200, 100],
  windX: [-100, 100, 60],
  petalsSize: [40, 180, 100],
  petalsOpacity: sliders.opacity,
  backdropOpacity: sliders.opacity,
  mapX: [0, 84, 2],
  mapY: [0, 70, 5],
  mapSize: sliders.size,
  mapOpacity: sliders.opacity,
  castX: [-40, 20, 0],
  castY: [-20, 25, 0],
  castOpacity: [0, 100, 100],
  castLight: [55, 150, 100],
  coupe: [55, 150, 100],
  carX: [-50, 25, 0],
  carY: [-20, 20, 0],
  paint: [-180, 180, 0],
  lights: [0, 150, 95],
  sun: [40, 160, 100],
  sunX: [-40, 35, 0],
  sunY: [-40, 5, 0],
  sunLight: [25, 150, 100],
  neon: [20, 150, 100],
  halo: [0, 160, 100],
  size: sliders.size,
  x: sliders.x,
  y: sliders.y,
  opacity: sliders.opacity
} as const
const ranges = { ...sliders, ...posterRanges }
const schema = z.object({
  title: z.string().max(32),
  subtitle: z.string().max(64),
  ink: z.string().regex(/^#[0-9a-f]{6}$/i),
  sign: z.string().max(32).optional(),
  neonColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  stroke: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  reverse: z.boolean(),
  hidden: z.array(z.enum([...decorations, ...posterLayers])).max(32),
  paused: z.array(z.enum([...movement, ...posterMotion])).max(24),
  values: z.partialRecord(z.enum(Object.keys(ranges) as (keyof typeof ranges)[]), z.number().int())
})
export type Options = z.infer<typeof schema>
const revision = shallowRef(0)
const memory = new Map<string, Options>()
const key = (pack: string, preset: string) => 'panorama:' + pack + ':' + preset

export function resetPanorama(pack: string, preset: string, value?: Options) {
  const slot = key(pack, preset)
  if (value) memory.set(slot, schema.parse(value))
  else memory.delete(slot)
  try {
    if (value) localStorage.setItem(slot, JSON.stringify(value))
    else localStorage.removeItem(slot)
  } catch {
    /* In private mode keep edits for this session. */
  }
  revision.value++
}

export function panoramaOptions(pack: string, preset: string, config: Panorama) {
  void revision.value
  const slot = key(pack, preset)
  let saved = memory.get(slot)
  if (!saved) {
    try {
      saved = schema.safeParse(JSON.parse(localStorage.getItem(slot) ?? 'null')).data
    } catch {
      /* Use defaults. */
    }
  }
  const quiet = preset === 'quiet'
  const poster = config.layout === 'poster'
  const options: Options =
    saved ??
    (poster
      ? {
          ...config,
          ink: '#ffffff',
          stroke: '#180d23',
          neonColor: '#ff1498',
          reverse: false,
          hidden: quiet
            ? posterLayers.filter((k) => k !== 'skyline')
            : [
                'stars',
                'map',
                ...(['night', 'rain', 'beach', 'gold'].includes(preset) ? ['sun' as const] : []),
                ...(['gold', 'rain'].includes(preset) ? ['boat' as const] : [])
              ],
          paused: quiet ? [...posterMotion] : [],
          values: quiet ? { saturation: 38, reading: 97, glass: 98, count: 0 } : { reading: 84 }
        }
      : {
          ...config,
          ink: '#ffffff',
          reverse: false,
          hidden: quiet ? ['leaves', 'petals', 'birds', 'branches', 'glow'] : [],
          paused: quiet ? [...movement] : [],
          values: quiet ? { saturation: 52, reading: 96, glass: 97 } : {}
        })
  const values = {} as Record<keyof typeof ranges, number>
  for (const k of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max, initial] = ranges[k]
    values[k] = Math.max(min, Math.min(max, options.values[k] ?? initial))
  }
  return { ...options, values }
}
export function panoramaStyle(p: Options) {
  const style: Record<string, string> = { '--pan-ink': p.ink }
  for (const [k, v] of Object.entries(p.values)) style['--pan-' + k] = String(v / 100)
  for (const k of p.hidden) style['--pan-show-' + k] = 'none'
  for (const k of p.paused) style['--pan-motion-' + k] = 'none'
  if (p.values.brightness !== 100 || p.values.saturation !== 100)
    style['--pan-filter'] = 'brightness(var(--pan-brightness)) saturate(var(--pan-saturation))'
  return style
}
