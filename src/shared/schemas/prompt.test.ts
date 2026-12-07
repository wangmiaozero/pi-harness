import { describe, expect, it } from 'vitest'
import { promptStudioAdjustSchema, promptStudioGenerateSchema } from './prompt'

/** A real 1x1 PNG as valid base64 (no data: prefix). */
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AABAAI/AMRdj0AAAAASUVORK5CYII='
const image = { data: png, mimeType: 'image/png' as const }

const draft = {
  prompt: 'a cat',
  translation: '一只猫',
  negative: '',
  params: '',
  note: '',
  reply: ''
}

describe('prompt studio schemas', () => {
  it('accepts a minimal generate request', () => {
    const parsed = promptStudioGenerateSchema.parse({
      modelSlug: ' midjourney ',
      description: '一只猫',
      targetLanguage: 'zh-CN'
    })
    expect(parsed).toEqual({ modelSlug: 'midjourney', description: '一只猫', targetLanguage: 'zh-CN' })
  })

  it('rejects empty, oversized and unknown fields', () => {
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: 'flux', description: ' ', targetLanguage: 'en-US' }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: '', description: 'x', targetLanguage: 'en-US' }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: 'flux', description: 'x'.repeat(4_001), targetLanguage: 'en-US' }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: 'flux', description: 'x', targetLanguage: 'auto' }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: 'flux', description: 'x', targetLanguage: 'xx-YY' }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ modelSlug: 'flux', description: 'x', targetLanguage: 'en-US', extra: 1 }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse('flux').success).toBe(false)
  })

  it('accepts a writer model and rejects malformed ones', () => {
    const base = { modelSlug: 'flux', description: 'x', targetLanguage: 'en-US' }
    const writer = { providerKey: 'anthropic', modelId: 'claude-sonnet-4' }
    const parsed = promptStudioGenerateSchema.parse({ ...base, writer })
    expect(parsed.writer).toEqual(writer)
    expect(promptStudioGenerateSchema.safeParse({ ...base, writer: { providerKey: '', modelId: 'x' } }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ ...base, writer: { providerKey: 'a' } }).success).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ ...base, writer: { ...writer, extra: 1 } }).success).toBe(false)
    expect(
      promptStudioGenerateSchema.safeParse({ ...base, writer: { ...writer, modelId: 'x'.repeat(201) } })
        .success
    ).toBe(false)
  })

  it('bounds reference images by count, format and payload', () => {
    const base = { modelSlug: 'flux', description: 'x', targetLanguage: 'en-US' }
    expect(promptStudioGenerateSchema.safeParse({ ...base, images: [image] }).success).toBe(true)
    expect(
      promptStudioGenerateSchema.safeParse({ ...base, images: [image, { ...image, mimeType: 'image/jpeg' }] })
        .success
    ).toBe(true)
    expect(
      promptStudioGenerateSchema.safeParse({ ...base, images: [{ ...image, mimeType: 'image/gif' }] }).success
    ).toBe(false)
    expect(
      promptStudioGenerateSchema.safeParse({ ...base, images: [{ ...image, data: 'file:///tmp/a.png' }] })
        .success
    ).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ ...base, images: [{ ...image, extra: 1 }] }).success).toBe(
      false
    )
    expect(
      promptStudioGenerateSchema.safeParse({ ...base, images: Array.from({ length: 7 }, () => image) })
        .success
    ).toBe(false)
    expect(promptStudioGenerateSchema.safeParse({ ...base, images: 'x' }).success).toBe(false)
  })

  it('accepts an adjustment and bounds the history', () => {
    const base = {
      modelSlug: 'veo',
      description: 'a shot',
      targetLanguage: 'en-US',
      result: draft,
      instruction: 'shorter'
    }
    expect(promptStudioAdjustSchema.safeParse(base).success).toBe(true)
    expect(promptStudioAdjustSchema.safeParse({ ...base, instruction: '' }).success).toBe(false)
    expect(promptStudioAdjustSchema.safeParse({ ...base, result: { prompt: 'x' } }).success).toBe(false)
    expect(
      promptStudioAdjustSchema.safeParse({
        ...base,
        history: [{ role: 'system', text: 'x' }]
      }).success
    ).toBe(false)
    expect(
      promptStudioAdjustSchema.safeParse({
        ...base,
        history: Array.from({ length: 21 }, () => ({ role: 'user', text: 'x' }))
      }).success
    ).toBe(false)
  })
})
