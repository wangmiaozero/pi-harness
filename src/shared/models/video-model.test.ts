import { describe, expect, it } from 'vitest'
import {
  inferVideoProtocol,
  isOpenAiVideosModel,
  isVideoOnlyModel,
  isVideoStudioModel,
  resolveVideoCapabilities
} from './video-model'

describe('video model capabilities', () => {
  it('uses the explicit capability flags first', () => {
    expect(
      resolveVideoCapabilities({
        modelId: 'some-model',
        capabilities: { video: { t2v: true, i2v: false } }
      })
    ).toEqual({ t2v: true, i2v: false })
    expect(
      resolveVideoCapabilities({
        modelId: 'sora-2',
        capabilities: { video: { t2v: false, i2v: false } }
      })
    ).toEqual({ t2v: true, i2v: true })
  })

  it('falls back to documented model ids only when nothing is declared', () => {
    for (const modelId of ['sora-2', 'veo-3.1-generate-preview', 'kling-v2.5', 'wan2.5-t2v', 'seedance-1.0-pro', 'vidu-q2'])
      expect(isVideoStudioModel({ modelId, capabilities: {} })).toBe(true)
    for (const modelId of ['gpt-5.2', 'claude-sonnet-4-5', 'gpt-image-2'])
      expect(isVideoStudioModel({ modelId, capabilities: {} })).toBe(false)
    expect(isVideoStudioModel(null)).toBe(false)
  })

  it('treats a declared video model without text as video-only', () => {
    expect(
      isVideoOnlyModel({ modelId: 'kling', capabilities: { video: { t2v: true, i2v: true } } })
    ).toBe(false)
    expect(
      isVideoOnlyModel({
        modelId: 'kling',
        capabilities: { text: false, video: { t2v: true, i2v: true } }
      })
    ).toBe(true)
  })
})

describe('video routing inference', () => {
  it('infers the protocol from the endpoint the provider already stores', () => {
    expect(inferVideoProtocol('https://dashscope.aliyuncs.com/api/v1')).toBe('dashscope')
    expect(inferVideoProtocol('https://ark.cn-beijing.volces.com/api/v3')).toBe('volcengine')
    expect(inferVideoProtocol('https://generativelanguage.googleapis.com/v1beta')).toBe('google')
    expect(inferVideoProtocol('https://api.minimax.cn/v2')).toBe('minimax')
    expect(inferVideoProtocol('https://api.minimaxi.com/v1')).toBe('minimax')
    expect(inferVideoProtocol('https://api.vidu.cn/ent/v2')).toBe('vidu')
    expect(inferVideoProtocol('https://api.dev.runwayml.com/v1')).toBe('runway')
    expect(inferVideoProtocol('https://api.lumalabs.ai/dream-machine/v1')).toBe('luma')
    expect(inferVideoProtocol('https://open.bigmodel.cn/api/paas/v4')).toBe('zhipu')
    expect(inferVideoProtocol('https://api.siliconflow.cn/v1')).toBe('siliconflow')
    expect(inferVideoProtocol('https://api.stability.ai/v2beta')).toBe('stability')
    expect(inferVideoProtocol('https://api.openai.com/v1')).toBe('openai-videos')
    expect(inferVideoProtocol('https://relay.example.test/v1')).toBe('openai-videos')
    expect(inferVideoProtocol(null)).toBe('openai-videos')
  })
})

describe('openai-videos native models', () => {
  it('recognises the Sora family and nothing else', () => {
    expect(isOpenAiVideosModel('sora-2')).toBe(true)
    expect(isOpenAiVideosModel('openai/sora-2-pro')).toBe(true)
    expect(isOpenAiVideosModel('SORA')).toBe(true)
    expect(isOpenAiVideosModel('kling-o1-720p')).toBe(false)
    expect(isOpenAiVideosModel('vidu-q3-turbo-540p')).toBe(false)
    expect(isOpenAiVideosModel('manxue-2.5')).toBe(false)
  })
})
