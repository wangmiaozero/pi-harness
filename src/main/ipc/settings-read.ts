import type { AppSettings } from '@shared/ipc/api-types'
import { scenePreferencesSchema } from '@shared/market/theme-scene'
import { pickKnownAppSettings } from '@shared/schemas/ipc'
import { normalizePermissionMode } from '@shared/workspace/permission-mode'
import { normalizeAgentMode } from '@shared/workspace/agent-mode'
import { normalizeMascotStyle } from '@shared/constants/mascot'
import { normalizeNavOrder } from '@shared/constants/navigation'
import { normalizeAppTheme } from '@shared/constants/theme'
import { normalizeAppIconPreference } from '@shared/constants/app-icon'
import { normalizeAssistantName, normalizeUserName } from '@shared/constants/chat-participants'
import {
  normalizeMacOS27Background,
  normalizeMacOS27BackgroundImage
} from '@shared/constants/macos27-background'
import { normalizeNoProgressTimeoutMs } from '@shared/workspace/no-progress-timeout'

/**
 * Normalise a settings object before it leaves the main process for the
 * renderer, so the UI and the runtime agree on every field they both read.
 */
export function normalizeSettingsForRead(raw: AppSettings): AppSettings {
  const settings = pickKnownAppSettings(raw)
  settings.theme = normalizeAppTheme(settings.theme)
  settings.macos27Background = normalizeMacOS27Background(settings.macos27Background)
  settings.macos27BackgroundImage = normalizeMacOS27BackgroundImage(
    settings.macos27BackgroundImage
  )
  settings.defaultPermissionMode = normalizePermissionMode(settings.defaultPermissionMode)
  settings.defaultAgentMode = normalizeAgentMode(settings.defaultAgentMode)
  settings.userName = normalizeUserName(settings.userName)
  settings.assistantName = normalizeAssistantName(settings.assistantName)
  settings.appIcon = normalizeAppIconPreference(settings.appIcon)
  settings.mascotStyle = normalizeMascotStyle(settings.mascotStyle)
  if (settings.themeScenes !== undefined) {
    settings.themeScenes = scenePreferencesSchema.safeParse(settings.themeScenes).data ?? {}
  }
  settings.navOrder = normalizeNavOrder(settings.navOrder)
  settings.noProgressTimeoutMs = normalizeNoProgressTimeoutMs(settings.noProgressTimeoutMs)
  return settings
}
