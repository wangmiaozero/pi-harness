/**
 * `pi-media://` protocol — read-only playback for generated media and read-only
 * thumbnails of the reference images a video turn used.
 *
 * Videos are reachable only when the task store recorded them, and reference
 * images only when the turn cache indexed them; both are addressed by operation
 * id (never by caller-supplied paths), so the renderer can show media without
 * gaining filesystem access. Range requests are honoured so the player can
 * seek.
 */

import { protocol } from 'electron'
import { createReadStream, promises as fsp } from 'node:fs'
import { Readable } from 'node:stream'
import path from 'node:path'
import type { VideoService } from '../services/video/video-service'
import type { VideoTurnCache } from '../services/video/video-turn-cache'

export const MEDIA_PROTOCOL_SCHEME = 'pi-media'
export const MEDIA_PROTOCOL_HOST = 'video'
export const MEDIA_PROTOCOL_TURN_HOST = 'turn'

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
}

const OPERATION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function registerMediaProtocolScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_PROTOCOL_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
    }
  ])
}

export function registerMediaProtocolHandler(
  video: Pick<VideoService, 'savedFile'>,
  turnImages?: Pick<VideoTurnCache, 'get'>
): void {
  protocol.handle(MEDIA_PROTOCOL_SCHEME, async (request) => {
    const reference = parseMediaUrl(request.url)
    if (!reference) return new Response('Not found', { status: 404 })
    if (reference.host === MEDIA_PROTOCOL_TURN_HOST) {
      const image = await turnImages?.get(reference.operationId).catch(() => null)
      if (!image) return new Response('Not found', { status: 404 })
      const bytes = await fsp.readFile(image.file).catch(() => null)
      if (!bytes) return new Response('Not found', { status: 404 })
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': image.mimeType,
          'Content-Length': String(bytes.byteLength),
          'Cache-Control': 'no-store'
        }
      })
    }
    const saved = await video.savedFile(reference.operationId).catch(() => null)
    if (!saved) return new Response('Not found', { status: 404 })

    const stat = await fsp.stat(saved.file).catch(() => null)
    if (!stat?.isFile()) return new Response('Not found', { status: 404 })

    const contentType = CONTENT_TYPES[path.extname(saved.file).toLowerCase()] ?? 'video/mp4'
    const range = request.headers.get('range')
    if (!range) {
      return new Response(toStream(saved.file, 0, stat.size - 1), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(stat.size),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      })
    }

    const parsed = parseRange(range, stat.size)
    if (!parsed) {
      return new Response('Range not satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${stat.size}` }
      })
    }
    const { start, end } = parsed
    return new Response(toStream(saved.file, start, end), {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      }
    })
  })
}

function parseMediaUrl(url: string): { host: string; operationId: string } | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== `${MEDIA_PROTOCOL_SCHEME}:`) return null
  if (parsed.hostname !== MEDIA_PROTOCOL_HOST && parsed.hostname !== MEDIA_PROTOCOL_TURN_HOST)
    return null
  const operationId = parsed.pathname.replace(/^\/+/, '')
  return OPERATION_ID.test(operationId) ? { host: parsed.hostname, operationId } : null
}

function parseRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  let start: number
  let end: number
  if (!rawStart) {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd ? Number(rawEnd) : size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start < 0 || end >= size || start > end) return null
  return { start, end }
}

function toStream(file: string, start: number, end: number): ReadableStream {
  const node = createReadStream(file, { start, end })
  return Readable.toWeb(node) as unknown as ReadableStream
}
