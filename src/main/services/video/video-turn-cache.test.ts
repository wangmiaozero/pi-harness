import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VideoTurnCache } from './video-turn-cache'

/**
 * Reference images live in a user-data cache: the bytes are files and
 * `index.json` is the only thing that names them. Nothing a caller sends can
 * escape that directory.
 */

const operationId = '11111111-1111-4111-8111-111111111111'
const otherId = '22222222-2222-4222-8222-222222222222'

let directory = ''
let cache: VideoTurnCache

beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-video-turn-cache-'))
  cache = new VideoTurnCache(directory, 2)
  await cache.init()
})

afterEach(async () => {
  await fs.rm(directory, { recursive: true, force: true })
})

describe('video turn reference cache', () => {
  it('writes the image as a file and records it in the index', async () => {
    await cache.save({ operationId, mimeType: 'image/jpeg', base64: 'AAAA' })

    const saved = await cache.get(operationId)
    expect(saved?.mimeType).toBe('image/jpeg')
    expect(path.dirname(saved!.file)).toBe(directory)
    expect((await fs.readFile(saved!.file)).toString('base64')).toBe('AAAA')

    const index = JSON.parse(await fs.readFile(path.join(directory, 'index.json'), 'utf8'))
    expect(index).toMatchObject({
      schemaVersion: 1,
      entries: {
        [operationId]: { file: `${operationId}.jpg`, mimeType: 'image/jpeg' }
      }
    })
  })

  it('replaces the file when the same turn is cached with another type', async () => {
    await cache.save({ operationId, mimeType: 'image/jpeg', base64: 'AAAA' })
    await cache.save({ operationId, mimeType: 'image/png', base64: 'BBBB' })

    const saved = await cache.get(operationId)
    expect(path.basename(saved!.file)).toBe(`${operationId}.png`)
    expect(await fs.readdir(directory)).toEqual([`${operationId}.png`, 'index.json'])
  })

  it('rejects anything that is not an indexed image type', async () => {
    await expect(
      cache.save({ operationId: '../../etc/passwd', mimeType: 'image/png', base64: 'AAAA' })
    ).rejects.toThrow('Invalid operation id')
    await expect(
      cache.save({ operationId, mimeType: 'image/gif', base64: 'AAAA' })
    ).rejects.toThrow('Unsupported image type')
    await expect(
      cache.save({ operationId, mimeType: 'image/png', base64: '' })
    ).rejects.toThrow('Empty image')
    // A rejected write leaves no index entry behind.
    await expect(cache.get(operationId)).resolves.toBeNull()
  })

  it('reports a pruned or deleted file as no image', async () => {
    await cache.save({ operationId, mimeType: 'image/png', base64: 'AAAA' })
    await fs.rm(path.join(directory, `${operationId}.png`))

    await expect(cache.get(operationId)).resolves.toBeNull()
  })

  it('keeps the newest thumbnails when the cache is bounded', async () => {
    await cache.save({ operationId, mimeType: 'image/png', base64: 'AAAA' })
    await cache.save({ operationId: otherId, mimeType: 'image/png', base64: 'BBBB' })
    const newest = '33333333-3333-4333-8333-333333333333'
    await cache.save({ operationId: newest, mimeType: 'image/png', base64: 'CCCC' })

    await expect(cache.get(operationId)).resolves.toBeNull()
    await expect(cache.get(otherId)).resolves.not.toBeNull()
    const files = await fs.readdir(directory)
    expect(files).not.toContain(`${operationId}.png`)
  })
})
