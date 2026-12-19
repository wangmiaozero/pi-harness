import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parseMarketUrl } from '@shared/market/urls'
import { OFFICIAL_MARKET_SCOPE } from '@shared/market/package-name'
import { isThemeVectorFile, MARKET_FILE_EXTENSIONS } from './limits'

export const MARKET_PROTOCOL_SCHEME = 'pi-market'

const CONTENT_TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg'
}

export function installMarketProtocol(
  themeRoot: string,
  petRoot: string,
  preview?: (id: string) => Promise<Response>
): void {
  const themes = path.resolve(themeRoot)
  const pets = path.resolve(petRoot)
  const addons = path.resolve(themes, '../addons')
  protocol.handle(MARKET_PROTOCOL_SCHEME, async (request) => {
    const cover = /^pi-market:\/\/preview\/([a-f0-9]{64})\.webp$/.exec(request.url)
    if (cover && preview && request.method === 'GET') {
      try {
        return await preview(cover[1])
      } catch {
        return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } })
      }
    }
    const parsed = parseMarketUrl(request.url)
    if (!parsed) return new Response('not found', { status: 404 })
    const extension = path.extname(parsed.parts[parsed.parts.length - 1] ?? '').toLowerCase()
    const vector = parsed.kind === 'theme' && isThemeVectorFile(parsed.parts.join('/'))
    if (!vector && (!MARKET_FILE_EXTENSIONS.has(extension) || extension === '.json' || extension === '.md' || extension === '.txt')) {
      return new Response('not found', { status: 404 })
    }
    const base = parsed.kind === 'theme' ? themes : parsed.kind === 'addon' ? addons : pets
    const directory = parsed.kind === 'addon' ? encodeURIComponent(`${OFFICIAL_MARKET_SCOPE}/pet-${parsed.id}`) : parsed.id
    const file = path.resolve(base, directory, ...parsed.parts)
    if (file !== base && !file.startsWith(base + path.sep)) return new Response('not found', { status: 404 })
    try {
      const [realFile, realBase] = await Promise.all([fs.realpath(file), fs.realpath(base)])
      if (realFile !== path.join(realBase, directory, ...parsed.parts)) return new Response('not found', { status: 404 })
      const stat = await fs.lstat(file)
      if (!stat.isFile()) return new Response('not found', { status: 404 })
      const stream = createReadStream(file)
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream.on('data', (chunk: Buffer | string) => {
            controller.enqueue(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk))
          })
          stream.on('end', () => controller.close())
          stream.on('error', (error) => controller.error(error))
        },
        cancel() {
          stream.destroy()
        }
      })
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': CONTENT_TYPES[extension] ?? 'application/octet-stream',
          'content-length': String(stat.size),
          'cache-control': 'private, max-age=86400',
          'access-control-allow-origin': '*',
          ...(vector ? {
            'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
            'x-content-type-options': 'nosniff'
          } : {})
        }
      })
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
}
