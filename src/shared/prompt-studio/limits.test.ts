import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT,
  MAX_PROMPT_STUDIO_PROMPT_LIMIT,
  MIN_PROMPT_STUDIO_PROMPT_LIMIT,
  isValidPromptStudioPromptLimit,
  promptCharacterLength,
  resolvePromptStudioPromptLimit
} from './limits'

describe('resolvePromptStudioPromptLimit', () => {
  it('uses 2500 characters when the model has no override', () => {
    expect(DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT).toBe(2500)
    expect(resolvePromptStudioPromptLimit(undefined)).toBe(2500)
    expect(resolvePromptStudioPromptLimit(null)).toBe(2500)
    expect(resolvePromptStudioPromptLimit(Number.NaN)).toBe(2500)
    expect(resolvePromptStudioPromptLimit(-5)).toBe(2500)
  })

  it('keeps a valid override inside the supported range', () => {
    expect(resolvePromptStudioPromptLimit(1_200)).toBe(1_200)
    expect(resolvePromptStudioPromptLimit(1)).toBe(MIN_PROMPT_STUDIO_PROMPT_LIMIT)
    expect(resolvePromptStudioPromptLimit(10_000_000)).toBe(MAX_PROMPT_STUDIO_PROMPT_LIMIT)
  })
})

describe('isValidPromptStudioPromptLimit', () => {
  it('accepts only whole numbers in range', () => {
    expect(isValidPromptStudioPromptLimit(2500)).toBe(true)
    expect(isValidPromptStudioPromptLimit(99)).toBe(false)
    expect(isValidPromptStudioPromptLimit(8_001)).toBe(false)
    expect(isValidPromptStudioPromptLimit(2500.5)).toBe(false)
    expect(isValidPromptStudioPromptLimit('2500')).toBe(false)
  })
})

describe('promptCharacterLength', () => {
  it('counts code points, not UTF-16 units', () => {
    expect(promptCharacterLength('一段中文提示词')).toBe(7)
    expect(promptCharacterLength('🙂')).toBe(1)
    expect(promptCharacterLength('')).toBe(0)
  })
})
