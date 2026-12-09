/**
 * Reference-image cache for video turns.
 *
 * The video task store holds only what a restart needs to poll and download a
 * paid task, so it never keeps image bytes. The user's side of a turn (prompt +
 * reference image) is renderer state, and this cache is where its image lives:
 * the bytes are files under the app's user-data directory and `index.json` is
 * the file index the renderer addresses them through, by operation id.
 *
 * The index is the only trusted source of file names: a request can never name
 * a path, so the cache cannot be used to read or overwrite anything else.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

const SCHEMA_VERSION = 1
const DEFAULT_MAX_ENTRIES = 200
const MAX_BYTES = 1_000_000

const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp'
}

export interface VideoTurnImageInput {
  operationId: string
  mimeType: string
  base64: string
}

interface IndexEntry {
  file: string
  mimeType: string
  createdAt: number
}

interface IndexFile {
  schemaVersion: 1
  entries: Record<string, IndexEntry>
}

export interface CachedTurnImage {
  file: string
  mimeType: string
}

const OPERATION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export class VideoTurnCacheError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VideoTurnCacheError'
  }
}

export class VideoTurnCache {
  /** Loaded index plus a serial queue, so two saves cannot interleave. */
  private index: IndexFile | null = null
  private queue: Promise<unknown> = Promise.resolve()
  /** Strictly increasing, so "newest wins" never depends on clock ties. */
  private lastCreatedAt = 0

  constructor(
    private readonly directory: string,
    private readonly maxEntries = DEFAULT_MAX_ENTRIES
  ) {}

  async init(): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 })
    await this.load()
  }

  /** Replaces the reference image of a turn; one image per operation. */
  save(input: VideoTurnImageInput): Promise<void> {
    return this.serialize(async () => {
      if (!OPERATION_ID.test(input.operationId)) throw new VideoTurnCacheError('Invalid operation id')
      const extension = EXTENSIONS[input.mimeType]
      if (!extension) throw new VideoTurnCacheError('Unsupported image type')
      const bytes = Buffer.from(input.base64, 'base64')
      if (!bytes.length) throw new VideoTurnCacheError('Empty image')
      if (bytes.length > MAX_BYTES) throw new VideoTurnCacheError('Image is too large to cache')

      const index = await this.load()
      const file = `${input.operationId}${extension}`
      const previous = index.entries[input.operationId]?.file
      await fs.mkdir(this.directory, { recursive: true, mode: 0o700 })
      await fs.writeFile(path.join(this.directory, file), bytes, { mode: 0o600 })
      if (previous && previous !== file) await this.remove(previous)
      this.lastCreatedAt = Math.max(Date.now(), this.lastCreatedAt + 1)
      index.entries[input.operationId] = {
        file,
        mimeType: input.mimeType,
        createdAt: this.lastCreatedAt
      }
      await this.prune(index)
      await this.persist(index)
    })
  }

  /** Resolves an indexed image; a missing file is reported as no image. */
  async get(operationId: string): Promise<CachedTurnImage | null> {
    if (!OPERATION_ID.test(operationId)) return null
    const index = await this.load()
    const entry = index.entries[operationId]
    if (!entry) return null
    const stat = await fs.stat(path.join(this.directory, entry.file)).catch(() => null)
    if (!stat?.isFile()) return null
    return { file: path.join(this.directory, entry.file), mimeType: entry.mimeType }
  }

  private serialize<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run)
    this.queue = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private async load(): Promise<IndexFile> {
    if (this.index) return this.index
    const raw = await fs.readFile(path.join(this.directory, 'index.json'), 'utf8').catch(() => '')
    const parsed = parseIndex(raw)
    this.index =
      parsed.schemaVersion === SCHEMA_VERSION && parsed.entries && typeof parsed.entries === 'object'
        ? { schemaVersion: SCHEMA_VERSION, entries: parsed.entries }
        : { schemaVersion: SCHEMA_VERSION, entries: {} }
    this.lastCreatedAt = Object.values(this.index.entries).reduce(
      (latest, entry) => Math.max(latest, entry.createdAt),
      0
    )
    return this.index
  }

  /** Keeps the index bounded: the oldest turns lose only their thumbnail. */
  private async prune(index: IndexFile): Promise<void> {
    const entries = Object.entries(index.entries).sort((a, b) => b[1].createdAt - a[1].createdAt)
    for (const [operationId, entry] of entries.slice(this.maxEntries)) {
      await this.remove(entry.file)
      delete index.entries[operationId]
    }
  }

  private async remove(file: string): Promise<void> {
    await fs.rm(path.join(this.directory, file), { force: true }).catch(() => undefined)
  }

  private async persist(index: IndexFile): Promise<void> {
    const target = path.join(this.directory, 'index.json')
    const temporary = path.join(this.directory, `.index.${process.pid}.${Date.now()}.tmp`)
    await fs.writeFile(temporary, JSON.stringify(index, null, 2), { mode: 0o600 })
    await fs.rename(temporary, target)
  }
}

/** A corrupt index costs the thumbnails, never the videos themselves. */
function parseIndex(raw: string): Partial<IndexFile> {
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Partial<IndexFile>
  } catch {
    return {}
  }
}
