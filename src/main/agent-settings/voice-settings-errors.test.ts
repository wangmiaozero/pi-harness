// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import type { VoiceSettings } from '@shared/agent-settings/schema'
import type { JsonStore } from '../services/storage'
import { DEFAULT_VOICE, LiveVoiceService } from './voice-service'
import { toErrorPayload } from '../services/errors'

// Secret storage and settings files fail with plain errors that name nothing a user can act on.
const mocks = vi.hoisted(() => ({ secretGet: vi.fn(), secretSet: vi.fn(), secretRemove: vi.fn() }))
vi.mock('../security/secret-store', () => ({
  secretStore: {
    getSecret: mocks.secretGet,
    setSecret: mocks.secretSet,
    removeSecret: mocks.secretRemove
  }
}))

const GENERIC = 'An unexpected application error occurred.'

function store(failures: { read?: Error; write?: Error } = {}): JsonStore<VoiceSettings> {
  return {
    read: async () => {
      if (failures.read) throw failures.read
      return { ...DEFAULT_VOICE, enabled: true }
    },
    write: async () => {
      if (failures.write) throw failures.write
    }
  } as unknown as JsonStore<VoiceSettings>
}

function owner(): WebContents {
  return {
    getURL: () => 'file:///app/index.html#/settings/voice',
    once: () => undefined,
    on: () => undefined,
    off: () => undefined,
    isDestroyed: () => false
  } as unknown as WebContents
}

// The payload's userMessage is what the renderer shows; it must never be the generic fallback.
function userMessageOf(error: unknown): string {
  const payload = toErrorPayload(error)
  return payload.userMessage ?? payload.message
}

describe('realtime voice settings errors stay actionable', () => {
  beforeEach(() => {
    mocks.secretGet.mockReset()
    mocks.secretSet.mockReset()
    mocks.secretRemove.mockReset()
  })

  it('reports an unreadable settings file instead of a generic failure', async () => {
    const service = new LiveVoiceService(store({ read: new Error('EACCES') }), () => undefined)
    const message = userMessageOf(await service.settings().catch((e) => e))
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('settings')
  })

  it('reports an unwritable settings file instead of a generic failure', async () => {
    const service = new LiveVoiceService(store({ write: new Error('ENOSPC') }), () => undefined)
    const message = userMessageOf(await service.save({ ...DEFAULT_VOICE }).catch((e) => e))
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('settings')
  })

  it('reports an unavailable credential store instead of a generic failure', async () => {
    mocks.secretGet.mockRejectedValue(new Error('keyring locked'))
    const service = new LiveVoiceService(store(), () => undefined)
    const message = userMessageOf(await service.settings().catch((e) => e))
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('key')
  })

  it('reports a rejected key write instead of a generic failure', async () => {
    mocks.secretSet.mockRejectedValue(new Error('keyring locked'))
    const service = new LiveVoiceService(store(), () => undefined)
    const message = userMessageOf(
      await service.save({ ...DEFAULT_VOICE, apiKey: 'sk-test' }).catch((e) => e)
    )
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('key')
  })

  it('reports an unreadable work conversation instead of a generic failure', async () => {
    const host = {
      hasCredential: async () => true,
      resolve: async () => ({ key: 'k' }),
      context: async () => {
        throw new Error('Unknown session')
      },
      deliver: async () => undefined
    }
    const service = new LiveVoiceService(store(), () => undefined, 'slot', host)
    const message = userMessageOf(
      await service.prepare(owner(), { sessionId: 'gone', shareContext: true }).catch((e) => e)
    )
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('conversation')
  })

  it('keeps its own guidance when a boundary fails with a config error', async () => {
    const host = {
      hasCredential: async () => true,
      resolve: async () => ({ key: 'k' }),
      context: async () => '',
      deliver: async () => undefined
    }
    const service = new LiveVoiceService(
      store({ read: Object.assign(new Error('nope'), { name: 'ConfigError' }) }),
      () => undefined,
      'slot',
      host
    )
    const message = userMessageOf(await service.prepare(owner()).catch((e) => e))
    expect(message).not.toBe(GENERIC)
  })

  it('reset clears every stored key and restores the defaults', async () => {
    const written: VoiceSettings[] = []
    let current: VoiceSettings = { ...DEFAULT_VOICE, enabled: true, adapter: 'doubao-realtime' }
    const keeper = {
      read: async () => current,
      write: async (value: VoiceSettings) => {
        written.push(value)
        current = value
      }
    } as unknown as JsonStore<VoiceSettings>
    mocks.secretGet.mockResolvedValue(null)
    const service = new LiveVoiceService(keeper, () => undefined, 'slot')
    await service.reset()
    // Every adapter slot is removed so no old key can attach to the next configuration.
    expect(mocks.secretRemove.mock.calls.map(([slot]) => slot)).toEqual([
      'slot',
      'slot-gemini',
      'slot-doubao'
    ])
    expect(written.at(-1)).toEqual(DEFAULT_VOICE)
  })

  it('reset reports an unusable credential store instead of a generic failure', async () => {
    mocks.secretRemove.mockRejectedValue(new Error('keyring locked'))
    const service = new LiveVoiceService(store(), () => undefined, 'slot')
    const message = userMessageOf(await service.reset().catch((e) => e))
    expect(message).not.toBe(GENERIC)
    expect(message).toContain('key')
  })

  it('refuses to reset during a live call', async () => {
    const host = {
      hasCredential: async () => true,
      resolve: async () => ({ key: 'k' }),
      context: async () => '',
      deliver: async () => undefined
    }
    const service = new LiveVoiceService(store(), () => undefined, 'slot', host)
    await service.prepare(owner())
    await expect(service.reset()).rejects.toThrow('End the voice call')
    expect(mocks.secretRemove).not.toHaveBeenCalled()
  })
})
