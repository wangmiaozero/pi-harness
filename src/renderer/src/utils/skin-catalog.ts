import type { MascotStyle } from '@shared/constants/mascot'
import { resolveMascotStyle } from '@shared/constants/mascot'
import type { CustomSkinDescriptor } from '@shared/types/custom-skin'

/** Visual-only presets; ordinary color preferences are retained when a skin is active. */
export const VISUAL_SKINS = {
  maidWhite: { id: 'maid-white', appearance: 'light', portrait: true },
  office: { id: 'office-executive', appearance: 'dark', portrait: true },
  starshipCockpit: { id: 'starship-cockpit', appearance: 'dark', portrait: false },
  noirScholar: { id: 'noir-scholar', appearance: 'dark', portrait: true },
  moonlitMaid: { id: 'moonlit-maid', appearance: 'light', portrait: true },
  mingSnow: { id: 'ming-snow', appearance: 'dark', portrait: true },
  zhangJuzhengSnow: { id: 'zhang-juzheng-snow', appearance: 'dark', portrait: true },
  mingMoon: { id: 'ming-moon', appearance: 'dark', portrait: true },
  ropeWhale: { id: 'rope-whale', appearance: 'dark', portrait: true },
  ropePhoebe: { id: 'rope-phoebe', appearance: 'dark', portrait: true },
  ropeClaude: { id: 'rope-claude', appearance: 'dark', portrait: true },
  ropeDeepseek: { id: 'rope-deepseek', appearance: 'dark', portrait: true },
  deepseekPoster: { id: 'deepseek-poster', appearance: 'dark', portrait: true },
  deepseekDream: { id: 'deepseek-dream', appearance: 'dark', portrait: true },
  ropeGemini: { id: 'rope-gemini', appearance: 'dark', portrait: true },
  ropeGpt: { id: 'rope-gpt', appearance: 'dark', portrait: true },
  ropeGlm: { id: 'rope-glm', appearance: 'dark', portrait: true },
  ropeGrok: { id: 'rope-grok', appearance: 'dark', portrait: true },
  ropeKimi: { id: 'rope-kimi', appearance: 'dark', portrait: true },
  ropeQwen: { id: 'rope-qwen', appearance: 'dark', portrait: true },
  forgedDark: { id: 'forged-dark', appearance: 'dark', portrait: false, sceneMotion: true },
  mingYongleSunset: {
    id: 'ming-yongle-sunset',
    appearance: 'light',
    portrait: false,
    sceneMotion: true
  },
  xpClassic: { id: 'xp-classic', appearance: 'light', portrait: false, sceneMotion: true },
  mistyJiangnan: { id: 'misty-jiangnan', appearance: 'light', portrait: false, sceneMotion: true },
  rainyRetreat: { id: 'rainy-retreat', appearance: 'dark', portrait: false, sceneMotion: true },
  summerKonbini: { id: 'summer-konbini', appearance: 'light', portrait: false, sceneMotion: true },
  communistUtopia: {
    id: 'communist-utopia',
    appearance: 'light',
    portrait: false,
    sceneMotion: true,
    themedMenu: true
  },
  viceCitySunset: { id: 'vice-city-sunset', appearance: 'light', portrait: false, sceneMotion: true },
  wuxiaWanderingSwordsman: { id: 'wuxia-wandering-swordsman', appearance: 'light', portrait: false, sceneMotion: true },
  xuXiakeWandering: { id: 'xu-xiake-wandering', appearance: 'light', portrait: false, sceneMotion: true },
  paperBirds: { id: 'paper-birds', appearance: 'light', portrait: false },
  springOfTheGoat: {
    id: 'spring-of-the-goat',
    appearance: 'light',
    portrait: false,
    sceneMotion: true
  },
  snowySpringFestival: {
    id: 'snowy-spring-festival',
    appearance: 'light',
    portrait: false,
    sceneMotion: true
  },
  christmasSnowman: { id: 'christmas-snowman', appearance: 'dark', portrait: false }
} as const

export interface VisualSkin {
  id: string
  appearance: 'dark' | 'light'
  portrait: boolean
  sceneMotion?: boolean
  custom?: CustomSkinDescriptor
}

export function getVisualSkin(style: MascotStyle): VisualSkin | undefined {
  const resolved = resolveMascotStyle(style)
  return Object.hasOwn(VISUAL_SKINS, resolved)
    ? VISUAL_SKINS[resolved as keyof typeof VISUAL_SKINS]
    : undefined
}

let customSkinCatalog = new Map<string, CustomSkinDescriptor>()

export function setCustomSkinCatalog(skins: CustomSkinDescriptor[]): void {
  customSkinCatalog = new Map(skins.map((skin) => [skin.id, skin]))
}

export function getCustomVisualSkin(id: string | null | undefined): VisualSkin | undefined {
  if (!id) return undefined
  const custom = customSkinCatalog.get(id)
  return custom
    ? {
        id: `custom-${custom.id}`,
        appearance: custom.appearance,
        portrait: Boolean(custom.portraitDataUrl),
        custom
      }
    : undefined
}

export function getSkinAppearance(id: string | undefined): 'dark' | 'light' | undefined {
  return (
    Object.values(VISUAL_SKINS).find((skin) => skin.id === id)?.appearance ??
    [...customSkinCatalog.values()].find((skin) => `custom-${skin.id}` === id)?.appearance
  )
}

export function isMingDynastySkin(id: string | undefined): boolean {
  return id === 'ming-snow' || id === 'zhang-juzheng-snow' || id === 'ming-moon'
}

export function usesThemedContextMenu(id: string | undefined): boolean {
  return (
    isMingDynastySkin(id) ||
    id === 'xp-classic' ||
    Object.values(VISUAL_SKINS).some((skin) => skin.id === id && 'themedMenu' in skin && skin.themedMenu)
  )
}
