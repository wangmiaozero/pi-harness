// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { journalOptions, journalStyle, saveJournal, type Journal } from './journal'
const config: Journal = {
  layout: 'scroll',
  title: 'A',
  seal: 'B',
  motto: 'C',
  stamp: 'D',
  lantern: 'E',
  verses: [{ text: 'F', author: 'G', work: 'H' }]
}
describe('illustrated scroll', () => {
  it('switches weather and applies reading defaults without overriding the inscription', () => {
    const read = (preset: string) => journalOptions('scroll-one', config, preset)
    expect(read('moon').run('petals')).toBe(true)
    expect(read('moon').run('flash')).toBe(false)
    expect(read('desert').show('falls')).toBe(false)
    expect(read('desert').run('sand')).toBe(true)
    expect(read('rain').run('rain')).toBe(true)
    expect(read('snow').run('snow')).toBe(true)
    expect(read('quiet').run('ribbons')).toBe(false)
    expect(read('quiet').values.reading).toBeGreaterThan(read('moon').values.reading)
    expect(read('quiet').prefs.motto).toBe('C')
  })
  it('clamps stored values, filters decorative text and resets isolated overrides', () => {
    const read = () => journalOptions('scroll-two', config, 'moon')
    saveJournal('scroll-two', {
      ...read().prefs,
      lantern: '";甲',
      motion: { lantern: false },
      values: { moonSize: 800, wind: -999 },
      visible: { wine: false }
    })
    expect(journalStyle(read())).toMatchObject({
      '--j-lantern': '"甲"',
      '--j-show-wine': 'none',
      '--j-motion-lantern': 'none',
      '--j-moonSize': '1.5',
      '--j-wind': '-0.2'
    })
    expect(journalOptions('scroll-other', config, 'moon').show('wine')).toBe(true)
    saveJournal('scroll-two')
    expect(read().prefs.lantern).toBe('E')
    expect(read().show('wine')).toBe(true)
  })
})
