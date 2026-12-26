// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { ImageModelResult, PiSwitchAPI } from '@shared/ipc/api-types'
import { i18n } from '@renderer/i18n'
import * as library from './library'
import { imageDownloadName, readImageDataUrl } from './image-files'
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

  it.each([
    ['iVBORw0KGgo=', 'image/png', 'image/png', 'png'],
    ['/9j/4A==', 'image/avif', 'image/jpeg', 'jpg'],
    ['UklGRggAAABXRUJQVlA4IA==', 'image/avif', 'image/webp', 'webp'],
    ['R0lGODlh', 'image/avif', 'image/gif', 'gif'],
    ['AAAAFGZ0eXBhdmlmAAAAAG1pZjE=', 'image/png', 'image/avif', 'avif'],
    ['AAAAFGZ0eXBtaWYxAAAAAGhlaWM=', 'image/avif', 'image/avif', 'png'],
    ['bm90IGFuIGltYWdl', 'image/avif', 'image/avif', 'png'],
    ['AAAAFGZ0eXBtaWYxAAAAAGhlaWM=', 'image/png', 'image/png', 'png'],
    ['bm90IGFuIGltYWdl', 'image/png', 'image/png', 'png'],
    ['/9gAQQ==', 'application/octet-stream', 'application/octet-stream', 'png'],
    ['UklGRgQAAABXRUJQ', 'application/octet-stream', 'application/octet-stream', 'png']
  ])(
    'stores image bytes with the matching MIME and name (%s)',
    async (base64, declared, mimeType, extension) => {
      const work = library.createStudioImage({
        prompt: 'sample',
        modelId: 'model / name',
        base64,
        mimeType: declared,
        origin: 'studio'
      })
      expect(work.image.type).toBe(mimeType)
      expect(imageDownloadName(work)).toBe(`model-name-${work.createdAt}.${extension}`)
      expect(await readImageDataUrl(work.image)).toBe(`data:${mimeType};base64,${base64}`)
    }
  )

  it.each([
    ['UklGRggAAABXRUJQVlA4IA==', 'image/png', 'image/webp', 'webp'],
    ['AAAAHGZ0eXBtaWYxAAAAAG1pZjFtaWFmYXZpZg==', 'image/png', 'image/avif', 'avif'],
    ['AAAAFGZ0eXBtaWYxAAAAAGhlaWM=', 'image/avif', 'image/avif', 'png'],
    ['bm90IGFuIGltYWdl', 'image/avif', 'image/avif', 'png'],
    ['/9gAQQ==', 'application/octet-stream', 'application/octet-stream', 'png'],
    ['UklGRgQAAABXRUJQ', 'application/octet-stream', 'application/octet-stream', 'png']
  ])(
    'reopens an incorrectly typed old work without rewriting its original record (%s)',
    async (base64, declared, mimeType, extension) => {
      setActivePinia(createPinia())
      const image = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], {
        type: declared
      })
      const saved = { ...parent, image }
      vi.spyOn(library, 'readImageLibrary').mockResolvedValue([saved])
      const write = vi.spyOn(library, 'writeStudioImage')
      const studio = useImageStudio()
      await studio.loadLibrary()
      const work = studio.images[0]!
      expect(imageDownloadName(work)).toBe(`gpt-image-1-1.${extension}`)
      expect(await readImageDataUrl(work.image)).toBe(`data:${mimeType};base64,${base64}`)
      expect(saved.image.type).toBe(declared)
      expect(write).not.toHaveBeenCalled()
    }
  )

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
    const write = vi.spyOn(library, 'writeStudioImage').mockResolvedValue('third')
    let respond!: (result: ImageModelResult) => void
    const response = new Promise<ImageModelResult>((resolve) => {
      respond = resolve
    })
    window.piSwitch = {
      models: {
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
