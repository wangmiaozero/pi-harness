import { reactive, watch } from 'vue'
import { z } from 'zod'
import type { WindowWeather } from '@shared/market/theme-scene'
export type River = NonNullable<WindowWeather['river']>
export const flags = [
  'boat',
  'reflection',
  'lamp',
  'lantern',
  'paper',
  'sway',
  'willow',
  'petals',
  'rings',
  'flow',
  'drips',
  'float',
  'travel',
  'low',
  'lattice',
  'bamboo',
  'clock',
  'magnolia',
  'hills',
  'cloud',
  'signature',
  'wake',
  'show',
  'quiet'
] as const
export const ranges = [
  'x',
  'y',
  'speed',
  'density',
  'fog',
  'opacity',
  'rain',
  'veil',
  'papergrain',
  'lampstrength',
  'drift',
  'background'
] as const
const percent = z.number().min(0).max(100)
const schema = z.object({
  ...(Object.fromEntries(flags.map((k) => [k, z.boolean()])) as Record<
    (typeof flags)[number],
    z.ZodBoolean
  >),
  ...(Object.fromEntries(ranges.map((k) => [k, percent])) as Record<
    (typeof ranges)[number],
    z.ZodNumber
  >),
  daily: z.boolean(),
  vertical: z.boolean(),
  poem: z.number().int().min(-2).max(47),
  seal: z.string().max(6),
  author: z.string().max(32),
  work: z.string().max(32),
  custom: z.string().max(128),
  size: percent,
  line: percent,
  spacing: percent,
  alpha: percent,
  shift: percent,
  ink: z.string().regex(/^#[a-f0-9]{6}$/i),
  font: z.enum(['KaiTi', 'serif', 'sans-serif'])
})
function defaults() {
  return schema.parse({
    ...Object.fromEntries(flags.map((k) => [k, true])),
    low: false,
    quiet: false,
    background: 100,
    clock: false,
    travel: false,
    x: 96,
    y: 45,
    speed: 40,
    density: 60,
    fog: 45,
    opacity: 93,
    rain: 75,
    veil: 0,
    papergrain: 40,
    lampstrength: 75,
    drift: 54,
    daily: false,
    vertical: false,
    poem: -2,
    seal: '',
    author: '',
    work: '',
    custom: '',
    size: 50,
    line: 45,
    spacing: 35,
    alpha: 100,
    shift: 0,
    ink: '#141f1c',
    font: 'KaiTi'
  })
}
type Options = z.infer<typeof schema>
const cache = new Map<string, Options>()
export function riverOptions(pack: string) {
  const existing = cache.get(pack)
  if (existing) return existing
  const key = 'river:' + pack
  let data = defaults()
  try {
    const saved = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    if (saved.success) data = saved.data
  } catch {
    /* storage unavailable */
  }
  const o = reactive(data)
  cache.set(pack, o)
  return o
}
export function persistRiver(pack: string) {
  const o = riverOptions(pack)
  return watch(
    o,
    () => {
      try {
        localStorage.setItem('river:' + pack, JSON.stringify(o))
      } catch {
        /* session only */
      }
    },
    { flush: 'sync' }
  )
}
export function resetRiver(pack: string) {
  Object.assign(riverOptions(pack), defaults())
}
