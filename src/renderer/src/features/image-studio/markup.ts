/** A point in image pixels. */
export interface MarkPoint {
  x: number
  y: number
}

export interface ImageMark {
  id: string
  kind: 'brush' | 'pin' | 'rectangle' | 'ellipse'
  /** Brush strokes, one point for a pin, or two opposite corners for a shape. */
  strokes: MarkPoint[][]
  /** Brush diameter in image pixels. */
  size: number
  note: string
}

export interface MarkBounds {
  left: number
  top: number
  right: number
  bottom: number
}

/** Pins mark a spot rather than an area, so the edit area around them is a circle of this share of the shorter image side. */
const PIN_RADIUS = 0.08

export function pinRadius(width: number, height: number): number {
  return Math.round(Math.min(width, height) * PIN_RADIUS)
}

export function markAnchor(mark: ImageMark): MarkPoint {
  return mark.strokes[0]?.[0] ?? { x: 0, y: 0 }
}

export function markBounds(mark: ImageMark, width: number, height: number): MarkBounds {
  const reach = mark.kind === 'pin'
    ? pinRadius(width, height)
    : mark.kind === 'brush' ? mark.size / 2 : 0
  const points = mark.strokes.flat()
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return {
    left: Math.max(0, Math.min(...xs) - reach),
    top: Math.max(0, Math.min(...ys) - reach),
    right: Math.min(width, Math.max(...xs) + reach),
    bottom: Math.min(height, Math.max(...ys) + reach)
  }
}

/** The brush mark a new stroke starting at this point continues, if it touches one. */
export function brushMarkAt(
  marks: readonly ImageMark[],
  point: MarkPoint,
  brushSize: number
): ImageMark | undefined {
  return [...marks]
    .reverse()
    .find(
      (mark) =>
        mark.kind === 'brush' &&
        mark.strokes.some((stroke) =>
          stroke.some(
            (candidate) =>
              Math.hypot(candidate.x - point.x, candidate.y - point.y) <=
              (mark.size + brushSize) / 2
          )
        )
    )
}

function regionName(x: number, y: number): string {
  const column = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : ''
  const row = y < 1 / 3 ? 'top' : y > 2 / 3 ? 'bottom' : ''
  if (!row && !column) return 'center'
  return [row, column].filter(Boolean).join(' ')
}

const percent = (value: number) => Math.round(value * 100)

export function describeMark(mark: ImageMark, width: number, height: number): string {
  if (mark.kind === 'pin') {
    const point = markAnchor(mark)
    return `Spot at the ${regionName(point.x / width, point.y / height)} (x ${percent(point.x / width)}%, y ${percent(point.y / height)}% of the image)`
  }
  const bounds = markBounds(mark, width, height)
  const centerX = (bounds.left + bounds.right) / 2 / width
  const centerY = (bounds.top + bounds.bottom) / 2 / height
  const label = { brush: 'Painted area', rectangle: 'Rectangular area', ellipse: 'Oval area' }[mark.kind]
  return `${label} at the ${regionName(centerX, centerY)} (x ${percent(bounds.left / width)}–${percent(bounds.right / width)}%, y ${percent(bounds.top / height)}–${percent(bounds.bottom / height)}% of the image)`
}

/** The edit prompt sent to the image model: the instruction plus where and what to change. */
export function buildEditPrompt(
  instruction: string,
  marks: readonly ImageMark[],
  width: number,
  height: number
): string {
  const text = instruction.trim()
  if (!marks.length) return text
  const lines = marks.map(
    (mark, index) =>
      `${index + 1}. ${describeMark(mark, width, height)}: ${mark.note.trim() || 'apply the requested change here.'}`
  )
  return [
    text || 'Edit the image as described for each marked area.',
    '',
    'Marked areas:',
    ...lines,
    '',
    'Change only the marked areas. Keep everything else in the image exactly the same, including composition, lighting, colors, and style.'
  ].join('\n')
}

/** The short prompt shown in the library for an edit. */
export function editDisplayPrompt(instruction: string, marks: readonly ImageMark[]): string {
  return (
    instruction.trim() ||
    marks
      .map((mark) => mark.note.trim())
      .filter(Boolean)
      .join('; ')
  )
}

/** An edit mask in GPT image format: transparent where the image may change, opaque elsewhere. */
export function renderMarkMask(
  marks: readonly ImageMark[],
  width: number,
  height: number
): { mimeType: 'image/png'; base64: string } {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Mask rendering unavailable')
  context.fillStyle = '#000'
  context.fillRect(0, 0, width, height)
  context.globalCompositeOperation = 'destination-out'
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const mark of marks) {
    if (mark.kind === 'rectangle' || mark.kind === 'ellipse') {
      const { left, top, right, bottom } = markBounds(mark, width, height)
      const rx = (right - left) / 2
      const ry = (bottom - top) / 2
      if (mark.kind === 'rectangle') context.fillRect(left, top, rx * 2, ry * 2)
      else {
        context.beginPath()
        context.ellipse(left + rx, top + ry, rx, ry, 0, 0, Math.PI * 2)
        context.fill()
      }
      continue
    }
    for (const stroke of mark.strokes) {
      const radius = mark.kind === 'pin' ? pinRadius(width, height) : mark.size / 2
      if (stroke.length === 1 || mark.kind === 'pin') {
        const [point] = stroke
        context.beginPath()
        context.arc(point.x, point.y, radius, 0, Math.PI * 2)
        context.fill()
        continue
      }
      context.lineWidth = mark.size
      context.beginPath()
      context.moveTo(stroke[0].x, stroke[0].y)
      for (const point of stroke.slice(1)) context.lineTo(point.x, point.y)
      context.stroke()
    }
  }
  const dataUrl = canvas.toDataURL('image/png')
  return { mimeType: 'image/png', base64: dataUrl.slice(dataUrl.indexOf(',') + 1) }
}
