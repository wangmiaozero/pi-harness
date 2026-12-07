import { expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import { registerModelPreferences } from './register-model-preferences'
import type { ModelService } from '../services/model-service'
import type { ProviderService } from '../services/provider-service'
import type { IpcHandleRegistrar } from './trusted-ipc'

function setup() {
  const handlers = new Map<string, (_event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const ipc = {
    handle: (channel: string, handler: never) => handlers.set(channel, handler)
  } as IpcHandleRegistrar
  const setVisibility = vi.fn<ModelService['setVisibility']>(async () => [])
  const setCapabilities = vi.fn<ModelService['setCapabilities']>(async () => [])
  const setFastMode = vi.fn<ProviderService['setFastMode']>(async (enabled) => enabled)
  const fastMode = vi.fn<ProviderService['fastMode']>(async () => true)
  registerModelPreferences(
    ipc,
    (run) => run(),
    { setVisibility, setCapabilities },
    { fastMode, setFastMode }
  )
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args)
  return { call, setCapabilities }
}

it('rejects a malformed batch capability request before touching any model', async () => {
  const { call, setCapabilities } = setup()

  for (const input of [
    null,
    {},
    { ids: [], patch: { vision: true } },
    { ids: ['openai'], patch: { vision: true } },
    { ids: ['openai::gpt-6.2-sol'], patch: { vision: 'yes' } },
    { ids: ['openai::gpt-6.2-sol'], patch: { video: { i2v: true } } },
    { ids: ['openai::gpt-6.2-sol'], patch: { vision: true, extra: 1 } },
    { ids: ['openai::gpt-6.2-sol'], patch: { videoProtocol: 'nope' } },
    { ids: ['openai::gpt-6.2-sol'], patch: { vision: true }, extra: true }
  ])
    await expect(call(IPC_INVOKE.modelSetCapabilities, input)).rejects.toThrow(
      'Invalid model capability update'
    )
  expect(setCapabilities).not.toHaveBeenCalled()
})

it('forwards the validated capability patch', async () => {
  const { call, setCapabilities } = setup()

  await call(IPC_INVOKE.modelSetCapabilities, {
    ids: ['openai::gpt-6.2-sol', 'openai::gpt-5.1'],
    patch: {
      vision: true,
      video: { t2v: true },
      videoProtocol: 'openai-videos'
    }
  })

  expect(setCapabilities).toHaveBeenCalledExactlyOnceWith(
    ['openai::gpt-6.2-sol', 'openai::gpt-5.1'],
    {
      vision: true,
      video: { t2v: true },
      videoProtocol: 'openai-videos'
    }
  )
})
