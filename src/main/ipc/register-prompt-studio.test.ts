import { expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerPromptStudioRequests } from './register-prompt-studio'
import type { IpcHandleRegistrar } from './trusted-ipc'

it('validates prompt studio input before calling the model', async () => {
  const handlers = new Map<string, (_event: unknown, input?: unknown) => Promise<unknown>>()
  const ipc = {
    handle: (channel: string, handler: never) => handlers.set(channel, handler)
  } as IpcHandleRegistrar
  const result = {
    prompt: 'a cat',
    translation: '一只猫',
    negative: '',
    params: '',
    note: '',
    reply: '',
    spec: { slug: 'generic', name: 'Generic', kind: 'any' },
    model: { providerKey: 'openai', modelId: 'gpt-5' }
  }
  const generate = vi.fn(async () => result)
  const adjust = vi.fn(async () => result)
  registerPromptStudioRequests(ipc, (run) => run(), { generate, adjust } as never)

  const runGenerate = (input: unknown) => handlers.get(IPC_INVOKE.promptStudioGenerate)!(null, input)
  const runAdjust = (input: unknown) => handlers.get(IPC_INVOKE.promptStudioAdjust)!(null, input)

  await expect(runGenerate({ modelSlug: 'flux', description: ' ', targetLanguage: 'zh-CN' })).rejects.toThrow(
    'Invalid prompt request'
  )
  await expect(runGenerate({ modelSlug: 'flux', description: 'x', targetLanguage: 'auto' })).rejects.toThrow(
    'Invalid prompt request'
  )
  await expect(
    runAdjust({ modelSlug: 'flux', description: 'x', targetLanguage: 'zh-CN', result: {}, instruction: 'y' })
  ).rejects.toThrow('Invalid prompt adjustment request')
  await expect(
    runGenerate({
      modelSlug: 'flux',
      description: 'x',
      targetLanguage: 'zh-CN',
      images: [{ data: 'not base64', mimeType: 'image/png' }]
    })
  ).rejects.toThrow('Invalid prompt request')
  await expect(
    runGenerate({
      modelSlug: 'flux',
      description: 'x',
      targetLanguage: 'zh-CN',
      writer: { providerKey: '', modelId: 'gpt-5' }
    })
  ).rejects.toThrow('Invalid prompt request')
  for (const maxPromptLength of [99, 8_001, 1200.5, '1200']) {
    await expect(
      runGenerate({ modelSlug: 'flux', description: 'x', targetLanguage: 'zh-CN', maxPromptLength })
    ).rejects.toThrow('Invalid prompt request')
  }
  expect(generate).not.toHaveBeenCalled()
  expect(adjust).not.toHaveBeenCalled()

  await expect(
    runGenerate({
      modelSlug: 'flux',
      description: '一只猫',
      targetLanguage: 'zh-CN',
      writer: { providerKey: 'anthropic', modelId: 'claude-sonnet-4' },
      maxPromptLength: 1200
    })
  ).resolves.toEqual(result)
  expect(generate).toHaveBeenCalledWith({
    modelSlug: 'flux',
    description: '一只猫',
    targetLanguage: 'zh-CN',
    writer: { providerKey: 'anthropic', modelId: 'claude-sonnet-4' },
    maxPromptLength: 1200
  })
})
