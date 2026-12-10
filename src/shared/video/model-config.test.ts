import { describe, expect, it } from 'vitest'
import {
  declaredVideoCapabilities,
  durationBounds,
  isDurationAllowed,
  isParameterAllowed,
  isValueAllowed,
  mergeVideoModelConfig,
  videoMediaFromConfig
} from './model-config'
import { parseVideoModelConfig } from '../schemas/video'

describe('mergeVideoModelConfig', () => {
  it('lets models.json win over the legacy metadata mirror', () => {
    expect(
      mergeVideoModelConfig(
        { t2v: true, i2v: true, protocol: 'minimax', maxPromptLength: 800 },
        { media: { protocol: 'openai-videos', timeoutMs: 60_000 }, t2v: false, i2v: false }
      )
    ).toEqual({
      t2v: true,
      i2v: true,
      protocol: 'minimax',
      maxPromptLength: 800,
      timeoutMs: 60_000
    })
  })

  it('uses the legacy mirror for a model saved by an older build', () => {
    expect(
      mergeVideoModelConfig(undefined, {
        media: { protocol: 'vidu', timeoutMs: 120_000 },
        t2v: true,
        i2v: false
      })
    ).toEqual({ t2v: true, i2v: false, protocol: 'vidu', timeoutMs: 120_000 } as never)
  })

  it('returns nothing when neither source holds a configuration', () => {
    expect(mergeVideoModelConfig(undefined, undefined)).toBeUndefined()
    expect(mergeVideoModelConfig(undefined, {})).toBeUndefined()
  })
})

describe('declaredVideoCapabilities', () => {
  it('treats a declared pair as authoritative', () => {
    expect(declaredVideoCapabilities({ t2v: false, i2v: true })).toEqual({ t2v: false, i2v: true })
  })

  it('reports "not declared" when neither mode is set', () => {
    expect(declaredVideoCapabilities({ protocol: 'openai-videos' })).toBeUndefined()
    expect(declaredVideoCapabilities(undefined)).toBeUndefined()
  })
})

describe('videoMediaFromConfig', () => {
  it('drops the capability flags from the media projection', () => {
    expect(
      videoMediaFromConfig({ t2v: true, i2v: false, protocol: 'google', constraints: {} })
    ).toEqual({ protocol: 'google', constraints: {} })
  })
})

describe('constraints', () => {
  it('falls back to the shared duration range when the model declares none', () => {
    expect(durationBounds(undefined)).toEqual({ min: 1, max: 60, values: [] })
    expect(isDurationAllowed(45, undefined)).toBe(true)
    expect(isDurationAllowed(0, undefined)).toBe(false)
  })

  it('follows a declared value list over a declared range', () => {
    expect(durationBounds({ values: [30] })).toEqual({ min: 30, max: 30, values: [30] })
    expect(isDurationAllowed(30, { values: [30] })).toBe(true)
    expect(isDurationAllowed(8, { values: [30], min: 4, max: 15 })).toBe(false)
  })

  it('follows a declared range', () => {
    expect(isDurationAllowed(4, { min: 4, max: 15 })).toBe(true)
    expect(isDurationAllowed(3, { min: 4, max: 15 })).toBe(false)
    expect(isDurationAllowed(8.5, { min: 4, max: 15 })).toBe(false)
  })

  it('compares string values case-insensitively and accepts everything otherwise', () => {
    expect(isValueAllowed('480P', { values: ['480p'] })).toBe(true)
    expect(isValueAllowed('1080p', { values: ['480p'] })).toBe(false)
    expect(isValueAllowed('1080p', undefined)).toBe(true)
    expect(isValueAllowed('1080p', { values: [] })).toBe(true)
  })

  it('routes each parameter to its own constraint', () => {
    const constraints = {
      duration: { values: [30] },
      aspectRatio: { values: ['9:16'] }
    }
    expect(isParameterAllowed('duration', 30, constraints)).toBe(true)
    expect(isParameterAllowed('duration', 8, constraints)).toBe(false)
    expect(isParameterAllowed('aspectRatio', '9:16', constraints)).toBe(true)
    expect(isParameterAllowed('resolution', '1080p', constraints)).toBe(true)
    expect(isParameterAllowed('duration', 8, undefined)).toBe(true)
  })
})

describe('parseVideoModelConfig', () => {
  it('reads a models.json video block and keeps unknown keys', () => {
    const config = parseVideoModelConfig({
      t2v: true,
      i2v: false,
      protocol: 'openai-videos',
      constraints: { duration: { values: [30] } },
      futureField: 'kept'
    })
    expect(config?.protocol).toBe('openai-videos')
    expect((config as Record<string, unknown>).futureField).toBe('kept')
  })

  it('ignores a malformed block so Pi can still start', () => {
    expect(parseVideoModelConfig({ t2v: 'yes' })).toBeUndefined()
    expect(parseVideoModelConfig('nope')).toBeUndefined()
    expect(parseVideoModelConfig(null)).toBeUndefined()
  })
})
