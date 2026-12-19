import { effectScope } from 'vue'
import { it, expect, vi, afterEach } from 'vitest'
import { riverOptions, resetRiver, persistRiver } from './river'
import { themeSceneSchema } from '@shared/market/theme-scene'
afterEach(() => vi.unstubAllGlobals())
it('uses a bounded water mask and a bounded set of roof segments', () => {
  const label = { 'en-US': 'Canal' }
  const river = {
    seal: '水',
    labels: {},
    verses: [{ text: '雨', author: '', work: '' }],
    eaves: [
      [
        [12, 40],
        [13, 73]
      ]
    ]
  }
  const weather = {
    panes: [
      [
        [0, 61],
        [100, 61],
        [100, 100],
        [0, 100]
      ]
    ],
    lights: [],
    foliage: [],
    title: label,
    subtitle: label,
    river
  }
  const schema = themeSceneSchema.shape.weather
  expect(schema.parse(weather)).toEqual(weather)
  for (const broken of [
    { seal: '1234567' },
    {
      eaves: [
        [
          [0, -1],
          [0, 70]
        ]
      ]
    },
    { eaves: Array(17).fill(river.eaves[0]) },
    { verses: [] },
    { code: 'alert()' }
  ]) {
    expect(schema.safeParse({ ...weather, river: { ...river, ...broken } }).success).toBe(false)
  }
  expect(
    schema.safeParse({
      ...weather,
      panes: [
        [
          [0, 0],
          [1, 1]
        ]
      ]
    }).success
  ).toBe(false)
})
it('scopes saved options to a pack and detaches its watcher', () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => '{bad', setItem })
  const scope = effectScope()
  scope.run(() => persistRiver('water-test'))
  const o = riverOptions('water-test')
  o.boat = false
  expect(JSON.parse(setItem.mock.calls[0]![1]).boat).toBe(false)
  expect(riverOptions('another').boat).toBe(true)
  scope.stop()
  resetRiver('water-test')
  expect(o.boat).toBe(true)
  expect(setItem).toHaveBeenCalledOnce()
})
