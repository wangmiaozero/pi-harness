// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { desktopSettings, desktopError, desktopPack, destinations } from './desktop'

describe('desktop theme preferences', () => {
  afterEach(() => {
    desktopSettings('xp-classic').save()
  })
  it('isolates settings and clears imported artwork on reset', () => {
    const first = desktopSettings('xp-classic')
    const other = desktopSettings('other')
    first.save({ bar: false, icons: 55, fit: 'tile' })
    first.save({}, 'data:image/webp;base64,YQ==')
    expect(desktopSettings('xp-classic').options.value).toMatchObject({
      bar: false,
      icons: 55,
      fit: 'tile'
    })
    expect(first.image.value).toContain('data:image/webp')
    expect(other.options.value.bar).toBe(true)
    expect(other.image.value).toBe('')
    first.save()
    expect(first.options.value).toEqual(other.options.value)
    expect(first.image.value).toBe('')
  })
  it('rejects invalid display values and never reads routes or remote images from storage', () => {
    const pack = 'xp-classic'
    const desk = desktopSettings(pack)
    desk.save({ icons: 38 })
    desk.save({ icons: 999 })
    expect(desktopError.value).toBe(true)
    expect(desk.options.value.icons).toEqual(38)
    localStorage.setItem('desktop:' + pack + ':image', 'https://example.org/')
    expect(desk.image.value).toBe('')
    desk.save({ links: ['https://example.org/'] })
    expect(destinations.filter(([path]) => desk.options.value.links.includes(path))).toEqual([])
    expect(desktopPack('ming-snow')).toBe(false)
    expect(desktopPack(pack)).toBe(true)
  })
})
