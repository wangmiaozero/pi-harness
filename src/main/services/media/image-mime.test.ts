import { describe, expect, it } from 'vitest'
import {
  imageFileExtension,
  normalizeImageMimeType,
  resolveImageMimeType,
  sniffImageMimeType
} from './image-mime'

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])
const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
const avif = Uint8Array.from([
  0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0
])

describe('image-mime', () => {
  it('names the type from the bytes', () => {
    expect(sniffImageMimeType(png)).toBe('image/png')
    expect(sniffImageMimeType(jpeg)).toBe('image/jpeg')
    expect(sniffImageMimeType(gif)).toBe('image/gif')
    expect(sniffImageMimeType(webp)).toBe('image/webp')
    expect(sniffImageMimeType(avif)).toBe('image/avif')
    expect(sniffImageMimeType(Uint8Array.from([1, 2, 3, 4]))).toBeNull()
  })

  it('normalizes a declared header to a storable type', () => {
    expect(normalizeImageMimeType('image/png')).toBe('image/png')
    expect(normalizeImageMimeType(' Image/PNG ; charset=binary')).toBe('image/png')
    expect(normalizeImageMimeType('application/octet-stream')).toBeNull()
    expect(normalizeImageMimeType('image/svg+xml')).toBeNull()
    expect(normalizeImageMimeType(undefined)).toBeNull()
  })

  it('trusts the bytes over a wrong or generic declaration', () => {
    expect(resolveImageMimeType(png, 'application/octet-stream')).toBe('image/png')
    expect(resolveImageMimeType(jpeg, 'image/png')).toBe('image/jpeg')
    expect(resolveImageMimeType(gif, null)).toBe('image/gif')
  })

  it('uses a declable type the bytes cannot name, else png', () => {
    const unknown = Uint8Array.from([1, 2, 3, 4])
    expect(resolveImageMimeType(unknown, 'image/webp')).toBe('image/webp')
    expect(resolveImageMimeType(unknown, 'application/octet-stream')).toBe('image/png')
    expect(resolveImageMimeType(unknown)).toBe('image/png')
  })

  it('maps a storable type to a file extension and refuses the rest', () => {
    expect(imageFileExtension('image/png')).toBe('png')
    expect(imageFileExtension('image/jpeg')).toBe('jpg')
    expect(imageFileExtension('image/avif')).toBe('avif')
    expect(imageFileExtension('image/svg+xml')).toBeNull()
    expect(imageFileExtension('toString')).toBeNull()
  })
})
