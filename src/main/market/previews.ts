import { MARKET_LIMITS } from './limits'

type Cover = Uint8Array<ArrayBuffer>

/** Card remounts share in-flight downloads and a bounded cache of release screenshots. */
export class MarketPreviews {
  private readonly cached = new Map<string, Cover>()
  private readonly pending = new Map<string, Promise<Cover>>()
  private bytes = 0

  async load(
    url: string,
    fetcher: typeof fetch,
    checkRedirect: (url: string) => void
  ): Promise<Response> {
    let cover = this.cached.get(url)
    if (!cover) {
      let request = this.pending.get(url)
      if (!request) {
        request = downloadCover(url, fetcher, checkRedirect)
          .then((image) => {
            this.bytes += image.byteLength
            for (const [key, oldest] of this.cached) {
              if (this.bytes <= MARKET_LIMITS.previewCacheBytes) break
              this.cached.delete(key)
              this.bytes -= oldest.byteLength
            }
            this.cached.set(url, image)
            return image
          })
          .finally(() => this.pending.delete(url))
        this.pending.set(url, request)
      }
      cover = await request
    }
    return new Response(cover, {
      headers: {
        'content-type': 'image/webp',
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff'
      }
    })
  }
}

async function downloadCover(
  url: string,
  fetcher: typeof fetch,
  checkRedirect: (url: string) => void
): Promise<Cover> {
  if (!new URL(url).pathname.endsWith('.webp')) throw new Error('Invalid preview path')
  const signal = AbortSignal.timeout(MARKET_LIMITS.requestTimeoutMs)
  const limit = MARKET_LIMITS.maxPreviewBytes
  for (let hop = 0; hop < 5; hop++) {
    if (hop) checkRedirect(url)
    const response = await fetcher(url, { redirect: 'manual', credentials: 'omit', signal })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      url = new URL(location, url).href
      continue
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      throw new Error('Invalid preview response')
    }
    const chunks: Uint8Array[] = []
    let length = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) {
        await reader.cancel()
        throw new Error('Preview exceeds the size limit')
      }
      chunks.push(value)
    }
    const data = Buffer.concat(chunks, length)
    if (
      data.length >= 25 &&
      data.toString('latin1', 0, 4) === 'RIFF' &&
      data.readUInt32LE(4) + 8 === data.length &&
      data.toString('latin1', 8, 12) === 'WEBP'
    ) {
      return data
    }
    throw new Error('Invalid preview image')
  }
  throw new Error('Too many preview redirects')
}
