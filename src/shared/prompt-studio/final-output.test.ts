import { describe, expect, it } from 'vitest'
import { composeFinalPrompt } from './final-output'

describe('composeFinalPrompt', () => {
  it('returns the description alone when the model has no request parameters', () => {
    expect(composeFinalPrompt({ prompt: 'a cat on a windowsill', params: '' })).toBe(
      'a cat on a windowsill'
    )
  })

  it('keeps flag parameters on the same line as the description', () => {
    expect(composeFinalPrompt({ prompt: 'a lone cyclist at dawn', params: '--ar 16:9 --raw' })).toBe(
      'a lone cyclist at dawn --ar 16:9 --raw'
    )
  })

  it('merges a JSON parameter object into one complete payload', () => {
    const composed = composeFinalPrompt({
      prompt: 'a cat on a windowsill',
      params: '{"quality":"high","size":"1024x1536","background":"opaque","output_format":"png"}'
    })
    expect(JSON.parse(composed)).toEqual({
      prompt: 'a cat on a windowsill',
      quality: 'high',
      size: '1024x1536',
      background: 'opaque',
      output_format: 'png'
    })
    // `prompt` is the first key, so the card reads top-down.
    expect(composed.trimStart().startsWith('{\n  "prompt"')).toBe(true)
  })

  it('does not let the parameters overwrite the description', () => {
    const composed = composeFinalPrompt({
      prompt: 'a cat on a windowsill',
      params: '{"prompt":"something else","size":"1024x1024"}'
    })
    expect(JSON.parse(composed)).toEqual({
      prompt: 'a cat on a windowsill',
      size: '1024x1024'
    })
  })

  it('tolerates a trailing comma in the parameter object', () => {
    const composed = composeFinalPrompt({ prompt: 'a cat', params: '{"size":"1024x1024",}' })
    expect(JSON.parse(composed)).toEqual({ prompt: 'a cat', size: '1024x1024' })
  })

  it('keeps plain text when the parameter object is empty', () => {
    expect(composeFinalPrompt({ prompt: 'a cat', params: '{}' })).toBe('a cat')
  })

  it('appends a non-JSON parameter line on its own line', () => {
    expect(composeFinalPrompt({ prompt: 'a cat', params: '时长 5 秒，比例 9:16' })).toBe(
      'a cat\n\n时长 5 秒，比例 9:16'
    )
  })

  it('does not double up on whitespace or empty descriptions', () => {
    expect(composeFinalPrompt({ prompt: '  a cat  ', params: '   ' })).toBe('a cat')
    expect(composeFinalPrompt({ prompt: '', params: '--ar 1:1' })).toBe('--ar 1:1')
  })
})
