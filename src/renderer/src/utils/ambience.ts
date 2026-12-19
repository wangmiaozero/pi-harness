import {
  shallowRef,
  computed,
  reactive,
  ref,
  watch,
  onBeforeUnmount,
  provide,
  type InjectionKey,
  type ComputedRef
} from 'vue'
import { z } from 'zod'
import type { ThemeScene } from '@shared/market/theme-scene'
import { persistRiver, resetRiver, riverOptions } from './river'
import { AmbientMixer } from './ambient-audio'

const percent = z.number().min(0).max(100)
const flag = z.boolean()
const schema = z.object({
  interval: z.number().min(30).max(71).default(71),
  volume: percent,
  muted: flag,
  auto: flag,
  background: flag,
  fade: z.number().min(0.1).max(5),
  mode: z.enum(['full', 'compact', 'icon', 'hidden']),
  left: flag,
  link: flag,
  levels: z.record(z.string(), percent),
  hidden: z.array(z.string()).max(8).default([]),
  offset: z.number().min(-12).max(1).default(0),
  vertical: z.number().min(-1).max(6).default(0),
  silent: z.array(z.string()),
  source: z.string(),
  weather: z.enum(['spring', 'light', 'medium', 'heavy', 'storm']),
  density: percent,
  speed: percent,
  length: percent,
  wind: percent,
  brightness: percent,
  saturation: percent,
  glass: percent,
  blur: percent,
  glow: percent,
  warmth: percent.default(60),
  rainOpacity: percent.default(100),
  beads: flag,
  trails: flag,
  mist: flag,
  leaves: flag,
  steam: flag,
  flame: flag,
  flash: flag,
  still: flag,
  focus: flag,
  title: flag,
  font: z.enum(['serif', 'sans-serif', 'monospace', 'KaiTi']).default('KaiTi'),
  fontSize: z.number().min(18).max(58).default(48),
  color: z
    .string()
    .regex(/^#[a-f0-9]{6}$/i)
    .default('#fff6e8'),
  ink: percent.default(100),
  position: percent.default(15),
  clock: flag.default(false),
  opacity: percent.default(100),
  quiet: flag.default(false),
  heading: z.string().max(32),
  subtitle: z.string().max(64)
})
type Options = z.infer<typeof schema>
type Scene = { packId: string; scene: ThemeScene }
function defaults(scene: ThemeScene): Options {
  const tracks = scene.audio?.tracks ?? []
  return {
    interval: tracks.find((t) => t.interval)?.interval ?? 71,
    volume: 30,
    muted: false,
    auto: false,
    background: true,
    fade: 1.2,
    mode: 'full',
    left: false,
    link: false,
    levels: Object.fromEntries(tracks.map((t) => [t.id, t.gain])),
    hidden: [],
    offset: 0,
    vertical: 0,
    silent: [],
    source: tracks.find((t) => t.gain)?.id ?? tracks[0]?.id ?? '',
    weather: 'medium',
    density: 55,
    speed: 50,
    length: 50,
    wind: 58,
    brightness: 55,
    saturation: 50,
    glass: 76,
    blur: 48,
    glow: 65,
    warmth: 60,
    rainOpacity: 100,
    beads: true,
    trails: true,
    mist: true,
    leaves: true,
    steam: true,
    flame: true,
    flash: false,
    still: false,
    focus: false,
    title: true,
    font: 'KaiTi',
    fontSize: 48,
    color: '#fff6e8',
    ink: 100,
    position: 15,
    clock: false,
    opacity: 100,
    quiet: false,
    heading: '',
    subtitle: ''
  }
}
const cache = new Map<string, Options>()
export function preferences(pack: string, scene: ThemeScene) {
  const cached = cache.get(pack)
  if (cached) return cached
  let value = defaults(scene)
  try {
    const saved = schema.safeParse(JSON.parse(localStorage.getItem('ambience:' + pack) ?? 'null'))
    if (
      saved.success &&
      (!scene.audio || scene.audio.tracks.some((t) => t.id === saved.data.source))
    )
      value = saved.data
  } catch {
    /* storage unavailable */
  }
  const options = reactive(value)
  cache.set(pack, options)
  return options
}
export function resetAmbience(pack: string, scene: ThemeScene) {
  if (scene.weather?.river) resetRiver(pack)
  Object.assign(preferences(pack, scene), defaults(scene))
}
export function selectAmbientPreset(pack: string, scene: ThemeScene, preset: string) {
  const index = scene.weather?.river?.presets?.[preset]?.mix
  const mix = index === undefined ? undefined : scene.audio?.mixes?.[index]?.levels
  if (!mix) return
  const o = preferences(pack, scene)
  if (o.link) applyMix(o, mix)
}
function applyMix(o: Options, mix: Record<string, number>) {
  const main = Object.keys(mix).find((k) => mix[k] && Object.hasOwn(o.levels, k))
  if (!main) return
  for (const key of Object.keys(o.levels)) o.levels[key] = mix[key] ?? 0
  o.source = main
}
function player({ packId, scene }: Scene) {
  const o = preferences(packId, scene)
  const audio = scene.audio
  const requested = ref(!!audio && o.auto)
  const status = ref<'paused' | 'playing' | 'loading' | 'error'>('paused')
  const custom = shallowRef<File>()
  const customGain = ref(25)
  const minutes = ref(0)
  const visible = ref(!document.hidden)

  let mixer: AmbientMixer | undefined
  let timer: number | undefined
  function select(id: string) {
    o.levels[o.source] = 0
    o.source = id
    o.levels[id] = 60
    o.silent = o.silent.filter((x) => x !== id)
  }
  function visibility() {
    visible.value = !document.hidden
  }
  function quit() {
    mixer?.close()
    mixer = undefined
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', quit)
  const stops = [
    ...(scene.weather?.river ? [persistRiver(packId)] : []),
    watch(o, () => {
      try {
        localStorage.setItem('ambience:' + packId, JSON.stringify(o))
      } catch {
        /* session only */
      }
    }),
    watch(
      () => [o.weather, o.link],
      () => {
        const t = audio?.tracks.find((t) => t.weather === o.weather)
        if (o.link && o.weather === 'spring' && scene.weather?.river?.presets?.spring)
          selectAmbientPreset(packId, scene, 'spring')
        else if (o.link && t) select(t.id)
      }
    ),
    watch([minutes, requested], () => {
      window.clearTimeout(timer)
      if (requested.value && minutes.value > 0)
        timer = window.setTimeout(
          () => {
            requested.value = false
            minutes.value = 0
          },
          Math.min(1440, minutes.value) * 60000
        )
    }),
    watch(
      () => (o.muted ? 0 : o.volume),
      (value) => mixer?.volume(value)
    ),
    watch(
      [
        () => requested.value && (o.background || visible.value),
        () => ({ ...o.levels }),
        () => o.silent.slice(),
        custom,
        customGain,
        () => o.interval
      ],
      async ([play, levels, silent]) => {
        if (!play || !audio) {
          mixer?.pause(o.fade)
          if (status.value !== 'error') status.value = 'paused'
          return
        }
        try {
          if (!mixer) {
            mixer = new AmbientMixer(packId, audio, (running) => {
              if (!running && status.value === 'playing') {
                requested.value = false
                status.value = 'error'
              }
            })
            mixer.volume(o.muted ? 0 : o.volume)
          }
          for (const id of silent) levels[id] = 0
          if (status.value !== 'playing') status.value = 'loading'
          if (custom.value) levels._local = customGain.value
          if (await mixer.mix(levels, o.fade, o.interval, custom.value)) status.value = 'playing'
        } catch {
          requested.value = false
          mixer?.close()
          mixer = undefined
          status.value = 'error'
        }
      },
      { immediate: true }
    )
  ]
  function dispose() {
    stops.forEach((stop) => stop())
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', quit)
    mixer?.close(0.18)
  }
  return {
    o,
    audio,
    status,
    requested,
    minutes,
    select,
    dispose,
    packId,
    scene,
    custom,
    customGain,
    reset() {
      resetAmbience(packId, scene)
      minutes.value = 0
      custom.value = undefined
      customGain.value = 25
    },
    preset(levels: Record<string, number>) {
      o.silent = []
      o.link = false
      applyMix(o, levels)
    }
  }
}
export const ambienceKey: InjectionKey<ComputedRef<ReturnType<typeof player> | undefined>> =
  Symbol('ambience')
export function useAmbience(active: ComputedRef<Scene | undefined>) {
  const instance = computed(() =>
    active.value?.scene.audio || active.value?.scene.weather ? active.value : undefined
  )
  const current = shallowRef<ReturnType<typeof player>>()
  provide(
    ambienceKey,
    computed(() => current.value)
  )
  watch(
    () => JSON.stringify(instance.value),
    () => {
      current.value?.dispose()
      current.value = instance.value ? player(instance.value) : undefined
    },
    { immediate: true }
  )
  onBeforeUnmount(() => current.value?.dispose())
  return computed(() => {
    const o = current.value?.o
    const r = current.value?.scene.weather?.river ? riverOptions(current.value.packId) : undefined
    return o
      ? {
          ...(r
            ? {
                '--river-paper': r.paper && !o.focus && !r.quiet ? 'block' : 'none',
                '--river-lattice': r.lattice ? '1' : '0',
                '--river-leaves': r.bamboo ? 'var(--market-skin-bamboo)' : 'none',
                '--river-magnolia': r.magnolia ? 'var(--market-skin-magnolia)' : 'none',
                '--river-hills': r.hills ? 'var(--market-skin-hills)' : 'none',
                '--river-grain': r.papergrain / 1300
              }
            : {}),
          '--ambient-glass': o.focus ? 0.96 : o.glass / 100,
          '--ambient-blur': o.blur / 5 + 'px'
        }
      : {}
  })
}
