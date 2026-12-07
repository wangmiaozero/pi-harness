/**
 * Image MIME handling shared by the image endpoints and the media output writer.
 *
 * Providers disagree on what they declare for a generated image: some answer
 * with the real image type, some with `application/octet-stream`, and some
 * serve an image whose bytes differ from the declared type. The bytes are the
 * only trustworthy source, so a saved file always gets the type its own
 * signature names.
 */

/** MIME types the media output writer can store, with the extension to use. */
const EXTENSIONS = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif']
])

export function imageFileExtension(mimeType: string): string | null {
  return EXTENSIONS.get(mimeType) ?? null
}

/** The image type the bytes themselves declare, or null when unrecognised. */
export function sniffImageMimeType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif'
  }
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    ((bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66) ||
      (bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x73))
  ) {
    return 'image/avif'
  }
  return null
}

/** Normalise a declared type such as `Image/PNG; charset=binary`. */
export function normalizeImageMimeType(declared: string | null | undefined): string | null {
  const normalized = (declared ?? '').split(';')[0]!.trim().toLowerCase()
  return EXTENSIONS.has(normalized) ? normalized : null
}

/**
 * The type to store for `bytes`. The signature wins; a declared type is only a
 * hint for formats this module cannot sniff. PNG is the last resort, matching
 * what the image endpoints already assume for an unrecognised payload.
 */
export function resolveImageMimeType(
  bytes: Uint8Array,
  declared?: string | null
): string {
  return sniffImageMimeType(bytes) ?? normalizeImageMimeType(declared) ?? 'image/png'
}
