import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@shared/ipc/api-types'
import {
  DEFAULT_NO_PROGRESS_TIMEOUT_MS,
  NO_PROGRESS_TIMEOUT_MAX_MS
} from '@shared/workspace/no-progress-timeout'
import { normalizeAppSettingsForRenderer } from './app-settings-read'

describe('settings:get normalization', () => {
  it('falls back to the default when the persisted no-progress timeout is out of range', () => {
    const settings = normalizeAppSettingsForRenderer({
      noProgressTimeoutMs: NO_PROGRESS_TIMEOUT_MAX_MS + 1
    } as unknown as AppSettings)

    expect(settings.noProgressTimeoutMs).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
  })

  it('keeps an in-range no-progress timeout and drops unknown keys', () => {
    const settings = normalizeAppSettingsForRenderer({
      noProgressTimeoutMs: 90_000,
      unknownKey: 'dropped'
    } as unknown as AppSettings)

    expect(settings.noProgressTimeoutMs).toBe(90_000)
    expect('unknownKey' in settings).toBe(false)
  })
})
