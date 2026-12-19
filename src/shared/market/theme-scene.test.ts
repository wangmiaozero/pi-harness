import { describe, expect, it } from 'vitest'
import { appSettingsPatchSchema } from '../schemas/ipc'
import { declaredThemeAssets, validateThemePackManifest } from './theme-manifest'
import { modeEffects } from './festival'
import { themeSceneSchema, festivalPreferences, festivalVerse } from './theme-scene'

const subject = {
  id: 'iris',
  name: { 'en-US': 'Iris', 'zh-CN': '鸢尾' },
  image: 'assets/flowers/iris.webp',
  thumbnail: 'assets/iris-small.png',
  scale: 0.8,
  anchorX: 0.4,
  anchorY: 0.92
}
const scene = {
  label: { 'en-US': 'Flowers' },
  defaultId: 'iris',
  layers: { horizon: 'assets/hills.webp', texture: 'assets/linen.jpg' },
  items: [
    subject,
    { ...subject, id: 'rose', image: 'assets/rose.webp', thumbnail: 'assets/rose.png' }
  ]
}
const variant = {
  id: 'garden',
  skinId: 'garden',
  name: 'Garden',
  appearance: 'light',
  portrait: false,
  accent: '#99451e',
  frameWidth: 832,
  frameHeight: 832
}
const pack = {
  formatVersion: 1,
  id: 'garden',
  name: 'Garden',
  description: 'Garden theme',
  version: '1.0.0',
  license: 'MIT',
  author: 'Example',
  compatiblePiHarness: '>=2.4.38',
  preview: 'preview.webp',
  variants: [variant]
}

describe('optional theme scenes', () => {
  it('keeps old manifests intact and declares every layer, thumbnail and full-size image', () => {
    expect(declaredThemeAssets(validateThemePackManifest(pack))).toEqual(new Set(['preview.webp']))
    const result = validateThemePackManifest({ ...pack, variants: [{ ...variant, scene }] })
    expect(result.variants[0].scene).toEqual(scene)
    expect(declaredThemeAssets(result)).toEqual(
      new Set([
        'preview.webp',
        'assets/hills.webp',
        'assets/linen.jpg',
        'assets/flowers/iris.webp',
        'assets/iris-small.png',
        'assets/rose.webp',
        'assets/rose.png'
      ])
    )
  })

  it.each([
    '../iris.webp',
    'assets/../../file.png',
    '/assets/picture.jpg',
    'https://example.org/cat.png',
    'assets/sub/../../bad.webp',
    'assets/demo.svg',
    'assets/abc.png?x',
    'assets/a/b/c/d/e/f/g.png'
  ])('rejects an invalid layer or thumbnail path %s', (file) => {
    expect(themeSceneSchema.safeParse({ ...scene, layers: { base: file } }).success).toBe(false)
    expect(
      themeSceneSchema.safeParse({ ...scene, items: [{ ...subject, thumbnail: file }] }).success
    ).toBe(false)
  })

  it('rejects invalid ids, dimensions, labels and unexpected fields at the manifest boundary', () => {
    for (const invalid of [
      { defaultId: 'missing' },
      { items: [] },
      { items: [subject, subject] },
      {
        items: Array.from({ length: 33 }, (_, i) => ({ ...subject, id: i ? 'x' + i : subject.id }))
      },
      { layers: { script: 'assets/a.jpg' } },
      { label: { 'zh-CN': '花' } },
      ...[
        { scale: 1.1 },
        { anchorY: -0.1 },
        { anchorX: 1.1 },
        { name: { 'en-US': ' ' } },
        { id: 'bad id' },
        { floating: 1 },
        { css: 'body' }
      ].map((fields) => ({ items: [{ ...subject, ...fields }] }))
    ]) {
      expect(() =>
        validateThemePackManifest({
          ...pack,
          variants: [{ ...variant, scene: { ...scene, ...invalid } }]
        })
      ).toThrow()
    }
  })

  it('accepts bounded preferences in IPC and rejects paths, extra keys and invalid ranges', () => {
    const prefs = { selected: 'rose', visible: true, size: 120, intensity: 0, texture: false }
    const patch = (fields: object) => ({ themeScenes: { garden: { ...prefs, ...fields } } })
    expect(appSettingsPatchSchema.parse(patch({}))).toEqual(patch({}))
    for (const fields of [
      { selected: '../escape' },
      { image: 'assets/iris.png' },
      { size: 59 },
      { size: 121 },
      { intensity: 101 },
      { intensity: -1 },
      { intensity: 0.2 },
      { texture: 1 }
    ]) {
      expect(appSettingsPatchSchema.safeParse(patch(fields)).success).toBe(false)
    }
  })
})

describe('optional festival scene', () => {
  const words = { upper: '梅开万户春', lower: '瑞雪映千山', banner: 'Pi 纳福' }
  const preset = { ...words, id: 'spring', name: { 'en-US': 'Spring' } }
  const manifest = {
    presets: [preset],
    styles: ['imperial', 'snow'],
    defaults: { density: 'medium' }
  }
  const parse = (fields: object) =>
    themeSceneSchema.parse({ ...scene, festival: { ...manifest, ...fields } }).festival!
  const preferences = (festival: object) =>
    appSettingsPatchSchema.safeParse({
      themeScenes: {
        garden: {
          selected: 'iris',
          visible: true,
          size: 100,
          intensity: 90,
          texture: true,
          festival
        }
      }
    })
  it('merges pack defaults and saved values, preserving custom text across presets and modes', () => {
    const config = parse({})
    const initial = festivalPreferences(config)
    expect(initial).toMatchObject({
      preset: 'spring',
      style: 'imperial',
      font: 'default',
      density: 'medium',
      mode: 'grand',
      snow: true
    })
    const custom = { upper: 'Pi开发123', lower: '百川归大海', banner: '<b>喜</b>' }
    const saved = festivalPreferences(config, {
      custom,
      preset: 'custom',
      style: 'snow',
      font: 'brush',
      speed: 70
    })
    const draft = festivalVerse(config, saved)
    expect(draft).toEqual(custom)
    draft.upper = ''
    expect(saved.custom?.upper).toBe('Pi开发123')
    const changed = festivalPreferences(config, {
      ...saved,
      ...modeEffects('elegant'),
      preset: 'spring'
    })
    expect(changed).toMatchObject({
      custom,
      style: 'snow',
      font: 'brush',
      speed: 70,
      snow: false,
      fireworks: false
    })
    expect(festivalVerse(config, changed)).toEqual(words)
    expect(festivalPreferences(config, { preset: 'gone', style: 'paper' })).toEqual(initial)
    expect(festivalPreferences(config, { mode: 'elegant' }).waves).toBe(false)
    expect(preferences(saved).success).toBe(true)
    expect(preferences({ opacity: 10, color: '#fedCBa', speed: 150, scale: 120 }).success).toBe(
      true
    )
  })
  it('rejects unexpected keys, scripts as fields, invalid counts, text and effects', () => {
    for (const fields of [
      { presets: [] },
      { presets: [preset, preset] },
      { presets: [{ ...preset, id: 'custom' }] },
      { presets: [{ ...preset, banner: '春'.repeat(11) }] },
      { presets: [{ ...preset, upper: '   ' }] },
      { presets: [{ ...preset, lower: 'a\u202Eb' }] },
      { presets: [{ ...preset, css: 'display:none' }] },
      { styles: ['paper', 'paper'] },
      { styles: [] },
      { styles: ['unknown'] },
      { defaults: { speed: 151 } },
      { defaults: { snow: 'true' } },
      { script: 'example.js' }
    ])
      expect(() => parse(fields)).toThrow()
    for (const fields of [
      { color: 'red;display:none' },
      { color: '#abc' },
      { opacity: 0 },
      { opacity: 100.5 },
      { flakeSize: 166 },
      { speed: 49 },
      { font: 'url(https://example.org/font)' },
      { fontSize: 74 },
      { scale: 121 },
      { mode: 'unknown' },
      { density: 300 },
      { swing: 42 },
      { custom: { ...words, upper: '雪'.repeat(13) } },
      { custom: { ...words, banner: 'a\nb' } },
      { html: '<b />' }
    ])
      expect(preferences(fields).success).toBe(false)
  })
})

describe('local ambient tracks', () => {
  const track = {
    id: 'brook',
    name: scene.label,
    file: 'assets/audio/brook.mp3',
    gain: 30,
    license: 'CC0'
  }
  const manifest = (tracks: (typeof track)[]) =>
    validateThemePackManifest({
      ...pack,
      variants: [{ ...variant, scene: { ...scene, audio: { label: scene.label, tracks } } }]
    })
  it('requires each installed sound', () => {
    expect(declaredThemeAssets(manifest([track]))).toContain(track.file)
  })
  it('rejects duplicate voices and unbounded gain', () => {
    expect(() => manifest([track, track])).toThrow()
    expect(() => manifest([{ ...track, gain: 105 }])).toThrow()
  })
  it.each([
    '../a.mp3',
    'assets/audio/../a.mp3',
    'https://a.com/a.mp3',
    'assets/audio/a.wav',
    'assets/audio/a.mp3?b',
    'assets/audio/a%2fb.mp3'
  ])('rejects %s', (file) => {
    expect(() => manifest([{ ...track, file }])).toThrow()
  })
})
