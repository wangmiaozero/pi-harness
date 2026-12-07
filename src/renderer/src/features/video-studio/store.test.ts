import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useVideoStudio } from './store'

/**
 * A refused generation belongs to the turn that asked for it. The composer
 * only keeps the prompt, so the failure must land on the timeline entry.
 */

const generate = vi.fn()
const query = vi.fn()
const list = vi.fn(async () => [])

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
})
