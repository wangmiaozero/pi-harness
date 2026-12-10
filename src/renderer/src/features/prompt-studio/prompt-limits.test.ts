import { describe, expect, it } from 'vitest'
import {
  PROMPT_LIMITS_STORAGE_KEY,
  promptLimitForModel,
  readPromptLimits,
  writePromptLimits
} from './prompt-limits'

function storeOf(initial?: string) {
  let value = initial ?? null
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
    value: () => value
  }
}

describe('prompt limit overrides', () => {
  it('defaults every model to 2500 characters', () => {
    expect(promptLimitForModel({}, 'flux')).toBe(2500)
    expect(promptLimitForModel({ flux: 1200 }, 'flux')).toBe(1200)
    expect(promptLimitForModel({ flux: 1200 }, 'kling')).toBe(2500)
  })

  it('reads only valid stored entries', () => {
    const store = storeOf(
      JSON.stringify({ flux: 1200, kling: 0, wan: '900', sora: 3000.5, veo: 3600 })
    )
    expect(readPromptLimits(store)).toEqual({ flux: 1200, veo: 3600 })
    expect(readPromptLimits(storeOf('not json'))).toEqual({})
    expect(readPromptLimits(storeOf('[1,2]'))).toEqual({})
  })

  it('writes the overrides under one key and survives an unavailable store', () => {
    const store = storeOf()
    writePromptLimits({ flux: 1200 }, store)
    expect(store.value()).toBe(JSON.stringify({ flux: 1200 }))
    expect(readPromptLimits(store)).toEqual({ flux: 1200 })
    expect(PROMPT_LIMITS_STORAGE_KEY).toContain('prompt-studio')
    expect(() => writePromptLimits({}, undefined)).not.toThrow()
  })
})
