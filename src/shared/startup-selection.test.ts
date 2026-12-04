import { describe, expect, it, vi } from 'vitest'
import { createStartupSelector, DEFAULT_STARTUP_SCHEME, startupOverride } from './startup-selection'

describe('cold startup selection', () => {
  it('always starts with the same default animation in every cold launch', () => {
    const random = vi.fn(() => 0.99)
    const select = createStartupSelector()
    expect(select()).toBe(DEFAULT_STARTUP_SCHEME)
    expect(DEFAULT_STARTUP_SCHEME).toBe('legacy')
    expect(random).not.toHaveBeenCalled()
  })

  it('makes one decision per app process and skips subsequent windows', () => {
    const select = createStartupSelector()
    expect(select()).toBe('legacy')
    expect(select()).toBe('0')
    expect(select('flow')).toBe('0')
  })

  it('forces a branch only for development and isolated tests', () => {
    expect(startupOverride('flow', false, false)).toBeUndefined()
    expect(startupOverride('flow', true, false)).toBe('flow')
    expect(startupOverride(undefined, false, true)).toBe('legacy')
    expect(createStartupSelector()(startupOverride('flow', false, true))).toBe('flow')
  })
})
