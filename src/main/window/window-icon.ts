/**
 * Windows window-icon (.ico) generation.
 *
 * Windows draws a window's taskbar button from the icon resource attached to
 * the window. A 1024px PNG is downscaled by the shell itself, and on some
 * systems that path falls back to the runtime's own icon. A multi-size `.ico`
 * carries the exact 16/24/32/48 pixel images the shell asks for, so the
 * Pi-Harness icon is used at every scale. The renderer never sees this file;
 * it is written into the app's own userData cache.
 */

import { nativeImage } from 'electron'

/** Tray-sized bitmap sizes the Windows shell requests for a window button. */
export const WINDOW_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256] as const

/** An ICO container holds at most 256×256 per image, stored as a PNG payload. */
const ICO_MAX_SIDE = 256

export interface IcoImage {
  size: number
  png: Buffer
}

function readUInt16LE(buffer: Buffer, offset: number): number {
  return buffer.readUInt16LE(offset)
}

function writeUInt16LE(value: number): Buffer {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value)
  return buffer
}

function writeUInt32LE(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value)
  return buffer
}

/**
 * A directory entry stores 256 as 0: the field is one byte and every value is
 * a fraction of 256.
 */
function directorySide(size: number): number {
  return size >= ICO_MAX_SIDE ? 0 : size
}

/** Builds an ICO container from square PNG payloads. Pure and unit-testable. */
export function buildIco(images: IcoImage[]): Buffer {
  const usable = images.filter((image) => image.png.length > 0 && image.size > 0)
  if (!usable.length) throw new Error('An ICO needs at least one image')
  const header = Buffer.concat([writeUInt16LE(0), writeUInt16LE(1), writeUInt16LE(usable.length)])
  const entries: Buffer[] = []
  const payloads: Buffer[] = []
  let offset = header.length + usable.length * 16
  for (const image of [...usable].sort((a, b) => a.size - b.size)) {
    const side = Math.min(image.size, ICO_MAX_SIDE)
    entries.push(
      Buffer.concat([
        Buffer.from([directorySide(side), directorySide(side), 0, 0]),
        writeUInt16LE(1),
        writeUInt16LE(32),
        writeUInt32LE(image.png.length),
        writeUInt32LE(offset)
      ])
    )
    payloads.push(image.png)
    offset += image.png.length
  }
  return Buffer.concat([header, ...entries, ...payloads])
}

/** Renders one square PNG payload per requested size from a source image. */
export function iconPngSizes(
  source: { isEmpty(): boolean; resize(options: { width: number; height: number }): { toPNG(): Buffer } },
  sizes: readonly number[] = WINDOW_ICON_SIZES
): IcoImage[] {
  if (source.isEmpty()) return []
  return sizes.map((size) => ({
    size,
    png: source
      .resize({ width: Math.min(size, ICO_MAX_SIDE), height: Math.min(size, ICO_MAX_SIDE) })
      .toPNG()
  }))
}

/** Loads `sourcePath` and renders it as a multi-size ICO container. */
export function windowIconFromPath(sourcePath: string): Buffer | null {
  const source = nativeImage.createFromPath(sourcePath)
  const images = iconPngSizes(source)
  if (!images.length) return null
  return buildIco(images)
}

/** True when `buffer` is an ICO container (used to reject empty payloads). */
export function isIcoBuffer(buffer: Buffer): boolean {
  return (
    buffer.length > 6 && readUInt16LE(buffer, 0) === 0 && readUInt16LE(buffer, 2) === 1
  )
}
