import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@shared/ipc/api-types'
import { DEFAULT_ASSISTANT_NAME, DEFAULT_USER_NAME } from '@shared/constants/chat-participants'
import { DEFAULT_MACOS27_BACKGROUND } from '@shared/constants/macos27-background'
import { DEFAULT_MASCOT_STYLE } from '@shared/constants/mascot'
import { DEFAULT_NAV_ORDER } from '@shared/constants/navigation'
import { defaultDesktopPetSettings } from '@shared/pet/desktop'
import { DEFAULT_SMART_COMPACTION } from '@shared/workspace/smart-compaction'
import { DEFAULT_TOOL_PRESET } from '@shared/workspace/tool-presets'
import { DEFAULT_NO_PROGRESS_TIMEOUT_MS } from '@shared/workspace/no-progress-timeout'
import { normalizeSettingsForRead } from './settings-read'

function baseSettings(): AppSettings {
  return {
    language: 'auto',
    theme: 'soft-light',
    macos27Background: DEFAULT_MACOS27_BACKGROUND,
    macos27BackgroundImage: null,
    userName: DEFAULT_USER_NAME,
    assistantName: DEFAULT_ASSISTANT_NAME,
    appIcon: 'auto',
    mascotUnlocked: false,
    mascotStyle: DEFAULT_MASCOT_STYLE,
    customSkinId: null,
    petAnimations: true,
    petStatusText: true,
    petAutoSleep: true,
    petSleepMinutes: 10,
    petSound: false,
    chatContentMaxWidth: 760,
    smartCompaction: { ...DEFAULT_SMART_COMPACTION },
    noProgressTimeoutMs: DEFAULT_NO_PROGRESS_TIMEOUT_MS,
    mockMode: false,
    manualCliPath: null,
    manualConfigDir: null,
    autoBackup: true,
    backupRetention: 20,
    developerMode: false,
    defaultToolPreset: DEFAULT_TOOL_PRESET,
    defaultPermissionMode: 'auto',
    defaultAgentMode: 'agent',
    restoreTabs: true,
    autoOpenLastProject: true,
    windowMotionEnabled: false,
    screenMotionEnabled: false,
    composerFireEnabled: false,
    desktopPet: defaultDesktopPetSettings(),
    navOrder: [...DEFAULT_NAV_ORDER]
  }
}

describe('normalizeSettingsForRead', () => {
  it('discards malformed scene preferences before returning settings to the renderer', () => {
    const settings = baseSettings()
    expect(normalizeSettingsForRead(settings).themeScenes).toBeUndefined()
    settings.themeScenes = {
      meadow: { selected: '../invalid', size: 99, visible: true, intensity: 50, texture: true }
    }
    expect(normalizeSettingsForRead(settings).themeScenes).toEqual({})
  })

  it('falls back to the default when the stored no-progress timeout is out of range or malformed', () => {
    const below = baseSettings()
    below.noProgressTimeoutMs = 59_999
    expect(normalizeSettingsForRead(below).noProgressTimeoutMs).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)

    const above = baseSettings()
    above.noProgressTimeoutMs = 86_400_001
    expect(normalizeSettingsForRead(above).noProgressTimeoutMs).toBe(DEFAULT_NO_PROGRESS_TIMEOUT_MS)

    const fractional = baseSettings()
    fractional.noProgressTimeoutMs = 90_000.5
    expect(normalizeSettingsForRead(fractional).noProgressTimeoutMs).toBe(
      DEFAULT_NO_PROGRESS_TIMEOUT_MS
    )

    const missing = baseSettings() as Partial<AppSettings>
    delete missing.noProgressTimeoutMs
    expect(normalizeSettingsForRead(missing as AppSettings).noProgressTimeoutMs).toBe(
      DEFAULT_NO_PROGRESS_TIMEOUT_MS
    )
  })

  it('keeps an in-range stored value', () => {
    const settings = baseSettings()
    settings.noProgressTimeoutMs = 90_000
    expect(normalizeSettingsForRead(settings).noProgressTimeoutMs).toBe(90_000)
  })
})
