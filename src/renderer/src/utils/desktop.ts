import { ref, computed } from 'vue'
import { z } from 'zod'

// Desktop actions are application routes only. No targets are read from the pack.
export const destinations = [
  ['workspace', 'pc'],
  ['images', 'images'],
  ['ai-sessions', 'history'],
  ['git', 'git'],
  ['models', 'models'],
  ['skills', 'tools'],
  ['settings', 'panel'],
  ['settings/config', 'folder']
] as const
export const desktopPack = (id?: string) => id === 'xp-classic'
const percent = z.number().min(0).max(200)
export const fits = ['cover', 'contain', 'stretch', 'center', 'tile'] as const
const schema = z.object({
  bar: z.boolean(),
  start: z.boolean(),
  task: z.boolean(),
  clock: z.boolean(),
  date: z.boolean(),
  tray: z.boolean(),
  hour12: z.boolean(),
  height: z.number().min(32).max(54),
  brand: z.boolean(),
  welcome: z.string().max(48),
  shortcuts: z.boolean(),
  icons: z.number().min(30).max(60),
  links: z.array(z.string()).max(8),
  shadow: z.boolean(),
  bubbles: z.boolean(),
  speed: percent.min(25),
  font: z.boolean(),
  x: percent.max(100),
  y: percent.max(100),
  offset: percent.max(100),
  brandX: percent.max(100),
  brandY: percent.max(100),
  brightness: percent,
  saturation: percent,
  opacity: percent.max(100),
  zoom: percent.min(50),
  fit: z.enum(fits)
})
const defaults: z.infer<typeof schema> = {
  bar: true,
  start: true,
  task: true,
  tray: true,
  clock: true,
  hour12: false,
  date: false,
  height: 39,
  brand: true,
  welcome: '',
  shortcuts: true,
  icons: 50,
  links: ['ai-sessions', 'models', 'settings'],
  shadow: true,
  bubbles: false,
  speed: 100,
  font: true,
  x: 50,
  y: 65,
  offset: 4,
  brandX: 4,
  brandY: 4,
  brightness: 112,
  saturation: 100,
  opacity: 100,
  zoom: 100,
  fit: 'cover'
}
const revision = ref(0)
export const desktopError = ref(false)
export function desktopSettings(pack: string) {
  const key = 'desktop:' + pack
  const options = computed(() => {
    void revision.value
    try {
      return schema.parse({ ...defaults, ...JSON.parse(localStorage.getItem(key) ?? '{}') })
    } catch {
      return defaults
    }
  })
  const image = computed(() => {
    void revision.value
    const url = localStorage.getItem(key + ':image')
    return url && /^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(url) ? url : ''
  })
  function save(patch?: Partial<typeof defaults>, wallpaper?: string) {
    try {
      if (!patch) {
        localStorage.removeItem(key)
        localStorage.removeItem(key + ':image')
      } else if (wallpaper !== undefined) {
        if (wallpaper) localStorage.setItem(key + ':image', wallpaper)
        else localStorage.removeItem(key + ':image')
      } else localStorage.setItem(key, JSON.stringify(schema.parse({ ...options.value, ...patch })))
      desktopError.value = false
      revision.value++
    } catch {
      desktopError.value = true
    }
  }
  return { options, image, save }
}
export function navLabel(path: string) {
  return 'nav.' + (path === 'ai-sessions' ? 'aiSessions' : path.split('/').pop())
}
