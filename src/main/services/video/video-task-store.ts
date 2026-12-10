/**
 * Video task store — the recovery source of truth for paid generations.
 *
 * One JSON file per operation, written atomically (temp file + rename) behind a
 * directory lock so two concurrent submits cannot both claim the same
 * fingerprint. Records never contain prompts, credentials or media bytes: a
 * restart needs the upstream task id and the route shape, nothing else.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  OpenAiVideoReferenceForm,
  VideoCustomJsonConfig,
  VideoMode,
  VideoNextAction,
  VideoOutputTarget,
  VideoProtocolId,
  VideoTaskStatus,
  VideoSubmitShape,
  VideoUpstreamStatus,
  VideoFailedStage
} from '@shared/video/types'

const SCHEMA_VERSION = 1

export interface VideoTaskRecord {
  schemaVersion: 1
  operationId: string
  fingerprint: string
  providerKey: string
  modelId: string
  mode: VideoMode
  /** Route shape needed to poll again after a restart. */
  route: {
    protocol: VideoProtocolId
    customJson?: VideoCustomJsonConfig
    /** How the create request carried the reference image (`openai-videos`). */
    openaiReference?: OpenAiVideoReferenceForm
  }
  taskId: string | null
  /** Media session the artifact belongs to; absent on records from older builds. */
  sessionId?: string
  /** Set once a create POST was sent, even if its outcome is unknown. */
  submitted: boolean
  status: VideoTaskStatus
  lastKnownStatus: VideoUpstreamStatus
  progress: number | null
  failedStage: VideoFailedStage | null
  message: string | null
  error: string | null
  nextAction: VideoNextAction
  /** Field names the create request carried; never values. */
  submit?: VideoSubmitShape | null
  savedTo: string | null
  bytes: number | null
  mediaUrl: string | null
  /** Chosen destination on the media page; a download retry must reuse it. */
  target?: VideoOutputTarget
  createdAt: number
  updatedAt: number
}

export type VideoTaskDraft = Omit<VideoTaskRecord, 'schemaVersion' | 'updatedAt'> & {
  updatedAt?: number
}

const FORBIDDEN = [
  /api[-_]?key/i,
  /authorization/i,
  /\bBearer\s+[A-Za-z0-9._-]{8,}/i,
  /\bsk-[A-Za-z0-9]{8,}/,
  /\bdata:[a-z]+\/[a-z0-9.+-]+;base64,/i,
  /"token"\s*:/i
]

export class VideoTaskStoreError extends Error {
  constructor(
    message: string,
    readonly code: 'ERR_VIDEO_TASK_CORRUPT' | 'ERR_VIDEO_TASK_LOCKED'
  ) {
    super(message)
    this.name = 'VideoTaskStoreError'
  }
}

export class VideoTaskStore {
  constructor(private readonly directory: string) {}

  async init(): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 })
  }

  private file(operationId: string): string {
    return path.join(this.directory, `${operationId}.json`)
  }

  async get(operationId: string): Promise<VideoTaskRecord | null> {
    let raw: string
    try {
      raw = await fs.readFile(this.file(operationId), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as VideoTaskRecord
      if (parsed.schemaVersion !== SCHEMA_VERSION || parsed.operationId !== operationId)
        throw new Error('schema mismatch')
      return parsed
    } catch {
      throw new VideoTaskStoreError(
        `Video task record is unreadable: ${operationId}`,
        'ERR_VIDEO_TASK_CORRUPT'
      )
    }
  }

  async list(limit = 50): Promise<VideoTaskRecord[]> {
    await this.init()
    const entries = await fs.readdir(this.directory).catch(() => [] as string[])
    const records: VideoTaskRecord[] = []
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue
      const operationId = entry.slice(0, -'.json'.length)
      try {
        const record = await this.get(operationId)
        if (record) records.push(record)
      } catch {
        // A corrupt record must not hide the rest of the list.
      }
    }
    return records.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit)
  }

  async findByTaskId(taskId: string): Promise<VideoTaskRecord | null> {
    const records = await this.list(500)
    return records.find((record) => record.taskId === taskId) ?? null
  }

  /**
   * Atomically claim a fingerprint. Only the caller that receives
   * `created: true` may send the create POST.
   */
  async createIfAbsent(
    draft: Omit<VideoTaskDraft, 'operationId' | 'createdAt' | 'updatedAt'>
  ): Promise<{ created: boolean; record: VideoTaskRecord }> {
    await this.init()
    const lock = path.join(this.directory, '.create-lock')
    const acquired = await this.acquireLock(lock)
    if (!acquired) {
      throw new VideoTaskStoreError(
        'Another video task is being created right now; retry in a moment',
        'ERR_VIDEO_TASK_LOCKED'
      )
    }
    try {
      const existing = (await this.list(500)).find(
        (record) => record.fingerprint === draft.fingerprint
      )
      if (existing) return { created: false, record: existing }
      const now = Date.now()
      const record: VideoTaskRecord = {
        ...draft,
        schemaVersion: SCHEMA_VERSION,
        operationId: randomUUID(),
        createdAt: now,
        updatedAt: now
      }
      assertNoSecrets(record)
      await this.write(record)
      return { created: true, record }
    } finally {
      await fs.rmdir(lock).catch(() => undefined)
    }
  }

  async update(
    operationId: string,
    patch: Partial<Omit<VideoTaskRecord, 'operationId' | 'schemaVersion' | 'createdAt'>>
  ): Promise<VideoTaskRecord> {
    const current = await this.get(operationId)
    if (!current) throw new VideoTaskStoreError(`Video task not found: ${operationId}`, 'ERR_VIDEO_TASK_CORRUPT')
    const next: VideoTaskRecord = { ...current, ...patch, operationId, updatedAt: Date.now() }
    assertNoSecrets(next)
    await this.write(next)
    return next
  }

  private async write(record: VideoTaskRecord): Promise<void> {
    const target = this.file(record.operationId)
    const tmp = path.join(this.directory, `.${record.operationId}.${randomUUID()}.tmp`)
    await fs.writeFile(tmp, JSON.stringify(record, null, 2), { mode: 0o600 })
    await fs.rename(tmp, target)
  }

  private async acquireLock(lock: string): Promise<boolean> {
    try {
      await fs.mkdir(lock)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw error
    }
  }
}

function assertNoSecrets(record: VideoTaskRecord): void {
  const serialized = JSON.stringify({ ...record, fingerprint: '', operationId: '' })
  for (const pattern of FORBIDDEN) {
    if (pattern.test(serialized)) {
      throw new VideoTaskStoreError(
        'Refusing to persist a task record that contains credential-shaped data',
        'ERR_VIDEO_TASK_CORRUPT'
      )
    }
  }
}
