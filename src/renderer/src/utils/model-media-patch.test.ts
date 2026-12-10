import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { toIpcModelMedia } from './model-media-patch'

describe('toIpcModelMedia', () => {
  it('snapshots the reactive video capability so Electron IPC can structuredClone it', () => {
    const media = reactive({
      image: false,
      video: { t2v: true, i2v: false },
      protocol: 'openai-videos' as const
    })
    expect(() => structuredClone(media)).toThrow()
    const snapshot = toIpcModelMedia(media, {
      protocol: 'openai-videos',
      customJson: null,
      generationDefaults: { duration: 5 },
      overrides: { size: { mode: 'omit' } },
      timeoutMs: 300_000,
      maxPromptLength: 1200,
      openaiReference: 'json',
      constraints: { duration: { values: [30] } }
    })
    expect(() => structuredClone(snapshot)).not.toThrow()
    expect(snapshot.video).toEqual({ t2v: true, i2v: false })
    expect(snapshot.timeoutMs).toBe(300_000)
    expect(snapshot.maxPromptLength).toBe(1200)
    expect(snapshot.openaiReference).toBe('json')
    expect(snapshot.generationDefaults).toEqual({ duration: 5 })
    expect(snapshot.overrides).toEqual({ size: { mode: 'omit' } })
    expect(snapshot.constraints).toEqual({ duration: { values: [30] } })
  })

  it('keeps a cleared video capability null', () => {
    const snapshot = toIpcModelMedia(
      { image: true, video: null },
      {
        protocol: null,
        customJson: null,
        generationDefaults: null,
        overrides: null,
        timeoutMs: null,
        maxPromptLength: null,
        openaiReference: null,
        constraints: null
      }
    )
    expect(snapshot).toEqual({
      image: true,
      video: null,
      protocol: null,
      timeoutMs: null,
      maxPromptLength: null,
      openaiReference: null,
      generationDefaults: null,
      overrides: null,
      customJson: null,
      constraints: null
    })
  })
})
