import { describe, expect, it } from 'vitest'
import { parseVideoPrompt, videoPromptMatches } from './prompt-parameters'

describe('parseVideoPrompt', () => {
  it('reads an explicit ratio, resolution and duration', () => {
    expect(parseVideoPrompt('雨夜霓虹街道，镜头缓慢推进，16:9，1080p，8秒')).toEqual({
      aspectRatio: '16:9',
      resolution: '1080p',
      duration: 8
    })
  })

  it('accepts English units and full-width digits', () => {
    expect(parseVideoPrompt('neon rain, 9:16, 720p, 5 seconds')).toEqual({
      aspectRatio: '9:16',
      resolution: '720p',
      duration: 5
    })
    expect(parseVideoPrompt('竖屏，４Ｋ，６s')).toEqual({
      aspectRatio: '9:16',
      resolution: '2160p',
      duration: 6
    })
  })

  it('maps orientation words when no ratio is written', () => {
    expect(parseVideoPrompt('竖屏构图，海浪拍打礁石').aspectRatio).toBe('9:16')
    expect(parseVideoPrompt('landscape shot of a desert').aspectRatio).toBe('16:9')
    expect(parseVideoPrompt('cinematic wide shot of a desert').aspectRatio).toBe('21:9')
    expect(parseVideoPrompt('square product hero shot').aspectRatio).toBe('1:1')
  })

  it('prefers explicit dimensions and drops the exclusive fields', () => {
    expect(parseVideoPrompt('1280x720, 1080p, 16:9, 8s')).toEqual({
      size: '1280x720',
      duration: 8
    })
  })

  it('clamps out-of-range durations instead of sending them', () => {
    expect(parseVideoPrompt('a one second flash').duration).toBeUndefined()
    expect(parseVideoPrompt('45 秒长镜头').duration).toBeUndefined()
    expect(parseVideoPrompt('30s').duration).toBe(30)
  })

  it('returns nothing when the prompt has no hints', () => {
    expect(parseVideoPrompt('a quiet mountain lake at dawn')).toEqual({})
    expect(parseVideoPrompt('   ')).toEqual({})
  })

  it('flattens matches for the composer chips', () => {
    expect(videoPromptMatches(parseVideoPrompt('16:9 1080p 8s'))).toEqual([
      { key: 'aspectRatio', value: '16:9' },
      { key: 'resolution', value: '1080p' },
      { key: 'duration', value: '8' }
    ])
  })
})
