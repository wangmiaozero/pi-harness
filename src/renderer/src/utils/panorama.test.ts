// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { themeSceneSchema } from '@shared/market/theme-scene'
import { panoramaOptions, panoramaStyle, resetPanorama } from './panorama'

const config = { title: 'Sky', subtitle: 'Harbour' }
const defaults = (id: string, preset = 'day') => panoramaOptions(id, preset, config)
describe('panorama scene', () => {
  it('allows captions without accepting executable configuration', () => {
    const item = {
      id: 'day',
      name: { 'en-US': 'Day' },
      image: 'assets/art.webp',
      thumbnail: 'assets/thumb.webp',
      scale: 1,
      anchorX: 0.5,
      anchorY: 1
    }
    const scene = {
      defaultId: 'day',
      label: item.name,
      items: [item],
      layers: {},
      panorama: config
    }
    expect(themeSceneSchema.parse(scene)).toEqual(scene)
    for (const patch of [{ script: 'x' }, { title: 'a'.repeat(33) }]) {
      expect(
        themeSceneSchema.safeParse({ ...scene, panorama: { ...config, ...patch } }).success
      ).toBe(false)
    }
  })
  it('scopes custom values to the current pack and preset, clamps inputs and resets them', () => {
    const original = defaults('harbour')
    resetPanorama('harbour', 'day', {
      ...original,
      title: 'Dawn',
      hidden: ['bell'],
      paused: ['train'],
      values: { count: 900, brightness: -1 }
    })
    const current = defaults('harbour')
    expect(current.values.count).toBe(12)
    expect(panoramaStyle(current)).toMatchObject({
      '--pan-brightness': '0.65',
      '--pan-show-bell': 'none',
      '--pan-motion-train': 'none'
    })
    expect(defaults('other')).toEqual(original)
    expect(defaults('harbour', 'quiet').values.reading).toBeGreaterThan(original.values.reading)
    expect(defaults('harbour', 'quiet').title).toBe(config.title)
    resetPanorama('harbour', 'day')
    expect(defaults('harbour')).toEqual(original)
  })
  it('rejects invalid cached styles', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify({ ...defaultsForTest, ink: 'url(https://example.invalid)' })
    })
    try {
      expect(defaults('broken').ink).toBe('#ffffff')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
const defaultsForTest = defaults('fresh')
