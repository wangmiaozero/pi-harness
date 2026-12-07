import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useImageStudio } from './store'
import { useMediaSessions } from '../media-sessions/store'

/**
 * A refused image request must not disappear with the pending bubble: the
 * prompt stays in the thread and the error is shown under it, not in the
 * composer.
 */

const invokeImage = vi.fn()
const saveImage = vi.fn()
const cancelImage = vi.fn()

vi.mock('@renderer/composables/useApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@renderer/composables/useApi')>()
  return {
    ...actual,
    getApi: () => ({ models: { invokeImage, saveImage, cancelImage } }) as never
  }
})

function setup() {
  setActivePinia(createPinia())
  return useImageStudio()
}

describe('image studio error placement', () => {
  beforeEach(() => {
    invokeImage.mockReset()
    saveImage.mockReset()
    cancelImage.mockReset()
    localStorage.clear()
  })

  it('keeps the prompt and puts a failed generation under it', async () => {
    invokeImage.mockRejectedValueOnce(new Error('Fixture image request failed'))
    const studio = setup()
    const sessions = useMediaSessions()

    await studio.run({
      providerKey: 'fixture',
      modelId: 'mj_fast_imagine',
      prompt: 'a lighthouse at dusk'
    })

    expect(studio.failedTurn).toMatchObject({
      prompt: 'a lighthouse at dusk',
      modelId: 'mj_fast_imagine',
      sessionId: sessions.active.image,
      error: 'Fixture image request failed'
    })
    // The composer stays for input problems (a failed disk write), not for a
    // refused request.
    expect(studio.error).toBe('')
    expect(studio.galleryImages).toHaveLength(0)
  })
})
