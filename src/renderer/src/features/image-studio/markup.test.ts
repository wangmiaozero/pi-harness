import { describe, expect, it } from 'vitest'
import {
  brushMarkAt,
  buildEditPrompt,
  editDisplayPrompt,
  markBounds,
  type ImageMark
} from './markup'

const brush = (id: string, points: [number, number][], note = '', size = 40): ImageMark => ({
  id,
  kind: 'brush',
  strokes: [points.map(([x, y]) => ({ x, y }))],
  size,
  note
})
const pin = (id: string, x: number, y: number, note = ''): ImageMark => ({
  id,
  kind: 'pin',
  strokes: [[{ x, y }]],
  size: 0,
  note
})

describe('image markup', () => {
  it('measures brush areas including the brush radius and clamps them to the image', () => {
    expect(markBounds(brush('a', [[10, 300], [200, 360]]), 1000, 500)).toEqual({
      left: 0,
      top: 280,
      right: 220,
      bottom: 380
    })
  })

  it('continues the touched brush mark and starts a new one elsewhere', () => {
    const marks = [brush('a', [[100, 100]]), brush('b', [[600, 600]])]
    expect(brushMarkAt(marks, { x: 130, y: 100 }, 30)?.id).toBe('a')
    expect(brushMarkAt(marks, { x: 300, y: 300 }, 30)).toBeUndefined()
    expect(brushMarkAt([pin('p', 100, 100)], { x: 100, y: 100 }, 30)).toBeUndefined()
  })

  it('tells the model where each numbered mark is and what to change there', () => {
    const prompt = buildEditPrompt(
      ' Make it feel like late afternoon ',
      [brush('a', [[100, 80], [260, 160]], 'Replace the sky with warm clouds'), pin('b', 500, 500)],
      1000,
      1000
    )
    expect(prompt).toBe(
      [
        'Make it feel like late afternoon',
        '',
        'Marked areas:',
        '1. Painted area at the top left (x 8–28%, y 6–18% of the image): Replace the sky with warm clouds',
        '2. Spot at the center (x 50%, y 50% of the image): apply the requested change here.',
        '',
        'Change only the marked areas. Keep everything else in the image exactly the same, including composition, lighting, colors, and style.'
      ].join('\n')
    )
  })

  it('sends the plain instruction when nothing is marked', () => {
    expect(buildEditPrompt(' Add warmer light ', [], 100, 100)).toBe('Add warmer light')
  })

  it('uses the mark notes as the library prompt when there is no instruction', () => {
    expect(editDisplayPrompt('', [pin('a', 1, 1, 'Add a moon'), pin('b', 2, 2, ' ')])).toBe(
      'Add a moon'
    )
    expect(editDisplayPrompt(' Brighter ', [pin('a', 1, 1, 'Add a moon')])).toBe('Brighter')
  })
})
