import { shortcutOverridesSchema } from '../agent-settings/schema'
/** Runtime schemas for non-domain IPC inputs. */

import { z } from 'zod'
import { scenePreferencesSchema } from '../market/theme-scene'
import {
  CHATGPT_MODEL_ID,
  CHATGPT_MODEL_MODES,
  CHATGPT_ROUTING_MODES
} from '../providers/account-management'
import { APP_LANGUAGES } from '../constants/language'
import { MASCOT_STYLES } from '../constants/mascot'
import { normalizeNavOrder } from '../constants/navigation'
import { normalizeMediaSettings } from '../media/settings'
import { normalizeDesktopPetSettings } from '../pet/desktop'
import { APP_THEMES } from '../constants/theme'
import { APP_ICON_PREFERENCES } from '../constants/app-icon'
import {
  MACOS27_BACKGROUNDS,
  MAX_MACOS27_BACKGROUND_IMAGE_DATA_URL_LENGTH,
  isMacOS27BackgroundImageDataUrl
} from '../constants/macos27-background'
import { FIXED_TOOL_PRESET_VALUES } from '../workspace/tool-presets'
import { PERMISSION_MODES } from '../workspace/permission-mode'
import { AGENT_MODES } from '../workspace/agent-mode'
import { providerKeySchema } from './domain'
import { customSkinSelectionSchema } from './custom-skin'
import { CHAT_PARTICIPANT_NAME_MAX_LENGTH } from '../constants/chat-participants'
import { normalizeNoProgressTimeoutMs } from '../workspace/no-progress-timeout'
import { normalizeSmartCompaction } from '../workspace/smart-compaction'
import { celebrationChatIntent, GIFT_OCCASIONS, MAX_CELEBRATION_CHAT_INPUT_LENGTH } from '../workspace/celebration-gift'
import {
  isBase64ImageWithinLimits,
  MAX_ATTACHED_IMAGE_BASE64_LENGTH
} from '../workspace/image-attachments'

export const projectLinkTargetSchema = z.enum(['author', 'repository'])

/** URLs the desktop shell may open in the user's browser. */
export const externalUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      return ['http:', 'https:', 'mailto:'].includes(new URL(value).protocol)
    } catch {
      return false
    }
  }, 'url must be http(s) or mailto')

/** Text the desktop shell may place on the system clipboard. */
export const clipboardTextSchema = z.string().max(5 * 1024 * 1024)

/** Bounded raster data for an explicit write to the desktop clipboard. */
export const clipboardImageSchema = z
  .strictObject({
    type: z.literal('image'),
    mimeType: z.enum(['image/png', 'image/jpeg']),
    data: z.string().max(MAX_ATTACHED_IMAGE_BASE64_LENGTH)
  })
  .refine(isBase64ImageWithinLimits, 'invalid base64 image data')

export const noArgsSchema = z.tuple([])

export const giftGreetingSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^[^\r\n]+$/u),
  note: z.string().trim().min(1).max(480)
})

export const giftOccasionSchema = z.enum(GIFT_OCCASIONS)

export const giftCollectibleSchema = giftGreetingSchema.extend({
  id: z.string().regex(/^PH-(?:0801|1225)-[A-F0-9]{8}$/),
  collectedAt: z.iso.datetime()
})

export const generateGiftSchema = z.strictObject({
  occasion: giftOccasionSchema,
  locale: z.enum(APP_LANGUAGES).exclude(['auto']),
  message: z
    .string()
    .trim()
    .max(MAX_CELEBRATION_CHAT_INPUT_LENGTH),
  model: z
    .strictObject({
      providerKey: providerKeySchema,
      modelId: z
        .string()
        .trim()
        .min(1)
        .max(256)
        .regex(/^[^\r\n\0]+$/u)
    })
    .optional()
}).refine(({ message, occasion }) => celebrationChatIntent(message) === occasion, {
  path: ['message'],
  message: 'Expected a matching gift request'
})

export const systemPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0'), 'path must not contain null bytes')

export const configFileSchema = z.enum(['models', 'settings'])
export const configContentSchema = z.string().max(5 * 1024 * 1024)

export const overwriteOptionsSchema = z
  .object({ overwrite: z.boolean().optional() })
  .strict()
  .optional()

export const backupReasonSchema = z.string().trim().min(1).max(256).optional()
export const backupRetentionSchema = z.number().int().min(1).max(1000)
export const optionalBooleanSchema = z.boolean().optional()
export const screenMotionActiveSchema = z
  .object({
    active: z.boolean(),
    theme: z.enum(['dark', 'light']),
    kind: z.enum(['glow', 'burning']).optional()
  })
  .strict()
export const modelCompositeIdSchema = z
  .string()
  .max(386)
  .refine((value) => {
    const separator = value.indexOf('::')
    const provider = value.slice(0, separator)
    const model = value.slice(separator + 2)
    return (
      separator > 0 &&
      providerKeySchema.safeParse(provider).success &&
      model.length > 0 &&
      model.length <= 256 &&
      !model.includes('\0')
    )
  }, 'invalid model id')

const optionalFilesystemPathSchema = systemPathSchema.nullable()

const appSettingsFields = {
  shortcutOverrides: shortcutOverridesSchema,
  language: z.enum(APP_LANGUAGES),
  theme: z.enum(APP_THEMES),
  macos27Background: z.enum(MACOS27_BACKGROUNDS),
  macos27BackgroundImage: z
    .string()
    .max(MAX_MACOS27_BACKGROUND_IMAGE_DATA_URL_LENGTH)
    .refine(isMacOS27BackgroundImageDataUrl, 'invalid macOS 27 background image')
    .nullable(),
  userName: z.string().max(CHAT_PARTICIPANT_NAME_MAX_LENGTH),
  assistantName: z.string().max(CHAT_PARTICIPANT_NAME_MAX_LENGTH),
  appIcon: z.enum(APP_ICON_PREFERENCES),
  mascotUnlocked: z.boolean(),
  mascotStyle: z.preprocess(
    (value) => (value === 'wallpaperEngine' ? 'ropeDeepseek' : value),
    z.enum(MASCOT_STYLES)
  ),
  customSkinId: customSkinSelectionSchema,
  themeScenes: scenePreferencesSchema,
  petAnimations: z.boolean(),
  petStatusText: z.boolean(),
  petAutoSleep: z.boolean(),
  petSleepMinutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  petSound: z.boolean(),
  chatContentMaxWidth: z.number().int().min(560).max(2400),
  smartCompaction: z.unknown().transform((value) => normalizeSmartCompaction(value)),
  noProgressTimeoutMs: z.unknown().transform((value) => normalizeNoProgressTimeoutMs(value)),
  mockMode: z.boolean(),
  manualCliPath: optionalFilesystemPathSchema,
  manualConfigDir: optionalFilesystemPathSchema,
  autoBackup: z.boolean(),
  backupRetention: backupRetentionSchema,
  developerMode: z.boolean(),
  defaultToolPreset: z.enum(FIXED_TOOL_PRESET_VALUES),
  defaultPermissionMode: z.enum(PERMISSION_MODES),
  defaultAgentMode: z.enum(AGENT_MODES),
  restoreTabs: z.boolean(),
  autoOpenLastProject: z.boolean(),
  windowMotionEnabled: z.boolean(),
  screenMotionEnabled: z.boolean(),
  composerFireEnabled: z.boolean(),
  desktopPet: z.unknown().transform((v) => normalizeDesktopPetSettings(v)),
  navOrder: z.array(z.unknown()).max(32).transform(normalizeNavOrder),
  media: z.unknown().transform((v) => normalizeMediaSettings(v))
}

export const appSettingsPatchSchema = z.object(appSettingsFields).partial().strict()

export function pickKnownAppSettings<T extends object>(value: T): T {
  const source = value as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const key of Object.keys(appSettingsFields)) {
    if (key in source) picked[key] = source[key]
  }
  return picked as T
}

export const uiStateSchema = z
  .record(z.string().min(1).max(128), z.unknown())
  .superRefine((value, context) => {
    try {
      if (JSON.stringify(value).length > 2 * 1024 * 1024) {
        context.addIssue({ code: 'custom', message: 'UI state is too large' })
      }
    } catch {
      context.addIssue({ code: 'custom', message: 'UI state must be JSON serializable' })
    }
  })

export const pasteSaveSchema = z
  .object({
    sessionId: z.string().min(1).max(128).nullable(),
    files: z
      .array(
        z.object({
          name: z.string().max(255).optional(),
          mimeType: z.string().max(128).optional(),
          data: z.instanceof(ArrayBuffer)
        })
      )
      .min(1)
      .max(10)
  })
  .strict()

export const permissionModeSchema = z.enum(['ask', 'accept-edits', 'auto'])

export const permissionDecisionSchema = z
  .object({
    requestId: z.string().min(1).max(128),
    approved: z.boolean()
  })
  .strict()

export const permissionModeInputSchema = z
  .object({
    sessionId: z.string().min(1).max(128),
    mode: permissionModeSchema
  })
  .strict()

export const chatGptAccountIdSchema = z
  .string()
  .regex(/^chatgpt-account-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
export const chatGptVerifySchema = z.strictObject({
  id: chatGptAccountIdSchema,
  modelId: z.string().regex(CHATGPT_MODEL_ID)
})
export const chatGptModelEnabledSchema = chatGptVerifySchema.extend({ enabled: z.boolean() })
export const chatGptModelSelectionSchema = z.strictObject({
  id: chatGptAccountIdSchema,
  modelIds: z.array(chatGptVerifySchema.shape.modelId).max(1000),
  mode: z.enum(CHATGPT_MODEL_MODES),
  addedModelIds: z.array(chatGptVerifySchema.shape.modelId).max(1000),
  routingOnly: z.boolean().optional()
})
export const chatGptImportAccountSchema = z.strictObject({ password: z.string().min(12).max(128) })
export const chatGptExportAccountSchema = chatGptImportAccountSchema.extend({
  id: chatGptAccountIdSchema
})
export const chatGptFallbackSchema = z.strictObject({
  id: chatGptAccountIdSchema,
  enabled: z.boolean()
})
export const chatGptRoutingModeSchema = z.enum(CHATGPT_ROUTING_MODES)
export const chatGptResetPolicySchema = z.strictObject({
  id: chatGptAccountIdSchema,
  week: z.boolean(),
  expiring: z.boolean(),
  leadMinutes: z.number().int().min(5).max(1440)
})
export const chatGptLabelSchema = z.strictObject({
  id: chatGptAccountIdSchema,
  label: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
})
export const localAccountsInputSchema = z.strictObject({ refresh: z.boolean() })
export const usageRangeSchema = z
  .strictObject({
    start: z.number().int().min(0).max(8_640_000_000_000_000),
    end: z.number().int().min(0).max(8_640_000_000_000_000),
    provider: providerKeySchema.optional(),
    modelId: z.string().min(1).max(256).optional(),
    timeZone: z
      .string()
      .min(1)
      .max(80)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value })
          return true
        } catch {
          return false
        }
      })
  })
  .refine(({ start, end }) => start < end)
