// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { panoramaOptions, panoramaStyle, resetPanorama } from './panorama'

const config = { layout: 'poster', title: 'City', subtitle: 'Sunset', sign: 'Hotel' } as const
describe('Layered poster', () => {
  it('isolates captions, motion and bounded adjustments by preset', () => {
    const read = (preset = 'sunset') => panoramaOptions('demo', preset, config)
    const original = read()
    expect(original.hidden).toContain('map')
    expect(read('quiet').paused).toContain('boat')
    resetPanorama('demo', 'sunset', {
      ...original,
      sign: '夜色',
      hidden: ['left'],
      paused: ['air'],
      values: { paint: 999, castLight: -12 }
    })
    expect(read().sign).toBe('夜色')
    expect(panoramaStyle(read())).toMatchObject({
      '--pan-show-left': 'none',
      '--pan-motion-air': 'none',
      '--pan-paint': '1.8',
      '--pan-castLight': '0.55'
    })
    expect(read('night').sign).toBe('Hotel')
    expect(() => resetPanorama('demo', 'sunset', { ...original, neonColor: 'url(x)' })).toThrow()
    resetPanorama('demo', 'sunset')
    expect(read()).toEqual(original)
  })
})
