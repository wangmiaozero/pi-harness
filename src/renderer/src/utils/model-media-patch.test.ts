import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { toIpcModelMedia } from './model-media-patch'

describe('toIpcModelMedia', () => {
  it('snapshots the reactive video capability so Electron IPC can structuredClone it', () => {
    const media = reactive({
      image: false,
      video: { t2v: true, i2v: false },
      protocol: 'openai-videos' as const,
      parameterFormat: 'standard' as const
    })
    expect(() => structuredClone(media)).toThrow()
    const snapshot = toIpcModelMedia(media, {
      protocol: 'openai-videos',
      parameterFormat: 'standard',
      customJson: null,
      generationDefaults: { duration: 5 },
      overrides: { size: { mode: 'omit' } }
    })
    expect(() => structuredClone(snapshot)).not.toThrow()
    expect(snapshot.video).toEqual({ t2v: true, i2v: false })
    expect(snapshot.generationDefaults).toEqual({ duration: 5 })
    expect(snapshot.overrides).toEqual({ size: { mode: 'omit' } })
  })

  it('keeps a cleared video capability null', () => {
    const snapshot = toIpcModelMedia(
      { image: true, video: null },
      {
        protocol: null,
        parameterFormat: null,
        customJson: null,
        generationDefaults: null,
        overrides: null
      }
    )
    expect(snapshot).toEqual({
      image: true,
      video: null,
      protocol: null,
      parameterFormat: null,
      generationDefaults: null,
      overrides: null,
      customJson: null
    })
  })
})
