import { expect, it } from 'vitest'
import { prepareMermaidXYChart } from './mermaid-xy-chart'

it('keeps numeric data and normalizes category labels and single-word titles', () => {
  expect(
    prepareMermaidXYChart('xychart-beta horizontal', [
      'title 收入',
      'x-axis ["第一季度", "第二季度"]',
      'y-axis "金额" -10 --> 30',
      'bar [-2.3, 0]',
      'line [0, +2e1]'
    ])
  ).toBe(
    [
      'xychart-beta horizontal',
      'title "收入"',
      'x-axis [第一季度, 第二季度]',
      'y-axis "金额" -10 --> 30',
      'bar [-2.3, 0]',
      'line [0, +2e1]'
    ].join('\n')
  )
})

it.each([
  ['bar [12, 16]', 'line [14, invalid]'],
  ['x-axis [A, B]', 'bar [1, 2, 3]'],
  ['bar [1, 2]', 'line "Trend" [3, 4]'],
  ['title "No data"'],
  ['bar [10000000000000000, 10000000000000002]'],
  ['y-axis 10000000000000000 --> 10000000000000002', 'bar [1, 2]']
])('falls back to the source for an unsupported or invalid chart (%j)', (...lines) => {
  expect(prepareMermaidXYChart('xychart', lines)).toBe('')
})
