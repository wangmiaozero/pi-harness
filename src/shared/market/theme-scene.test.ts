import { describe, expect, it } from 'vitest'
import { appSettingsPatchSchema } from '../schemas/ipc'
import { declaredThemeAssets, validateThemePackManifest } from './theme-manifest'
import { themeSceneSchema } from './theme-scene'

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
