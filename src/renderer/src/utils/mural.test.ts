import { describe, expect, it } from 'vitest'
import { messages } from '@renderer/i18n'
import {
  casts,
  finishes,
  muralFonts,
  muralGroups,
  muralSwitches,
  muralKeys,
  muralRanges,
  type MuralEdits
} from '@shared/market/mural'
import { themeSceneSchema } from '@shared/market/theme-scene'
import { appSettingsPatchSchema } from '@shared/schemas/ipc'
import { scenePreferences } from './visual-skin'
import { muralOptions, muralStyle } from './mural'

const preset = {
  title: 'City',
  subtitle: 'Sky',
  caption: 'River',
  cast: 'group' as const,
  switches: { birds: false },
  values: { interval: 40 }
}
const mural = {
  presets: { day: preset },
  lines: [{ text: 'one', source: 'book' }, { text: 'two' }]
}
const label = { 'en-US': 'City' }
const scene = {
  label,
  defaultId: 'day',
  layers: {},
  items: [
    {
      id: 'day',
      name: label,
      scale: 1,
      anchorX: 0.5,
      anchorY: 0.5,
      image: 'assets/city.webp',
      thumbnail: 'assets/sky.webp'
    }
  ],
  mural
}

describe('illustrated mural packs', () => {
  it('localizes each dynamic control and choice', () => {
    const labels = [
      ...Object.keys(muralGroups),
      ...muralSwitches,
      ...muralKeys,
      ...casts,
      ...finishes,
      ...muralFonts,
      'title',
      'subtitle',
      'caption',
      'classic',
      'original',
      'lines',
      'cast',
      'finish',
      'font',
      'ink',
      'trim'
    ]
    for (const locale of Object.values(messages)) {
      expect(Object.keys(locale.settings.mural)).toEqual(expect.arrayContaining(labels))
    }
  })
  it('requires one declarative preset per background and no other scene layout', () => {
    expect(themeSceneSchema.parse(scene)).toEqual(scene)
    for (const patch of [
      { presets: {} },
      { presets: { other: preset } },
      { lines: [{ text: 'x', script: 'x' }] },
      { presets: { day: { ...preset, style: 'url(file:///tmp/x)' } } },
      { presets: { day: { ...preset, values: { velocity: 0 } } } },
      { presets: { day: { ...preset, switches: { unknown: true } } } },
      { presets: { day: { ...preset, title: 'a\nb' } } }
    ])
      expect(themeSceneSchema.safeParse({ ...scene, mural: { ...mural, ...patch } }).success).toBe(
        false
      )
    expect(
      themeSceneSchema.safeParse({ ...scene, panorama: { title: 'a', subtitle: 'b' } }).success
    ).toBe(false)
  })
  it('checks bounded edits through the existing settings patch schema and never reattributes a custom line', () => {
    const prefs = scenePreferences(scene)
    const patch = (edits: unknown) => ({
      themeScenes: { sample: { ...prefs, mural: { day: edits } } }
    })
    const edits: MuralEdits = {
      line: -1,
      caption: 'Mine',
      font: 'kai',
      ink: '#771100',
      values: { interval: 0 },
      switches: { flag: false }
    }
    expect(appSettingsPatchSchema.parse(patch(edits))).toEqual(patch(edits))
    for (const invalid of [
      { ink: 'url(x)' },
      { line: 48 },
      { font: 'url(x)' },
      { cast: '../../other' },
      { caption: 'x'.repeat(97) },
      { switches: { flag: 1 } },
      { hidden: true }
    ]) {
      expect(appSettingsPatchSchema.safeParse(patch(invalid)).success).toBe(false)
    }
    for (const key of muralKeys) {
      const [min, max] = muralRanges[key]
      for (const n of [min - 1, max + 1])
        expect(appSettingsPatchSchema.safeParse(patch({ values: { [key]: n } })).success).toBe(
          false
        )
    }
    expect(muralOptions(mural, 'day', edits)).toMatchObject({
      quote: undefined,
      caption: 'Mine',
      values: { interval: 0 },
      switches: { flag: false, birds: false }
    })
    expect(muralOptions(mural, 'day', { line: 0 }).quote?.source).toBe('book')
    expect(muralOptions(mural, 'day', { line: 1 }).quote?.source).toBeUndefined()
    expect(muralOptions(mural, 'day', { line: 45 }).line).toBe(-1)
    expect(muralOptions(mural, 'day').caption).toBe('River')
  })
  it('changes the passing time independently from the gap and hides inactive materials', () => {
    const style = (edits?: MuralEdits) =>
      muralStyle(muralOptions(mural, 'day', edits), false, false)
    expect(style()).toMatchObject({
      '--m-pass': '20',
      '--m-period': '60',
      '--m-left': 'none',
      '--m-grain-image': 'none'
    })
    expect(style({ values: { velocity: 200 } })).toMatchObject({
      '--m-pass': '10',
      '--m-period': '50'
    })
    expect(style({ values: { interval: 0 } })).toMatchObject({
      '--m-pass': '20',
      '--m-period': '20',
      '--m-end': '100%'
    })
    expect(style({ values: { flagOpacity: 0 } })['--m-header-flag']).toBe('none')
    expect(style({ values: { flagOpacity: 40, strength: 50 } })['--m-header-flag']).toContain(
      '0.2)'
    )
    expect(style({ switches: { flag: false, stars: false } })).toMatchObject({
      '--m-header-flag': 'none',
      '--m-star': 'none'
    })
  })
})
