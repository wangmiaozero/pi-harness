import { shallowRef } from 'vue'
import { festivalPreferences } from '@shared/market/theme-scene'
import type { ThemePackVariant } from '@shared/market/theme-manifest'
import type { ThemeScene, ScenePreferences } from '@shared/market/theme-scene'
import type { MascotStyle } from '@shared/constants/mascot'
import { resolveMascotStyle, STARSHIP_COCKPIT_MASCOT_STYLE } from '@shared/constants/mascot'
import { marketFileUrl } from '@shared/market/urls'
import { SPRING_THEME_PACKS, themePackForStyle } from '@shared/market/style-packs'
import { springAnimal } from './spring-festival'
import { getCustomVisualSkin, getVisualSkin, type VisualSkin } from './skin-catalog'
import type { CustomSkinTokenKey } from '@shared/types/custom-skin'

const installedScenes = new Map<string, ThemeScene>()
const installedPacks = new Set<string>()
const installedPets = new Set<string>()
let installCatalogReady = false
const installedThemeImages = new Map<string, string>()
// Material slots are shared by skins. Only the selected variant can populate them.
const skinImages = new Map<string, Map<string, string>>()
const appliedSlots = new Set<string>()

function applySkinImages(root: HTMLElement): void {
  const images = skinImages.get(root.dataset.visualSkin ?? '')
  for (const key of appliedSlots) {
    if (!images?.has(key)) root.style.removeProperty(key)
  }
  appliedSlots.clear()
  images?.forEach((url, key) => {
    root.style.setProperty(key, `url("${url}")`)
    appliedSlots.add(key)
  })
}

/** Bumped when the installed catalog changes so settings previews re-render. */
export const installRevision = shallowRef(0)

export interface InstalledThemeAsset {
  packId: string
  styles: string[]
  variants?: ThemePackVariant[]
  cssImages?: Record<string, string>
  startup?: boolean
}

export function setInstalledThemeAssets(themes: InstalledThemeAsset[] | null): void {
  installedScenes.clear()
  skinImages.clear()
  installedPacks.clear()
  installCatalogReady = themes !== null
  for (const theme of themes ?? []) {
    installedPacks.add(theme.packId)
    for (const variant of theme.variants ?? []) {
      const style = variant.id as MascotStyle
      if (
        themePackForStyle(style) === theme.packId &&
        getVisualSkin(style)?.id === variant.skinId
      ) {
        const images = new Map<string, string>()
        for (const [key, file] of Object.entries(variant.cssImages ?? {})) {
          if (key.startsWith('--market-skin-')) {
            images.set(key, marketFileUrl('theme', theme.packId, file))
          }
        }
        if (images.size) skinImages.set(variant.skinId, images)
      }
      if (variant.scene && themePackForStyle(variant.id as MascotStyle) === theme.packId) {
        installedScenes.set(variant.id, variant.scene)
      }
    }
    for (const style of theme.styles) installedPacks.add(style)
  }
  const root = document.documentElement
  for (const property of installedThemeImages.keys()) root.style.removeProperty(property)
  installedThemeImages.clear()
  for (const theme of themes ?? []) {
    for (const [property, file] of Object.entries(theme.cssImages ?? {})) {
      if (property.startsWith('--market-skin-')) continue
      const url = marketFileUrl('theme', theme.packId, file)
      root.style.setProperty(property, `url("${url}")`)
      installedThemeImages.set(property, url)
    }
  }
  applySkinImages(root)
  installRevision.value += 1
}

function springSubject(style: MascotStyle) {
  if (!Object.hasOwn(SPRING_THEME_PACKS, style)) return
  void installRevision.value
  const animal = springAnimal.value
  // The two original illustrations have different IDs. Keep both for installed packs.
  const id = animal === 'goat' && style === 'snowySpringFestival' ? 'sheep' : animal
  return installedScenes.get(style)?.items.find((item) => item.id === id)
}

export function springPreview(style: MascotStyle) {
  const item = springSubject(style)
  if (item) return marketFileUrl('theme', themePackForStyle(style)!, item.image)
}

export function activeThemeScene(settings: VisualSkinSettings | null | undefined) {
  void installRevision.value
  if (!settings?.mascotUnlocked || settings.customSkinId) return
  const packId = themePackForStyle(settings.mascotStyle)
  const scene = installedScenes.get(settings.mascotStyle)
  if (!packId || !scene) return
  const subject = springSubject(settings.mascotStyle)
  if (!subject) return { packId, scene }
  // Expose only this year's subject so previous selections cannot pin an old animal.
  return {
    packId,
    scene: { ...scene, label: subject.name, defaultId: subject.id, items: [subject] }
  }
}

export function scenePreferences(scene: ThemeScene, saved?: ScenePreferences[string]) {
  const selected = scene.items.find((item) => item.id === saved?.selected)?.id ?? scene.defaultId
  return {
    selected,
    visible: saved?.visible ?? true,
    size: saved?.size ?? 100,
    intensity: saved?.intensity ?? (scene.festival || scene.mural ? 100 : 90),
    ...(scene.mural ? { mural: saved?.mural ?? {} } : {}),
    ...(scene.festival ? { festival: festivalPreferences(scene.festival, saved?.festival) } : {}),
    texture: saved?.texture ?? true
  }
}

export function installedThemeImage(property: string): string | undefined {
  void installRevision.value
  return installedThemeImages.get(property)
}

export function themeAssetsReady(): boolean {
  return installCatalogReady
}

export function selectedThemePackMissing(
  settings: { mascotStyle: MascotStyle } | null | undefined
): boolean {
  if (!settings || !themeAssetsReady() || settings.mascotStyle === 'none') return false
  return !themePackInstalled(settings.mascotStyle)
}

export function themePackInstalled(style: MascotStyle | null | undefined): boolean {
  if (!installCatalogReady) return true
  const pack = themePackForStyle(style)
  if (!pack) return false
  return installedPacks.has(pack) || installedPacks.has(style ?? '')
}

export function setInstalledPetIds(ids: readonly string[]): void {
  installedPets.clear()
  for (const id of ids) installedPets.add(id)
  installRevision.value += 1
}

export function themeCardPreview(
  style: MascotStyle,
  image: string | null,
  failed = false
): 'empty' | 'image' | 'scene' | 'missing' {
  if (!image) return 'empty'
  if (!themePackInstalled(style)) return 'missing'
  // The scene has its own independent thumbnails and preview.
  if (failed) return installedScenes.has(style) ? 'empty' : 'missing'
  return installedScenes.has(style) ? 'scene' : 'image'
}

export function petPackInstalled(id: string | null | undefined): boolean {
  if (!installCatalogReady || !id) return !installCatalogReady
  return installedPets.has(id)
}

export const STARSHIP_COCKPIT_SKIN = 'starship-cockpit'

export interface VisualSkinSettings {
  mascotStyle: MascotStyle
  mascotUnlocked: boolean
  customSkinId?: string | null
}

const CUSTOM_TOKEN_PROPERTIES: Record<CustomSkinTokenKey, string> = {
  window: '--bg-window',
  titlebar: '--bg-titlebar',
  sidebar: '--bg-sidebar',
  workspace: '--bg-workspace',
  surface: '--bg-surface',
  surfaceRaised: '--bg-surface-raised',
  hover: '--bg-hover',
  selected: '--bg-selected',
  textPrimary: '--text-primary',
  textSecondary: '--text-secondary',
  textTertiary: '--text-tertiary',
  accent: '--accent',
  accentHover: '--accent-hover',
  accentActive: '--accent-active',
  accentBorder: '--accent-border',
  borderSubtle: '--border-subtle',
  borderDefault: '--border-default',
  borderStrong: '--border-strong',
  controlBackground: '--control-bg',
  controlBorder: '--control-border',
  controlBorderHover: '--control-border-hover',
  askUserBackground: '--ask-user-background',
  askUserBorder: '--ask-user-border',
  askUserSelected: '--ask-user-selected'
}

export function getActiveVisualSkin(
  settings: VisualSkinSettings | null | undefined
): VisualSkin | undefined {
  if (!settings?.mascotUnlocked) return undefined
  const custom = getCustomVisualSkin(settings.customSkinId)
  if (custom) return custom
  if (!themePackInstalled(settings.mascotStyle)) return undefined
  return getVisualSkin(settings.mascotStyle)
}

export function isStarshipCockpitActive(settings: VisualSkinSettings | null | undefined): boolean {
  return Boolean(
    settings?.mascotUnlocked &&
    resolveMascotStyle(settings.mascotStyle) === STARSHIP_COCKPIT_MASCOT_STYLE
  )
}

export function applyVisualSkin(settings: VisualSkinSettings | null | undefined): void {
  const root = document.documentElement
  const skin = getActiveVisualSkin(settings)
  clearCustomSkinProperties(root)
  if (skin) {
    root.dataset.visualSkin = skin.id
    applySkinImages(root)
    root.dataset.portraitSkin = String(skin.portrait)
    root.dataset.theme = skin.appearance
    root.dataset.appearance = skin.appearance
    root.style.colorScheme = skin.appearance
    if (skin.custom) {
      root.dataset.customSkin = 'true'
      for (const [key, value] of Object.entries(skin.custom.tokens)) {
        const property = CUSTOM_TOKEN_PROPERTIES[key as CustomSkinTokenKey]
        if (property && value) root.style.setProperty(property, value)
      }
      if (skin.custom.wallpaperDataUrl) {
        const wallpaper = `url("${skin.custom.wallpaperDataUrl}")`
        root.style.setProperty('--custom-skin-wallpaper', wallpaper)
        root.style.setProperty('--portrait-scene-image', wallpaper)
      }
    }
    return
  }

  delete root.dataset.visualSkin
  applySkinImages(root)
  delete root.dataset.portraitSkin
}

function clearCustomSkinProperties(root: HTMLElement): void {
  delete root.dataset.customSkin
  root.style.removeProperty('--custom-skin-wallpaper')
  root.style.removeProperty('--portrait-scene-image')
  for (const property of Object.values(CUSTOM_TOKEN_PROPERTIES)) root.style.removeProperty(property)
}
