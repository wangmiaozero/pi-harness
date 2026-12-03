const seriesPattern = /^(?:bar|line)\s+\[([^\]]+)\]$/
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const categoriesPattern = /^(x-axis\s+(?:"[^"]*"\s*)?)\[([^\]]+)\]$/
const rangePattern =
  /^(x-axis|y-axis)\s+(?:"[^"]*"\s+)?(-?\d+(?:\.\d+)?)\s*-->\s*(-?\d+(?:\.\d+)?)$/
const titlePattern = /^(title|y-axis)\s+("[^"]+"|[^\s"]+)$/

/** Keep the source visible when the renderer would omit a series or plot invalid numbers. */
export function prepareMermaidXYChart(header: string, lines: readonly string[]): string {
  const normalized = [header]
  const seriesLengths: number[] = []
  let categoryCount: number | undefined
  let yRange: [number, number] | undefined
  let minimum = Infinity
  let maximum = -Infinity

  for (const line of lines) {
    const series = seriesPattern.exec(line)
    const categories = categoriesPattern.exec(line)
    const range = rangePattern.exec(line)
    const title = titlePattern.exec(line)

    if (series) {
      const values = series[1].split(',').map((value) => value.trim())
      for (const value of values) {
        const point = Number(value)
        if (!numberPattern.test(value) || !Number.isFinite(point)) return ''
        minimum = Math.min(minimum, point)
        maximum = Math.max(maximum, point)
      }
      seriesLengths.push(values.length)
      normalized.push(line)
    } else if (categories) {
      const labels = categories[2]
        .split(',')
        .map((label) => label.trim().replace(/^"([^"]+)"$/, '$1'))
      if (labels.some((label) => !label || label.includes('"'))) return ''
      categoryCount = labels.length
      normalized.push(`${categories[1]}[${labels.join(', ')}]`)
    } else if (range) {
      const start = Number(range[2])
      const end = Number(range[3])
      if (end <= start || !Number.isFinite(end - start)) return ''
      if (range[1] === 'y-axis') yRange = [start, end]
      normalized.push(line)
    } else if (title) {
      const label = title[2].startsWith('"') ? title[2] : `"${title[2]}"`
      normalized.push(`${title[1]} ${label}`)
    } else {
      return ''
    }
  }

  const pointCount = categoryCount ?? seriesLengths[0]
  if (!seriesLengths.length || seriesLengths.some((length) => length !== pointCount)) return ''

  // The renderer pads its automatic Y range. Its tick step must still advance at either end.
  const padding = (maximum - minimum || 1) * 0.1
  const [start, end] = yRange ?? [minimum - padding, maximum + padding]
  const span = end - start
  const resolution = Math.max(Math.abs(start), Math.abs(end)) * Number.EPSILON
  if (!Number.isFinite(span) || span / 10 <= Math.max(resolution, Number.MIN_VALUE)) return ''

  return normalized.join('\n')
}
