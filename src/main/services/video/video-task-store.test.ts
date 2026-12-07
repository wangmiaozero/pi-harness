import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VideoTaskStore } from './video-task-store'

const dirs: string[] = []

async function store(): Promise<VideoTaskStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-video-tasks-'))
  dirs.push(dir)
  const instance = new VideoTaskStore(dir)
  await instance.init()
  return instance
}

function draft(fingerprint: string, overrides: Record<string, unknown> = {}) {
  return {
    fingerprint,
    providerKey: 'relay',
    modelId: 'sora-2',
    mode: 't2v' as const,
    route: { protocol: 'openai-videos' as const, parameterFormat: 'standard' as const },
    taskId: null,
    submitted: false,
    status: 'pending' as const,
    lastKnownStatus: 'unknown' as const,
    progress: null,
    failedStage: null,
    message: null,
    error: null,
    nextAction: 'query_video_task' as const,
    savedTo: null,
    bytes: null,
    mediaUrl: null,
    ...overrides
  }
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('VideoTaskStore', () => {
  it('claims a fingerprint exactly once', async () => {
    const instance = await store()
    const first = await instance.createIfAbsent(draft('same'))
    const second = await instance.createIfAbsent(draft('same'))
    expect(first.created).toBe(true)
    expect(second.created).toBe(false)
    expect(second.record.operationId).toBe(first.record.operationId)
    expect(await instance.list()).toHaveLength(1)
  })

  it('persists updates and reads them back', async () => {
    const instance = await store()
    const { record } = await instance.createIfAbsent(draft('f'))
    const updated = await instance.update(record.operationId, {
      status: 'running',
      taskId: 'task_1',
      lastKnownStatus: 'running',
      submitted: true
    })
    expect(updated.taskId).toBe('task_1')
    const reread = await instance.get(record.operationId)
    expect(reread?.status).toBe('running')
    expect(reread?.taskId).toBe('task_1')
  })

  it('refuses credential-shaped values instead of writing them', async () => {
    const instance = await store()
    await expect(
      instance.createIfAbsent(draft('unsafe', { error: 'Bearer abcdefghijklmnop' }))
    ).rejects.toThrow(/credential-shaped/)
    expect(await instance.list()).toHaveLength(0)
  })

  it('keeps a corrupt record from hiding the rest of the list', async () => {
    const instance = await store()
    const { record } = await instance.createIfAbsent(draft('ok'))
    const dir = dirs[dirs.length - 1]!
    await fs.writeFile(path.join(dir, '00000000-0000-4000-8000-000000000000.json'), '{ not json')
    const list = await instance.list()
    expect(list.map((entry) => entry.operationId)).toContain(record.operationId)
  })

  it('reports an unreadable record by operation id', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-video-tasks-'))
    dirs.push(dir)
    const instance = new VideoTaskStore(dir)
    await instance.init()
    const id = '11111111-1111-4111-8111-111111111111'
    await fs.writeFile(path.join(dir, `${id}.json`), '{"schemaVersion":99}')
    await expect(instance.get(id)).rejects.toMatchObject({ code: 'ERR_VIDEO_TASK_CORRUPT' })
  })
})
