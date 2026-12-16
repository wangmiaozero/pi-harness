import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { ImageModelResult, PiSwitchAPI } from '@shared/ipc/api-types'
import { i18n } from '@renderer/i18n'
import * as library from './library'
import { followImageGeneration } from './navigation'
import { useImageStudio } from './store'

const parent: library.StudioImage = {
  id: 'second',
  rootId: 'first',
  modelId: 'gpt-image-1',
  prompt: 'lighter sky',
  createdAt: 1,
  image: new Blob()
}

function imageRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/images', name: 'images', component: {} },
      { path: '/images/edit/:id?', name: 'image-editor', component: {} }
    ]
  })
}

describe('image generation and version navigation', () => {
  afterEach(() => {
    delete window.piSwitch
    vi.restoreAllMocks()
  })

  it('opens the finished image even when generation finishes before navigation from the gallery', async () => {
    const router = imageRouter()
    await router.push('/images')
    await followImageGeneration(router, Promise.resolve(parent))
    expect(router.currentRoute.value.fullPath).toBe('/images/edit/second')
  })

  it('leaves a manually reopened version selected when its earlier edit finishes', async () => {
    const router = imageRouter()
    await router.push('/images/edit/first')
    let finish!: (result: library.StudioImage) => void
    const result = new Promise<library.StudioImage>((resolve) => {
      finish = resolve
    })
    const completion = followImageGeneration(router, result)
    await router.push('/images')
    await router.push('/images/edit/first')
    finish(parent)
    await completion
    expect(router.currentRoute.value.fullPath).toBe('/images/edit/first')
  })

  it('keeps the original edit chain after deleting the parent during generation', async () => {
    setActivePinia(createPinia())
    const root = { ...parent, id: 'first' }
    vi.spyOn(library, 'readImageLibrary').mockResolvedValue([root, parent])
    vi.spyOn(library, 'removeStudioImage').mockResolvedValue(undefined)
    const saveImage = vi
      .fn<PiSwitchAPI['models']['saveImage']>()
      .mockRejectedValue(new Error('Disk full'))
    const write = vi.spyOn(library, 'writeStudioImage').mockResolvedValue('third')
    let respond!: (result: ImageModelResult) => void
    const response = new Promise<ImageModelResult>((resolve) => {
      respond = resolve
    })
    window.piSwitch = {
      models: {
        saveImage,
        invokeImage: vi.fn<PiSwitchAPI['models']['invokeImage']>().mockReturnValue(response)
      }
    } as unknown as PiSwitchAPI
    const studio = useImageStudio()
    await studio.loadLibrary()
    const request = studio.run(
      { providerKey: 'fixture', modelId: parent.modelId, prompt: 'warmer tones' },
      { modelLabel: parent.modelId, parent }
    )
    await studio.remove(parent.id)
    respond({ mimeType: 'image/png', base64: 'TQ==', revisedPrompt: null })
    const work = await request
    expect(saveImage).toHaveBeenCalledWith({
      scope: 'session',
      name: parent.modelId,
      mimeType: 'image/png',
      base64: 'TQ=='
    })
    expect(studio.error).toContain('Disk full')
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: 'second', rootId: 'first' })
    )
    expect(studio.images.map((image) => image.id)).toEqual([work?.id, root.id])
  })
})

describe('image error copy', () => {
  afterEach(() => {
    delete window.piSwitch
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-US'
  })

  async function runWithFailure(failure: unknown) {
    setActivePinia(createPinia())
    vi.spyOn(library, 'readImageLibrary').mockResolvedValue([])
    window.piSwitch = {
      models: {
        invokeImage: vi.fn<PiSwitchAPI['models']['invokeImage']>().mockRejectedValue(failure)
      }
    } as unknown as PiSwitchAPI
    const studio = useImageStudio()
    await studio.run({ providerKey: 'fixture', modelId: 'gpt-image-1', prompt: 'warmer tones' })
    return studio
  }

  it('uses the localized copy when the code has a message key', async () => {
    i18n.global.locale.value = 'zh-CN'
    const studio = await runWithFailure({
      code: 'VALIDATION_ERROR',
      message: 'RAW PROVIDER TEXT',
      details: { imageError: 'connection', modelId: 'gpt-image-1' }
    })
    expect(studio.error).toBe('无法连接 gpt-image-1，请检查接口地址和网络。')
  })

  it('falls back to the original English text when the code has no message key', async () => {
    const studio = await runWithFailure({
      code: 'VALIDATION_ERROR',
      message: 'RAW PROVIDER TEXT',
      details: { imageError: 'unmappedImageErrorProbe' }
    })
    expect(studio.error).toBe('RAW PROVIDER TEXT')
  })

  it('falls back to the original English text when there is no code', async () => {
    const studio = await runWithFailure({ code: 'VALIDATION_ERROR', message: 'RAW PROVIDER TEXT' })
    expect(studio.error).toBe('RAW PROVIDER TEXT')
  })
})
