import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NO_PROGRESS_TIMEOUT_MS,
  NO_PROGRESS_TIMEOUT_MAX_MS,
  NO_PROGRESS_TIMEOUT_MIN_MS,
  normalizeNoProgressTimeoutMs
} from './no-progress-timeout'

describe('normalizeNoProgressTimeoutMs', () => {
  it('falls back to the 30-minute default for missing or invalid values', () => {
    expect(DEFAULT_NO_PROGRESS_TIMEOUT_MS).toBe(1_800_000)
    expect(normalizeNoProgressTimeoutMs(undefined)).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    expect(normalizeNoProgressTimeoutMs(null)).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    expect(normalizeNoProgressTimeoutMs('60000')).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    expect(normalizeNoProgressTimeoutMs(90_000.5)).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    expect(normalizeNoProgressTimeoutMs(Number.NaN)).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    expect(normalizeNoProgressTimeoutMs(NO_PROGRESS_TIMEOUT_MIN_MS - 1)).toBe(
      DEFAULT_NO_PROGRESS_TIMEOUT_MS
    )
    expect(normalizeNoProgressTimeoutMs(NO_PROGRESS_TIMEOUT_MAX_MS + 1)).toBe(
      DEFAULT_NO_PROGRESS_TIMEOUT_MS
    )
  })

  it('keeps valid integer thresholds unchanged', () => {
    expect(normalizeNoProgressTimeoutMs(NO_PROGRESS_TIMEOUT_MIN_MS)).toBe(60_000)
    expect(normalizeNoProgressTimeoutMs(90_000)).toBe(90_000)
    expect(normalizeNoProgressTimeoutMs(NO_PROGRESS_TIMEOUT_MAX_MS)).toBe(86_400_000)
  })
})
