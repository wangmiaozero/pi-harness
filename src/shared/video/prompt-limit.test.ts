import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIDEO_PROMPT_LIMIT,
  MAX_VIDEO_PROMPT_LIMIT,
  MIN_VIDEO_PROMPT_LIMIT,
  resolveVideoPromptLimit,
  videoPromptLength
} from './prompt-limit'

describe('resolveVideoPromptLimit', () => {
  it('gives every video model the shared 2500 default', () => {
    expect(DEFAULT_VIDEO_PROMPT_LIMIT).toBe(2_500)
    expect(resolveVideoPromptLimit(undefined, true)).toBe(2_500)
    expect(resolveVideoPromptLimit(null, true)).toBe(2_500)
  })

  it('never limits a model that is not a video model', () => {
    expect(resolveVideoPromptLimit(1_200, false)).toBeNull()
  })

  it('clamps a hand-edited override into the supported range', () => {
    expect(resolveVideoPromptLimit(1_000, true)).toBe(1_000)
    expect(resolveVideoPromptLimit(1, true)).toBe(MIN_VIDEO_PROMPT_LIMIT)
    expect(resolveVideoPromptLimit(10_000_000, true)).toBe(MAX_VIDEO_PROMPT_LIMIT)
    expect(resolveVideoPromptLimit(Number.NaN, true)).toBe(2_500)
    expect(resolveVideoPromptLimit(-5, true)).toBe(2_500)
  })
})

describe('videoPromptLength', () => {
  it('counts characters, not UTF-16 units', () => {
    expect(videoPromptLength('abc')).toBe(3)
    expect(videoPromptLength('一段中文提示词')).toBe(7)
    // One emoji is one character even though it is two UTF-16 units.
    expect(videoPromptLength('🎬')).toBe(1)
  })
})
