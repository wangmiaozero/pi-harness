import { describe, expect, it } from 'vitest'
import { resolveVideoParameters, validateVideoParameters } from './video-parameters'

describe('resolveVideoParameters', () => {
  it('applies defaults, then model overrides, then call arguments', () => {
    const { resolution, errors } = resolveVideoParameters({
      defaults: { duration: 5, aspectRatio: '16:9' },
      overrides: { duration: { mode: 'override', value: 8 } },
      call: { aspectRatio: '9:16' }
    })
    expect(errors).toEqual([])
    expect(resolution.values).toEqual({ duration: 8, aspectRatio: '9:16' })
    expect(resolution.sources).toEqual({ duration: 'model', aspectRatio: 'call' })
  })

  it('never lets a call argument undo an explicit omit', () => {
    const { resolution, errors } = resolveVideoParameters({
      overrides: { generateAudio: { mode: 'omit' } },
      call: { generateAudio: true }
    })
    expect(resolution.omitted).toEqual(['generateAudio'])
    expect(resolution.values.generateAudio).toBeUndefined()
    expect(errors).toEqual(['generateAudio is disabled for this model'])
  })

  it('validates value shapes and the size/resolution exclusivity', () => {
    expect(resolveVideoParameters({ call: { duration: 1 } }).errors).toEqual([
      'duration must be a whole number of seconds between 2 and 30'
    ])
    expect(resolveVideoParameters({ call: { seed: -1 } }).errors).toEqual([
      'seed must be a non-negative integer'
    ])
    expect(
      resolveVideoParameters({ call: { size: '1280x720', resolution: '720p' } }).errors
    ).toEqual(['size is exclusive with resolution and aspectRatio'])
  })
})

describe('validateVideoParameters', () => {
  const capabilities = { t2v: true, i2v: false }

  it('refuses an i2v call on a model declared t2v-only', () => {
    expect(
      validateVideoParameters({
        format: 'standard',
        mode: 'i2v',
        capabilities,
        values: {}
      })
    ).toEqual([
      'This model is declared text-to-video only; enable image-to-video in its media settings.'
    ])
  })

  it('keeps wan format constraints explicit', () => {
    expect(
      validateVideoParameters({
        format: 'wan',
        mode: 'i2v',
        capabilities: { t2v: true, i2v: true },
        values: { generateAudio: true, resolution: '720p' }
      })
    ).toEqual([
      'The DashScope wan format does not accept a local source image.',
      'The DashScope wan format does not generate audio.',
      'The DashScope wan format takes size (ratio or resolution), not resolution/aspectRatio.'
    ])
  })

  it('requires a resolution-shaped size for the seedance format', () => {
    expect(
      validateVideoParameters({
        format: 'seedance',
        mode: 't2v',
        capabilities,
        values: { size: '16:9' }
      })
    ).toEqual(['The seedance format needs size as a resolution (e.g. 1080p).'])
    expect(
      validateVideoParameters({
        format: 'seedance',
        mode: 't2v',
        capabilities,
        values: { size: '1080p', aspectRatio: '16:9' }
      })
    ).toEqual([])
    expect(
      validateVideoParameters({
        format: 'seedance',
        mode: 't2v',
        capabilities,
        values: { size: '1280x720' }
      })
    ).toEqual([])
  })
})
