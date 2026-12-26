// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { themeSceneSchema } from '@shared/market/theme-scene'
import { journalOptions, journalStyle, saveJournal, verseNumber } from './journal'
const journal = {
  title: '山河',
  motto: '行旅',
  seal: '山',
  verses: [{ text: '春', author: '甲', work: '四季' }]
}
const read = (id = 'a', season = 'summer') => journalOptions(id, journal, season)
describe('travel journal', () => {
  it('only accepts bounded declarative inscriptions', () => {
    const item = {
      id: 'summer',
      name: { 'en-US': 'Summer' },
      image: 'assets/view.webp',
      thumbnail: 'assets/thumb.webp',
      scale: 1,
      anchorX: 0.5,
      anchorY: 1
    }
    const scene = { defaultId: item.id, items: [item], layers: {}, label: item.name, journal }
    expect(themeSceneSchema.parse(scene)).toEqual(scene)
    for (const patch of [
      { script: 'x' },
      { verses: [] },
      { verses: Array(65).fill(journal.verses[0]) },
      { motto: 'a'.repeat(33) }
    ]) {
      expect(
        themeSceneSchema.safeParse({ ...scene, journal: { ...journal, ...patch } }).success
      ).toBe(false)
    }
  })
  it('preserves the inscription across seasons and isolates overrides by pack', () => {
    const p = read().prefs
    saveJournal('a', {
      ...p,
      motto: '新题',
      values: { count: 500, interval: 0 },
      motion: { clouds: false },
      visible: { boat: false }
    })
    const winter = read('a', 'winter')
    expect(winter.prefs.motto).toBe('新题')
    expect(winter.run('snow')).toBe(true)
    expect(winter.values).toMatchObject({ count: 24, interval: 45 })
    expect(journalStyle(winter)).toMatchObject({
      '--j-show-boat': 'none',
      '--j-motion-clouds': 'none'
    })
    expect(read('b', 'spring').run('rain')).toBe(true)
    expect(read('b').prefs).toEqual(p)
    expect(() => saveJournal('a', { ...p, ink: 'url(example)' })).toThrow()
    saveJournal('a')
    expect(read().prefs).toEqual(p)
  })
  it('cycles independently of the title and uses local calendar dates', () => {
    const p = read().prefs
    const date = new Date(2026, 2, 8, 23, 59)
    const daily = { ...p, rotation: 'daily' as const }
    expect(verseNumber({ ...p, rotation: 'timer', index: 2 }, 3, 1, date)).toBe(0)
    expect(verseNumber(daily, 7, 0, new Date(2026, 2, 9))).toBe(
      (verseNumber(daily, 7, 0, date) + 1) % 7
    )
    expect(verseNumber({ ...p, rotation: 'launch' }, 7, 0, date)).toBe(
      verseNumber({ ...p, rotation: 'launch' }, 7, 3, new Date())
    )
  })
})
