import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useVideoStudio } from './store'
import { useMediaSessions } from '../media-sessions/store'

/**
 * A refused generation belongs to the turn that asked for it. The composer
 * only keeps the prompt, so the failure must land on the timeline entry.
 */

const { readVideoTurns, writeVideoTurn } = vi.hoisted(() => ({
  readVideoTurns: vi.fn(async () => [] as unknown[]),
  writeVideoTurn: vi.fn(async () => undefined)
}))

vi.mock('./turn-store', () => ({
  readVideoTurns,
  writeVideoTurn,
  videoTurnImageUrl: (operationId: string) => `pi-media://turn/${operationId}`
}))

const generate = vi.fn()
const query = vi.fn()
const list = vi.fn(async (): Promise<unknown[]> => [])

vi.mock('@renderer/composables/useApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@renderer/composables/useApi')>()
  return {
    ...actual,
    getApi: () => ({ video: { generate, query, list } }) as never
  }
})

function setup() {
  setActivePinia(createPinia())
  return useVideoStudio()
}

describe('video studio error placement', () => {
  beforeEach(() => {
    generate.mockReset()
    query.mockReset()
    list.mockReset().mockResolvedValue([])
    readVideoTurns.mockReset().mockResolvedValue([])
    writeVideoTurn.mockReset().mockResolvedValue(undefined)
    localStorage.clear()
  })

  it('keeps the prompt and puts a failed generation under it', async () => {
    generate.mockRejectedValueOnce(new Error('Fixture video request failed'))
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'a slow push-in',
      mode: 't2v'
    })

    expect(studio.entries).toHaveLength(1)
    expect(studio.entries[0]).toMatchObject({
      prompt: 'a slow push-in',
      pending: false,
      error: 'Fixture video request failed'
    })
    expect(studio.running).toBe(false)
  })

  it('puts a failed re-query on the entry instead of the composer', async () => {
    generate.mockResolvedValueOnce({
      task: { operationId: 'op-1', status: 'running', mode: 't2v', createdAt: 1 },
      resolved: { providerKey: 'fixture', modelId: 'sora-2' }
    })
    query.mockRejectedValueOnce(new Error('Video task not found: op-1'))
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'a slow push-in',
      mode: 't2v'
    })
    await studio.query('op-1')

    const entry = studio.entries.find((candidate) => candidate.operationId === 'op-1')
    expect(entry?.error).toBe('Video task not found: op-1')
  })

  it('keeps the prompt and reference image of a finished turn', async () => {
    generate.mockResolvedValueOnce({
      task: { operationId: 'op-2', status: 'running', mode: 'i2v', createdAt: 1 },
      resolved: { providerKey: 'fixture', modelId: 'sora-2' }
    })
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'slow orbital move',
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'ref.png' },
      imageUrl: 'data:image/png;base64,AAAA'
    })

    expect(writeVideoTurn).toHaveBeenCalledWith({
      operationId: 'op-2',
      prompt: 'slow orbital move',
      mode: 'i2v',
      sessionId: expect.any(String),
      referenceImageUrl: 'data:image/png;base64,AAAA'
    })
  })

  it('forwards the audio switch state even when it is off', async () => {
    generate.mockResolvedValueOnce({
      task: { operationId: 'op-4', status: 'running', mode: 't2v', createdAt: 1 },
      resolved: { providerKey: 'fixture', modelId: 'sora-2' }
    })
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'a quiet street',
      mode: 't2v',
      generateAudio: false
    })

    expect(generate.mock.calls[0]?.[0]).toMatchObject({ generateAudio: false })
  })

  it('restores the prompt and reference image of tasks read from disk', async () => {
    const studio = setup()
    const sessionId = useMediaSessions().ensure('video')
    list.mockResolvedValueOnce([
      {
        operationId: 'op-3',
        sessionId,
        status: 'completed',
        mode: 'i2v',
        prompt: '',
        createdAt: 1
      }
    ])
    readVideoTurns.mockResolvedValueOnce([
      {
        operationId: 'op-3',
        prompt: 'slow orbital move',
        mode: 'i2v',
        sessionId,
        hasReferenceImage: true,
        createdAt: 1
      }
    ])

    await studio.loadTasks()

    expect(studio.visibleEntries).toHaveLength(1)
    expect(studio.visibleEntries[0]).toMatchObject({
      prompt: 'slow orbital move',
      imageUrl: 'pi-media://turn/op-3'
    })
  })
})

describe('video studio resubmit', () => {
  beforeEach(() => {
    generate.mockReset()
    query.mockReset()
    list.mockReset().mockResolvedValue([])
    readVideoTurns.mockReset().mockResolvedValue([])
    writeVideoTurn.mockReset().mockResolvedValue(undefined)
    localStorage.clear()
  })

  const submitted = {
    task: { operationId: 'op-1', status: 'submission_unknown', mode: 't2v', createdAt: 1 },
    resolved: { providerKey: 'fixture', modelId: 'sora-2' }
  }

  it('does not ask for a second paid attempt on its own', async () => {
    generate.mockResolvedValue(submitted)
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'a slow push-in',
      mode: 't2v'
    })

    expect(generate).toHaveBeenCalledTimes(1)
    expect(generate.mock.calls[0]![0]).not.toHaveProperty('resubmit')
  })

  it('forwards an explicit resubmit after the usage log was checked', async () => {
    generate.mockResolvedValue(submitted)
    const studio = setup()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'sora-2',
      prompt: 'a slow push-in',
      mode: 't2v',
      resubmit: true
    })

    expect(generate.mock.calls[0]![0]).toMatchObject({ resubmit: true, prompt: 'a slow push-in' })
  })
})
