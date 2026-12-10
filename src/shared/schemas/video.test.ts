import { describe, expect, it } from 'vitest'
import {
  modelMediaFormSchema,
  videoCustomJsonSchema,
  videoGenerationRequestSchema,
  videoModelMediaSchema
} from './video'

const base = {
  providerKey: 'relay',
  modelId: 'sora-2',
  mode: 't2v' as const,
  prompt: 'a slow push-in through neon rain'
}

describe('video generation request schema', () => {
  it('accepts a text-to-video request and applies no defaults', () => {
    expect(videoGenerationRequestSchema.parse(base)).toEqual(base)
  })

  it('requires a source image for image-to-video', () => {
    const result = videoGenerationRequestSchema.safeParse({ ...base, mode: 'i2v' })
    expect(result.success).toBe(false)
  })

  it('rejects a source image on text-to-video', () => {
    const result = videoGenerationRequestSchema.safeParse({
      ...base,
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })
    expect(result.success).toBe(false)
  })

  it('rejects size together with resolution or aspectRatio', () => {
    expect(videoGenerationRequestSchema.safeParse({ ...base, size: '1280x720', resolution: '720p' }).success).toBe(false)
    expect(videoGenerationRequestSchema.safeParse({ ...base, size: '16:9', aspectRatio: '16:9' }).success).toBe(false)
  })

  it('accepts a media session id and rejects a filesystem-shaped one', () => {
    expect(videoGenerationRequestSchema.parse({ ...base, sessionId: 's-42_ab' })).toEqual({
      ...base,
      sessionId: 's-42_ab'
    })
    expect(videoGenerationRequestSchema.safeParse({ ...base, sessionId: '../etc' }).success).toBe(
      false
    )
    expect(videoGenerationRequestSchema.safeParse({ ...base, sessionId: '' }).success).toBe(false)
  })

  it('bounds duration and rejects unknown fields', () => {
    expect(videoGenerationRequestSchema.safeParse({ ...base, duration: 1 }).success).toBe(false)
    expect(videoGenerationRequestSchema.safeParse({ ...base, duration: 31 }).success).toBe(false)
    expect(videoGenerationRequestSchema.safeParse({ ...base, duration: 8 }).success).toBe(true)
    expect(videoGenerationRequestSchema.safeParse({ ...base, apiKey: 'sk-live-key-123456' }).success).toBe(false)
  })
})

describe('custom JSON mapping schema', () => {
  const mapping = {
    createPath: '/videos',
    queryPath: '/videos/{taskId}',
    response: { taskId: 'data.id' }
  }

  it('accepts a same-origin mapping with a task id placeholder', () => {
    expect(videoCustomJsonSchema.parse(mapping)).toEqual(mapping)
  })

  it('rejects paths that carry a protocol, traversal, a fragment or encoded separators', () => {
    for (const createPath of ['https://evil.test/videos', '/../videos', '/videos#frag', '/a%2f..%2fb'])
      expect(videoCustomJsonSchema.safeParse({ ...mapping, createPath }).success).toBe(false)
  })

  it('accepts a query string so a vendor can key polling off a query parameter', () => {
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        queryPath: '/video/status?requestId={taskId}&detail=1'
      }).success
    ).toBe(true)
  })

  it('rejects malformed query strings', () => {
    for (const queryPath of ['/videos?x=1#frag', '/videos?', '/videos?a b=1', '/videos?a=1&&b=2', '/videos?=1'])
      expect(videoCustomJsonSchema.safeParse({ ...mapping, queryPath }).success).toBe(false)
  })

  it('reads a result url out of an array in the response', () => {
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        response: { taskId: 'data.requestId', resultUrl: 'data.results.videos.0.url' }
      }).success
    ).toBe(true)
  })

  it('keeps array indices out of request body field paths', () => {
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        fields: { sourceImage: 'input.images.0.url' }
      }).success
    ).toBe(false)
  })

  it('requires {taskId} in the query path', () => {
    expect(videoCustomJsonSchema.safeParse({ ...mapping, queryPath: '/videos' }).success).toBe(false)
  })

  it('accepts a content path that names the task, and only that', () => {
    expect(
      videoCustomJsonSchema.safeParse({ ...mapping, contentPath: '/videos/{taskId}/content' })
        .success
    ).toBe(true)
    expect(videoCustomJsonSchema.safeParse({ ...mapping, contentPath: '/videos/content' }).success)
      .toBe(false)
    expect(
      videoCustomJsonSchema.safeParse({ ...mapping, contentPath: 'https://evil.test/{taskId}' })
        .success
    ).toBe(false)
  })

  it('rejects credentials and routed parameters inside literal bodies', () => {
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        fixedBody: { apiKey: 'sk-live-key-123456' }
      }).success
    ).toBe(false)
    expect(
      videoCustomJsonSchema.safeParse({ ...mapping, fixedBody: { prompt: 'frozen prompt' } }).success
    ).toBe(false)
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        fixedHeaders: { Authorization: 'Bearer abcdefghijk' }
      }).success
    ).toBe(false)
  })

  it('rejects field paths that prefix each other and duplicated state values', () => {
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        fields: { prompt: 'input.prompt', model: 'input.prompt.text' }
      }).success
    ).toBe(false)
    expect(
      videoCustomJsonSchema.safeParse({
        ...mapping,
        states: { completed: ['DONE'], failed: ['done'] }
      }).success
    ).toBe(false)
  })
})

describe('openai-videos reference form schema', () => {
  it('accepts the two documented shapes and rejects anything else', () => {
    expect(
      modelMediaFormSchema.parse({ protocol: 'openai-videos', openaiReference: 'json' })
    ).toEqual({ protocol: 'openai-videos', openaiReference: 'json' })
    expect(
      modelMediaFormSchema.parse({ protocol: 'openai-videos', openaiReference: 'multipart' })
    ).toEqual({ protocol: 'openai-videos', openaiReference: 'multipart' })
    expect(
      modelMediaFormSchema.safeParse({ protocol: 'openai-videos', openaiReference: 'url' }).success
    ).toBe(false)
  })

  it('keeps it optional in the stored metadata so older models still parse', () => {
    expect(videoModelMediaSchema.parse({ protocol: 'openai-videos' })).toEqual({
      protocol: 'openai-videos'
    })
    expect(
      videoModelMediaSchema.safeParse({ protocol: 'openai-videos', openaiReference: 1 }).success
    ).toBe(false)
  })
})
