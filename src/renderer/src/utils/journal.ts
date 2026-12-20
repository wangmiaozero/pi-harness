import { shallowRef } from 'vue'
import { z } from 'zod'
import type { ThemeScene } from '@shared/market/theme-scene'
export type Journal = NonNullable<ThemeScene['journal']>
export const layers = [
  'title',
  'seal',
  'motto',
  'verse',
  'author',
  'sun',
  'falls',
  'clouds',
  'boat',
  'village',
  'pine',
  'plum',
  'map'
] as const
export const effects = [
  'clouds',
  'falls',
  'boat',
  'birds',
  'pine',
  'petals',
  'snow',
  'rain',
  'shimmer',
  'sun',
  'wash'
] as const
export const scrollLayers = [
  'mountains',
  'lantern',
  'inn',
  'wine',
  'frame',
  'silver',
  'motif'
] as const
export const scrollEffects = ['lantern', 'cloak', 'ribbons', 'flash', 'dust', 'sand'] as const
const allLayers = [...layers, ...scrollLayers] as const
const allEffects = [...effects, ...scrollEffects] as const
export const scrollRanges = {
  moonSize: [55, 150, 100],
  moonLight: [60, 130, 115],
  moonOpacity: [0, 100, 100],
  moonX: [0, 70, 11],
  moonY: [-10, 45, 0],
  branchSize: [50, 140, 100],
  leafSize: [50, 180, 100],
  leafOpacity: [0, 100, 95],
  wind: [-20, 20, 7]
} as const
export const ranges = {
  x: [-6, 24, 0],
  y: [0, 20, 0],
  opacity: [0, 100, 100],
  brightness: [65, 125, 100],
  saturation: [0, 150, 90],
  background: [15, 100, 90],
  reading: [50, 100, 79],
  mapSize: [50, 150, 100],
  mapOpacity: [0, 100, 14],
  mapX: [0, 70, 5],
  mapY: [0, 75, 23],
  speed: [50, 170, 100],
  cloudSpeed: [50, 180, 100],
  boatSpeed: [50, 170, 100],
  interval: [45, 180, 65],
  count: [0, 24, 8],
  fallSpeed: [40, 160, 100],
  size: [60, 135, 100],
  inkOpacity: [0, 100, 100],
  textX: [0, 20, 3],
  textY: [0, 35, 4],
  verseX: [0, 45, 4],
  verseY: [0, 45, 7],
  seconds: [5, 600, 60]
} as const
export const modes = ['classic', 'mist', 'wind', 'quiet', 'ink'] as const
export const rotation = ['fixed', 'launch', 'daily', 'timer', 'random', 'custom'] as const
export const fields = { title: 12, motto: 32, seal: 6, text: 90, author: 24, work: 32 } as const
const color = z.string().regex(/^#[a-f0-9]{6}$/i)
const limits = { ...ranges, ...scrollRanges }
const keys = Object.keys(limits) as (keyof typeof limits)[]
const schema = z.object({
  lantern: z.string().max(3).optional(),
  stamp: z.string().max(6).optional(),
  mode: z.enum(modes),
  rotation: z.enum(rotation),
  index: z.number().int().min(0).max(63),
  title: z.string().max(12),
  motto: z.string().max(32),
  seal: z.string().max(6),
  text: z.string().max(90),
  author: z.string().max(24),
  work: z.string().max(32),
  ink: color,
  petal: color,
  vertical: z.boolean(),
  serif: z.boolean(),
  visible: z.partialRecord(z.enum(allLayers), z.boolean()),
  motion: z.partialRecord(z.enum(allEffects), z.boolean()),
  values: z.partialRecord(z.enum(keys), z.number().int())
})
export type Preferences = z.infer<typeof schema>
const revision = shallowRef(0)
const cache = new Map<string, Preferences>()
export function saveJournal(pack: string, options?: Preferences) {
  const key = 'journal:' + pack
  if (options) cache.set(key, schema.parse(options))
  else cache.delete(key)
  try {
    if (options) localStorage.setItem(key, JSON.stringify(cache.get(key)))
    else localStorage.removeItem(key)
  } catch {
    /* retain in memory when storage is unavailable */
  }
  revision.value++
}
export function journalOptions(pack: string, config: Journal, season: string) {
  void revision.value
  const key = 'journal:' + pack
  let saved = cache.get(key)
  if (!saved)
    try {
      saved = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null')).data
    } catch {
      /* use defaults */
    }
  const { title, seal, motto, stamp, lantern } = config
  const scroll = config.layout === 'scroll'
  const still = scroll && season === 'quiet'
  const prefs: Preferences = saved ?? {
    title,
    seal,
    motto,
    stamp,
    lantern,
    mode: 'classic',
    rotation: 'fixed',
    index: 0,
    text: '',
    author: '',
    work: '',
    ink: '#241e18',
    petal: scroll ? '#cb2717' : '#cc7272',
    vertical: true,
    serif: false,
    visible: {},
    motion: {},
    values: {}
  }
  const { mode } = prefs
  const values = {} as Record<keyof typeof limits, number>
  const defaults: Preferences['values'] = {
    quiet: { saturation: 46, reading: 96, background: 58 },
    mist: { saturation: 38, background: 82 },
    wind: { cloudSpeed: 135, background: 100 },
    ink: { saturation: 4, mapOpacity: 39 },
    classic: {}
  }[mode]

  if (scroll && mode === 'classic')
    Object.assign(defaults, {
      count: still ? 3 : 17,
      background: 100,
      saturation: still ? 45 : 100,
      reading: still ? 97 : 73,
      verseX: 2,
      verseY: 3,
      textY: 5
    })
  for (const k of keys) {
    const [min, max, initial] = limits[k]
    values[k] = Math.min(max, Math.max(min, prefs.values[k] ?? defaults[k] ?? initial))
  }
  const absent: string[] = scroll
    ? ((
        {
          desert: ['sun', 'boat', 'pine', 'falls', 'village', 'plum', 'clouds'],
          rain: ['sun', 'plum', 'falls', 'village'],
          bamboo: ['sun', 'plum', 'boat', 'falls', 'village'],
          snow: ['sun', 'plum', 'boat', 'falls', 'village']
        } as Record<string, string[]>
      )[season] ?? [])
    : []
  const show = (k: (typeof allLayers)[number]) =>
    prefs.visible[k] ??
    (!(Array.isArray(absent) && absent.includes(k)) &&
      k !== 'author' &&
      !(k === 'sun' && (mode === 'mist' || season === 'winter' || season === 'spring')))
  const run = (k: (typeof allEffects)[number]) => {
    if (scroll) {
      if (prefs.motion[k] !== undefined) return prefs.motion[k]
      if (mode === 'quiet' || still) return false
      if (k === 'flash') return false
      if (k === 'sand') return season === 'desert'
      if (k === 'snow') return season === 'snow'
      if (k === 'rain') return season === 'rain' || mode === 'mist'
      if (k === 'petals') return ['moon', 'bamboo'].includes(season)
      if (k === 'shimmer') return !['desert', 'snow', 'bamboo'].includes(season)
    }
    return (
      prefs.motion[k] ??
      (mode !== 'quiet' &&
        (k === 'rain'
          ? mode === 'mist' || season === 'spring'
          : k === 'snow'
            ? season === 'winter'
            : k === 'petals'
              ? season !== 'winter'
              : true))
    )
  }
  return { prefs, values, show, run, season, scroll }
}
export function journalStyle(p: ReturnType<typeof journalOptions>) {
  const style: Record<string, string> = { '--j-ink': p.prefs.ink, '--j-petal': p.prefs.petal }
  if (!p.scroll && p.prefs.title)
    style['--j-signature'] = JSON.stringify(
      p.prefs.title.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 6)
    )
  if (p.scroll) {
    style['--j-lantern'] = JSON.stringify((p.prefs.lantern ?? '').replace(/[^\p{L}\p{N}]/gu, ''))
    style['--j-stamp'] = JSON.stringify((p.prefs.stamp ?? '').replace(/[^\p{L}\p{N}]/gu, ''))
  }
  for (const k of p.scroll ? keys : (Object.keys(ranges) as (keyof typeof ranges)[]))
    style['--j-' + k] = String(p.values[k] / 100)
  for (const k of p.scroll ? allLayers : layers) if (!p.show(k)) style['--j-show-' + k] = 'none'
  for (const k of p.scroll ? allEffects : effects) if (!p.run(k)) style['--j-motion-' + k] = 'none'
  return style
}
const launch = Math.random()
export function verseNumber(p: Preferences, length: number, step: number, now: Date) {
  switch (p.rotation) {
    case 'launch':
      return Math.floor(launch * length)
    case 'daily':
      return (
        Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % length
      )
    case 'timer':
      return (p.index + step) % length
    case 'random':
      return step % length
    default:
      return p.index % length
  }
}
