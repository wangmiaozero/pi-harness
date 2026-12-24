function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end))
}

function fileTypeBox(bytes: Uint8Array, fileSize: number) {
  if (bytes.length < 8 || ascii(bytes, 4, 8) !== 'ftyp') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const extended = view.getUint32(0) === 1
  if (extended && bytes.length < 16) return null
  const start = extended ? 16 : 8
  const end = extended ? Number(view.getBigUint64(8)) : view.getUint32(0)
  if (end < start + 8 || end > fileSize || end % 4 !== 0) return null
  return { start, end }
}

export const IMAGE_HEADER_BYTES = 24

/** The first file-type box contains the major and compatible ISO BMFF brands. */
export function imageHeaderSize(bytes: Uint8Array, fileSize: number): number {
  return fileTypeBox(bytes, fileSize)?.end ?? bytes.length
}

/** Return a type only when the bytes identify a supported image format. */
export function detectImageMimeType(bytes: Uint8Array): string | undefined {
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 14) === 'WEBPVP') return 'image/webp'
  if (['GIF87a', 'GIF89a'].includes(ascii(bytes, 0, 6))) return 'image/gif'

  const box = fileTypeBox(bytes, bytes.length)
  if (box) {
    const avifBrand = (offset: number) =>
      ['avif', 'avis'].includes(ascii(bytes, offset, offset + 4))
    if (avifBrand(box.start)) return 'image/avif'
    // Skip the four-byte minor version between the major and compatible brands.
    for (let offset = box.start + 8; offset < box.end; offset += 4) {
      if (avifBrand(offset)) return 'image/avif'
    }
  }
  return undefined
}
