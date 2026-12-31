// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { themePackForStyle } from '@shared/market/style-packs'
import { applyTheme } from './theme'
import {
  activeThemeScene,
  applyVisualSkin,
  getActiveVisualSkin,
  installedThemeImage,
  isStarshipCockpitActive,
  selectedThemePackMissing,
  scenePreferences,
  setInstalledThemeAssets,
  springPreview,
  themeCardPreview
} from './visual-skin'
import { setCustomSkinCatalog, VISUAL_SKINS } from './skin-catalog'
import { syncSpringYear } from './spring-festival'

const activeSettings = {
  mascotStyle: 'starshipCockpit' as const,
  mascotUnlocked: true
}

afterEach(() => {
  delete document.documentElement.dataset.visualSkin
  delete document.documentElement.dataset.portraitSkin
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.appearance
  delete document.documentElement.dataset.customSkin
  document.documentElement.removeAttribute('style')
  setCustomSkinCatalog([])
  setInstalledThemeAssets(null)
})

describe('spring scenes', () => {
  afterEach(() => {
    vi.useRealTimers()
    syncSpringYear()
  })

  it.each([
    ['springOfTheGoat', 'goat'],
    ['snowySpringFestival', 'sheep']
  ] as const)('rotates %s without changing the saved scene preferences', (style, original) => {
    vi.useFakeTimers()
    const packId = themePackForStyle(style)!
    const settings = { mascotStyle: style, mascotUnlocked: true }
    const saved = { selected: original, size: 85, intensity: 70, visible: false, texture: false }
    const ids = [
      original,
      'monkey',
      'rooster',
      'dog',
      'pig',
      'rat',
      'ox',
      'tiger',
      'rabbit',
      'dragon',
      'snake',
      'horse'
    ]
    const items = ids.map((id) => ({
      id,
      name: { 'en-US': id },
      image: `assets/${id}.webp`,
      thumbnail: `assets/${id}-thumb.webp`,
      scale: 1,
      anchorX: 0.5,
      anchorY: 0.95
    }))
    setInstalledThemeAssets([
      {
        packId,
        styles: [style],
        variants: [
          {
            id: style,
            skinId: packId,
            name: style,
            appearance: 'light',
            portrait: false,
            accent: '#c93424',
            frameWidth: 832,
            frameHeight: 832,
            scene: { defaultId: original, label: { 'en-US': 'Zodiac' }, layers: {}, items }
          }
        ]
      }
    ])
    for (const [index, id] of [...ids, original].entries()) {
      vi.setSystemTime(new Date(2027 + index, 0, 1))
      syncSpringYear()
      const { scene } = activeThemeScene(settings)!
      expect(scene.items).toHaveLength(1)
      expect(scene.label['en-US']).toBe(id)
      expect(scenePreferences(scene, saved)).toMatchObject({ ...saved, selected: id })
      expect(springPreview(style)).toBe(`pi-market://theme/${packId}/assets/${id}.webp`)
    }
  })
})

describe('visual skin transitions', () => {
  for (const mascotStyle of Object.keys(VISUAL_SKINS) as (keyof typeof VISUAL_SKINS)[]) {
    it(`applies ${mascotStyle}, respects locking/theme selection, and restores the saved palette`, () => {
      const settings = { ...activeSettings, mascotStyle }
      const skin = VISUAL_SKINS[mascotStyle]
      applyVisualSkin(settings)
      applyTheme('pink')
      expect(document.documentElement.dataset.visualSkin).toBe(skin.id)
      expect(document.documentElement.dataset.portraitSkin).toBe(String(skin.portrait))
      expect(document.documentElement.dataset.theme).toBe(skin.appearance)
      expect(document.documentElement.dataset.appearance).toBe(skin.appearance)
      expect(document.documentElement.style.colorScheme).toBe(skin.appearance)
      expect(getActiveVisualSkin({ ...settings, mascotUnlocked: false })).toBeUndefined()
      applyVisualSkin({ ...settings, mascotStyle: 'none' })
      applyTheme('pink')
      expect(document.documentElement.dataset.visualSkin).toBeUndefined()
      expect(document.documentElement.dataset.portraitSkin).toBeUndefined()
      expect(document.documentElement.dataset.theme).toBe('pink')
    })
  }

  it('switches directly between light and dark skins without retaining the old identity', () => {
    for (const mascotStyle of [
      'maidWhite',
      'office',
      'moonlitMaid',
      'noirScholar',
      'mingSnow',
      'zhangJuzhengSnow',
      'mingMoon',
      'ropeDeepseek',
      'starshipCockpit'
    ] as const) {
      applyVisualSkin({ ...activeSettings, mascotStyle })
      applyTheme('green')
      expect(document.documentElement.dataset.visualSkin).toBe(VISUAL_SKINS[mascotStyle].id)
      expect(document.documentElement.style.colorScheme).toBe(VISUAL_SKINS[mascotStyle].appearance)
    }
    applyVisualSkin(null)
    applyTheme('green')
    expect(document.documentElement.dataset.visualSkin).toBeUndefined()
    expect(document.documentElement.dataset.theme).toBe('green')
  })

  it('keeps both macOS 27 variants isolated from visual skins and restores them afterward', () => {
    for (const [theme, appearance] of [
      ['macos27-light', 'light'],
      ['macos27', 'dark']
    ] as const) {
      applyTheme(theme)
      expect(document.documentElement.dataset.theme).toBe(theme)
      expect(document.documentElement.dataset.appearance).toBe(appearance)

      applyVisualSkin({ ...activeSettings, mascotStyle: 'maidWhite' })
      applyTheme(theme)
      expect(document.documentElement.dataset.theme).toBe('light')
      expect(document.documentElement.dataset.visualSkin).toBe('maid-white')

      applyVisualSkin({ ...activeSettings, mascotStyle: 'none' })
      applyTheme(theme)
      expect(document.documentElement.dataset.visualSkin).toBeUndefined()
      expect(document.documentElement.dataset.theme).toBe(theme)
      expect(document.documentElement.dataset.appearance).toBe(appearance)
    }
  })

  it('keeps maidWhite and office on independent portrait skins', () => {
    applyVisualSkin({ ...activeSettings, mascotStyle: 'maidWhite' })
    applyTheme('dark')
    expect(document.documentElement.dataset.visualSkin).toBe('maid-white')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(isStarshipCockpitActive({ ...activeSettings, mascotStyle: 'maidWhite' })).toBe(false)

    applyVisualSkin({ ...activeSettings, mascotStyle: 'office' })
    applyTheme('light')
    expect(document.documentElement.dataset.visualSkin).toBe('office-executive')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(isStarshipCockpitActive({ ...activeSettings, mascotStyle: 'office' })).toBe(false)
  })

  it('applies imported declarative tokens and clears them when switching away', () => {
    setCustomSkinCatalog([
      {
        id: 'custom-test',
        name: 'Custom Test',
        version: '1.0.0',
        description: null,
        author: null,
        appearance: 'light',
        tokens: { accent: '#123456', workspace: '#f5f5f5', askUserSelected: '#dceeff' },
        previewDataUrl: null,
        wallpaperDataUrl: 'data:image/png;base64,cG5n',
        portraitDataUrl: null
      }
    ])

    applyVisualSkin({ ...activeSettings, customSkinId: 'custom-test' })
    expect(document.documentElement.dataset.visualSkin).toBe('custom-custom-test')
    expect(document.documentElement.dataset.customSkin).toBe('true')
    expect(document.documentElement.style.getPropertyValue('--ask-user-selected')).toBe('#dceeff')
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#123456')
    expect(document.documentElement.style.getPropertyValue('--custom-skin-wallpaper')).toContain(
      'data:image/png;base64,cG5n'
    )

    applyVisualSkin({ ...activeSettings, mascotStyle: 'none', customSkinId: null })
    expect(document.documentElement.dataset.customSkin).toBeUndefined()
    expect(document.documentElement.style.getPropertyValue('--ask-user-selected')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('')
  })
})

it('scopes material slots to the registered pack and clears them on switch or removal', () => {
  const property = '--market-skin-frame'
  const packId = themePackForStyle('forgedDark')!
  const variant = {
    id: 'forgedDark',
    skinId: 'forged-dark',
    name: 'Metal',
    appearance: 'dark' as const,
    portrait: false,
    accent: '#76caff',
    frameWidth: 500,
    frameHeight: 500,
    cssImages: { [property]: 'assets/frame.webp' }
  }
  const pack = { packId, styles: [variant.id], variants: [variant], cssImages: variant.cssImages }
  const selected = { ...activeSettings, mascotStyle: 'forgedDark' as const }
  const value = () => document.documentElement.style.getPropertyValue(property)
  setInstalledThemeAssets([
    pack,
    { ...pack, packId: 'foreign' },
    { packId: 'ming-moon', styles: ['mingMoon'] }
  ])
  expect(value()).toBe('')
  applyVisualSkin(selected)
  expect(value()).toContain('pi-market://theme/' + packId + '/assets/frame.webp')
  applyVisualSkin({ ...activeSettings, mascotStyle: 'mingMoon' })
  expect(value()).toBe('')
  applyVisualSkin(selected)
  setInstalledThemeAssets([])
  expect(value()).toBe('')
  expect(getActiveVisualSkin(selected)).toBeUndefined()
})

describe('christmas night visual skin', () => {
  const christmas = { mascotStyle: 'christmasSnowman' as const, mascotUnlocked: true }

  it('stays dark and needs its theme pack', () => {
    applyVisualSkin(christmas)
    applyTheme('light')
    expect(document.documentElement.dataset.visualSkin).toBe('christmas-snowman')
    expect(document.documentElement.dataset.portraitSkin).toBe('false')
    expect(document.documentElement.dataset.appearance).toBe('dark')

    setInstalledThemeAssets([])
    expect(getActiveVisualSkin(christmas)).toBeUndefined()
    setInstalledThemeAssets([{ packId: 'christmas', styles: ['christmasSnowman'] }])
    expect(getActiveVisualSkin(christmas)?.id).toBe('christmas-snowman')
  })

  it('loads Christmas layers from a local pack with its own package id', () => {
    const image = '--market-christmas-hero'
    setInstalledThemeAssets([
      { packId: 'winter-preview', styles: ['christmasSnowman'], cssImages: { [image]: 'assets/hero.svg' } }
    ])
    expect(getActiveVisualSkin(christmas)?.id).toBe('christmas-snowman')
    expect(installedThemeImage(image)).toBe('pi-market://theme/winter-preview/assets/hero.svg')
    setInstalledThemeAssets([])
    expect(installedThemeImage(image)).toBeUndefined()
    expect(document.documentElement.style.getPropertyValue(image)).toBe('')
  })
})

describe('starship cockpit visual skin', () => {
  it('activates only for the unlocked starship theme', () => {
    expect(isStarshipCockpitActive(activeSettings)).toBe(true)
    expect(isStarshipCockpitActive({ ...activeSettings, mascotUnlocked: false })).toBe(false)
    expect(isStarshipCockpitActive({ ...activeSettings, mascotStyle: 'office' })).toBe(false)
  })

  it('pins appearance to dark so light/dark preference cannot restyle the cockpit', () => {
    applyVisualSkin(activeSettings)
    applyTheme('light')

    expect(document.documentElement.dataset.visualSkin).toBe('starship-cockpit')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.appearance).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')

    applyVisualSkin({ ...activeSettings, mascotStyle: 'moonlitMaid' })
    applyTheme('light')

    expect(document.documentElement.dataset.visualSkin).toBe('moonlit-maid')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.dataset.appearance).toBe('light')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('reports a selected theme only after its installed pack is gone', () => {
    expect(selectedThemePackMissing({ mascotStyle: 'ropeClaude' })).toBe(false)
    setInstalledThemeAssets([])
    expect(selectedThemePackMissing({ mascotStyle: 'ropeClaude' })).toBe(true)
    expect(selectedThemePackMissing({ mascotStyle: 'none' })).toBe(false)
    setInstalledThemeAssets([{ packId: 'claude', styles: ['ropeClaude'] }])
    expect(selectedThemePackMissing({ mascotStyle: 'ropeClaude' })).toBe(false)
  })

  it('shows a missing preview until the theme pack is installed, then the image', () => {
    expect(themeCardPreview('maidWhite', 'pi-market://theme/maid-white/portrait.png')).toBe('image')
    setInstalledThemeAssets([])
    expect(themeCardPreview('maidWhite', 'pi-market://theme/maid-white/portrait.png')).toBe('missing')
    expect(themeCardPreview('none', null)).toBe('empty')
    expect(themeCardPreview('maidWhite', 'pi-market://theme/maid-white/portrait.png', true)).toBe(
      'missing'
    )
    setInstalledThemeAssets([{ packId: 'maid-white', styles: ['maidWhite'] }])
    expect(themeCardPreview('maidWhite', 'pi-market://theme/maid-white/portrait.png')).toBe('image')
    expect(themeCardPreview('office', 'pi-market://theme/office/portrait.png')).toBe('missing')
  })
})
