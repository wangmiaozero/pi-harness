import paperStyle from './usage-slip.css?inline'

// Capture only the self-contained paper, including rows outside the dialog's viewport.
// XMLSerializer escapes provider/model labels. The QR code is a bundled data URI.
export async function downloadReceipt(paper: HTMLElement): Promise<void> {
  const width = paper.offsetWidth
  const height = paper.offsetHeight + 6 // serrated edge
  const scale = Math.min(3, 32000 / height)
  if (!width || !height || scale < 1) throw new Error('Invalid receipt dimensions')

  const markup = new XMLSerializer().serializeToString(paper)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">
    <foreignObject width="100%" height="100%">
      <div xmlns="http://www.w3.org/1999/xhtml"><style>${paperStyle}</style>${markup}</div>
    </foreignObject></svg>`
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(image, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Receipt export failed')

  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `pi-harness-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
  try {
    link.click()
  } finally {
    URL.revokeObjectURL(link.href)
  }
}
