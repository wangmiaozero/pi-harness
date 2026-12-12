import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageCapabilities } from '@shared/models/image-model'
import { imageOptions } from '@renderer/i18n/image-options'
import { IMAGE_MODES, modePrompt, suggestedSize } from './modes'
import { useImageStudio } from './store'

describe('image creation modes', () => {
  it('provides names and explanations in every locale', () => {
    for (const messages of Object.values(imageOptions)) {
      for (const mode of IMAGE_MODES) {
        expect(messages[mode].trim()).toBeTruthy()
        expect(messages[`${mode}Hint`].trim()).toBeTruthy()
      }
    }
  })

  it.each([
    ['phone', '864x1536', 'phone wallpaper'],
    ['desktop', '1536x864', 'desktop wallpaper'],
    ['avatar', '1024x1024', 'circular crop'],
    ['poster', '1024x1536', 'typography'],
    ['product', '1024x1024', 'product photograph']
  ] as const)('uses a supported layout and brief for %s', (mode, size, phrase) => {
    const caps = imageCapabilities('gpt-image-2', 'compatible')
    expect(suggestedSize(mode, caps.sizes)).toBe(size)
    expect(suggestedSize(mode, [])).toBeUndefined()
    expect(modePrompt(mode, 'a cat')).toContain(phrase)
    expect(modePrompt(mode, 'a cat')).toMatch(/^a cat/)
    expect(modePrompt(mode, 'edit the marked area', true)).toBe('edit the marked area')
  })

  it('leaves the normal routes untouched and adapts to available sizes', () => {
    const standard = imageCapabilities('gpt-image-1.5', 'compatible').sizes
    expect(suggestedSize('phone', standard)).toBe('1024x1536')
    expect(suggestedSize('desktop', standard)).toBe('1536x1024')
    expect(suggestedSize('avatar', ['2048x2048'])).toBe('2048x2048')
    for (const mode of ['image', 'svg'] as const) {
      expect(suggestedSize(mode, standard)).toBeUndefined()
      expect(modePrompt(mode, 'a cat')).toBe('a cat')
    }
  })

  describe('custom mode', () => {
    const custom = { name: 'Coastal light', instructions: 'Soft light', ratio: '9:16' } as const
    afterEach(() => vi.unstubAllGlobals())

    it('uses a supported ratio or a text hint without overriding an explicit size', () => {
      expect(suggestedSize('customMode', ['1024x1024', '1440x2560'], custom)).toBe('1440x2560')
      expect(suggestedSize('customMode', ['1024x1536'], custom)).toBeUndefined()
      expect(modePrompt('customMode', 'a bay', false, custom)).toBe(
        'Soft light\n\nAspect ratio 9:16\n\na bay'
      )
      expect(modePrompt('customMode', 'a bay', false, custom, '1024x1024')).toBe(
        'Soft light\n\na bay'
      )
      expect(modePrompt('customMode', 'edit here', true, custom)).toBe('Soft light\n\nedit here')
      expect(modePrompt('image', 'a bay', false, custom)).toBe('a bay')
      expect(modePrompt('customMode', 'a bay', false, { ...custom, ratio: 'auto' })).toBe(
        'Soft light\n\na bay'
      )
    })

    it('saves a single reusable preset and loads it without changing the default mode', () => {
      const cache = new Map<string, string>()
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => cache.get(key),
        setItem: (key: string, value: string) => cache.set(key, value)
      })
      setActivePinia(createPinia())
      const studio = useImageStudio()
      studio.saveCustomMode({ ...custom, instructions: '  Soft light  ' })
      expect(studio.mode).toBe('customMode')
      expect(studio.customMode).toEqual(custom)
      studio.size = '2160x3840'
      studio.saveCustomMode({ ...custom, name: 'Beach' })
      expect(studio.size).toBe('2160x3840')
      studio.saveCustomMode({ ...custom, instructions: '', ratio: '1:1' })
      expect(studio.size).toBeUndefined()
      setActivePinia(createPinia())
      expect(useImageStudio().customMode).toEqual({ ...custom, instructions: '', ratio: '1:1' })
      expect(useImageStudio().mode).toBe('image')
    })

    it('ignores invalid preferences and refuses empty or in-flight changes', () => {
      const setItem = vi.fn()
      vi.stubGlobal('localStorage', {
        getItem: () => JSON.stringify({ ...custom, ratio: '0:0' }),
        setItem
      })
      setActivePinia(createPinia())
      const studio = useImageStudio()
      expect(studio.customMode).toBeNull()
      studio.saveCustomMode({ ...custom, instructions: ' ', ratio: 'auto' })
      studio.running = true
      studio.saveCustomMode(custom)
      expect(studio.mode).toBe('image')
      expect(setItem).not.toHaveBeenCalled()
    })
  })

  it('keeps the image model and text between presets and clears incompatible controls for SVG', () => {
    setActivePinia(createPinia())
    const studio = useImageStudio()
    studio.model = 'art::gpt-image-2'
    studio.prompt = 'sea at sunset'
    studio.optimizer = 'step::step-3.7-flash'
    studio.style = 'anime'
    studio.changeMode('phone')
    studio.size = '2160x3840'
    studio.changeMode('phone')
    expect(studio.size).toBe('2160x3840')
    studio.changeMode('desktop')
    expect(studio.model).toBe('art::gpt-image-2')
    expect(studio.size).toBeUndefined()
    expect(studio.style).toBe('anime')
    expect(studio.optimizer).toBe('step::step-3.7-flash')
    studio.changeMode('svg')
    expect(studio.model).toBe('')
    expect(studio.prompt).toBe('sea at sunset')
    expect(studio.optimizer).toBe('')
    expect(studio.style).toBe('')
  })
})
