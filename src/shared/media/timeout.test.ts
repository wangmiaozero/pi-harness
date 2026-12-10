import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MEDIA_TIMEOUT_MS,
  MAX_MEDIA_TIMEOUT_MS,
  resolveMediaTimeoutMs
} from './timeout'

describe('resolveMediaTimeoutMs', () => {
  it('prefers the model setting, then the provider, then the default', () => {
    expect(resolveMediaTimeoutMs(240_000, 15_000)).toBe(240_000)
    expect(resolveMediaTimeoutMs(undefined, 15_000)).toBe(15_000)
    expect(resolveMediaTimeoutMs(null, null)).toBe(DEFAULT_MEDIA_TIMEOUT_MS)
    expect(DEFAULT_MEDIA_TIMEOUT_MS).toBe(300_000)
  })

  it('ignores unusable values and clamps an over-long one', () => {
    expect(resolveMediaTimeoutMs(0, -1, Number.NaN, 45_000)).toBe(45_000)
    expect(resolveMediaTimeoutMs(MAX_MEDIA_TIMEOUT_MS * 3)).toBe(MAX_MEDIA_TIMEOUT_MS)
  })
})
