// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { landscapeOptions, landscapeStyle, motions, saveLandscape } from './landscape'

const id = 'ming-yongle-sunset'

describe('landscape preferences', () => {
  it('isolates presets and other packs and restores a clean default', () => {
    expect(landscapeOptions('ming-moon', 'sunset')).toBeUndefined()
    const initial = landscapeOptions(id, 'sunset', true)!
    saveLandscape(id, 'sunset', {
      ...initial,
      title: '山河落日',
      hidden: ['map'],
      stopped: ['mist'],
      values: { rider: 55, mapSize: 120 }
    })
    const saved = landscapeOptions(id, 'sunset')!
    expect(saved.title).toBe('山河落日')
    expect(landscapeStyle(saved)).toMatchObject({
      '--show-map': 'none',
      '--motion-mist': 'none',
      '--art-rider': '0.55',
      '--art-mapSize': '1.2'
    })
    expect(landscapeOptions(id, 'quiet')).toMatchObject({ stopped: motions, hidden: [] })
    expect(landscapeOptions(id, 'storm')!.values.saturation).toBeGreaterThan(100)
    saveLandscape(id, 'sunset', landscapeOptions(id, 'sunset', true)!)
    expect(landscapeOptions(id, 'sunset')).toEqual(initial)
  })

  it('falls back on corrupt local preferences and only accepts a hex ink colour', () => {
    const key = 'scene-landscape:' + id + ':quiet'
    localStorage.setItem(key, '{')
    const options = landscapeOptions(id, 'quiet')!
    expect(options.title).toBe('大明·永乐')
    expect(() => saveLandscape(id, 'quiet', { ...options, ink: 'url(x)' })).toThrow()
    localStorage.removeItem(key)
  })
})
