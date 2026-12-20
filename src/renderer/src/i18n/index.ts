import { mcpMessages } from '@shared/agent-settings/mcp-messages'
import { skyMessages } from './skydive'
import { imageOptions } from './image-options'
import { imageStudioMessages } from './image-studio'
import { videoStudioMessages } from './video-studio'
import { promptStudioMessages } from './prompt-studio'
import { mediaSidebarMessages } from './media-sidebar'
import { providerDiagnostics } from './provider-diagnostics'
import { providerAccountsEn, providerAccountsZh } from './provider-accounts'
import { providerAdvancedEn, providerAdvancedZh } from './provider-advanced'
import { chatActivity } from './chat-activity'
import { celebrationGiftMessages } from './celebration-gift'
import { seasonalThemeMessages } from './seasonal-theme'
import { festivalMessages } from './festival'
import { christmasEffectsMessages } from './christmas-effects'
import { mcpMarketEn, mcpMarketZh } from './mcp-market'
import { liveVoiceEn, liveVoiceZh } from './live-voice'
import { agentSettingsEn, agentSettingsZh } from './agent-settings'
import { runtimeEn, runtimeZh } from './runtime'
import { createI18n } from 'vue-i18n'
import { resolveAppLocale, type AppLanguage } from '@shared/constants/language'
import { enUS } from './locales/en-US'
import { zhCN } from './locales/zh-CN'
import { zhTW } from './locales/zh-TW'
import { jaJP } from './locales/ja-JP'
import { koKR } from './locales/ko-KR'
import { ruRU } from './locales/ru-RU'
import { frFR } from './locales/fr-FR'
import { deDE } from './locales/de-DE'
import { intelligenceEn, intelligenceZh } from './intelligence'
import {
  intelligenceTw,
  intelligenceJa,
  intelligenceKo,
  intelligenceRu,
  intelligenceFr,
  intelligenceDe
} from './intelligence-locales'
import {
  resourceMarketDe,
  resourceMarketEn,
  resourceMarketFr,
  resourceMarketJa,
  resourceMarketKo,
  resourceMarketRu,
  resourceMarketTw,
  resourceMarketZh
} from './resource-market'

const enMessages = {
  ...enUS,
  celebrationGift: celebrationGiftMessages['en-US'],
  sky: skyMessages['en-US'],
  mcp: mcpMessages['en-US'],
  seasonalTheme: seasonalThemeMessages['en-US'],
  festival: festivalMessages['en-US'],
  christmasEffects: christmasEffectsMessages['en-US'],
  imageStudio: imageStudioMessages['en-US'],
  imageOptions: imageOptions['en-US'],
  videoStudio: videoStudioMessages['en-US'],
  promptStudio: promptStudioMessages['en-US'],
  mediaSidebar: mediaSidebarMessages['en-US'],
  providerDiagnostics: providerDiagnostics['en-US'],
  providerAccounts: providerAccountsEn,
  providerAdvanced: providerAdvancedEn,
  settings: { ...enUS.settings, ...resourceMarketEn },
  workspace: { ...enUS.workspace, activity: chatActivity['en-US'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceEn
} as const

const zhMessages = {
  ...zhCN,
  celebrationGift: celebrationGiftMessages['zh-CN'],
  sky: skyMessages['zh-CN'],
  mcp: mcpMessages['zh-CN'],
  seasonalTheme: seasonalThemeMessages['zh-CN'],
  festival: festivalMessages['zh-CN'],
  christmasEffects: christmasEffectsMessages['zh-CN'],
  imageStudio: imageStudioMessages['zh-CN'],
  imageOptions: imageOptions['zh-CN'],
  videoStudio: videoStudioMessages['zh-CN'],
  promptStudio: promptStudioMessages['zh-CN'],
  mediaSidebar: mediaSidebarMessages['zh-CN'],
  providerDiagnostics: providerDiagnostics['zh-CN'],
  providerAccounts: providerAccountsZh,
  providerAdvanced: providerAdvancedZh,
  settings: { ...zhCN.settings, ...resourceMarketZh },
  workspace: { ...zhCN.workspace, activity: chatActivity['zh-CN'] },
  agentSettings: agentSettingsZh,
  liveVoice: liveVoiceZh,
  mcpMarket: mcpMarketZh,
  runtime: runtimeZh,
  intelligence: intelligenceZh
} as const

const zhTwMessages = {
  ...zhTW,
  celebrationGift: celebrationGiftMessages['zh-TW'],
  sky: skyMessages['zh-TW'],
  mcp: mcpMessages['zh-TW'],
  seasonalTheme: seasonalThemeMessages['zh-TW'],
  festival: festivalMessages['zh-TW'],
  christmasEffects: christmasEffectsMessages['zh-TW'],
  imageStudio: imageStudioMessages['zh-TW'],
  imageOptions: imageOptions['zh-TW'],
  videoStudio: videoStudioMessages['zh-TW'],
  promptStudio: promptStudioMessages['zh-TW'],
  mediaSidebar: mediaSidebarMessages['zh-TW'],
  providerDiagnostics: providerDiagnostics['zh-TW'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...zhTW.settings, ...resourceMarketTw },
  workspace: { ...zhTW.workspace, activity: chatActivity['zh-TW'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceTw
} as const

const jaMessages = {
  ...jaJP,
  celebrationGift: celebrationGiftMessages['ja-JP'],
  sky: skyMessages['ja-JP'],
  mcp: mcpMessages['ja-JP'],
  seasonalTheme: seasonalThemeMessages['ja-JP'],
  festival: festivalMessages['ja-JP'],
  christmasEffects: christmasEffectsMessages['ja-JP'],
  imageStudio: imageStudioMessages['ja-JP'],
  imageOptions: imageOptions['ja-JP'],
  videoStudio: videoStudioMessages['ja-JP'],
  promptStudio: promptStudioMessages['ja-JP'],
  mediaSidebar: mediaSidebarMessages['ja-JP'],
  providerDiagnostics: providerDiagnostics['ja-JP'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...jaJP.settings, ...resourceMarketJa },
  workspace: { ...jaJP.workspace, activity: chatActivity['ja-JP'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceJa
} as const

const koMessages = {
  ...koKR,
  celebrationGift: celebrationGiftMessages['ko-KR'],
  sky: skyMessages['ko-KR'],
  mcp: mcpMessages['ko-KR'],
  seasonalTheme: seasonalThemeMessages['ko-KR'],
  festival: festivalMessages['ko-KR'],
  christmasEffects: christmasEffectsMessages['ko-KR'],
  imageStudio: imageStudioMessages['ko-KR'],
  imageOptions: imageOptions['ko-KR'],
  videoStudio: videoStudioMessages['ko-KR'],
  promptStudio: promptStudioMessages['ko-KR'],
  mediaSidebar: mediaSidebarMessages['ko-KR'],
  providerDiagnostics: providerDiagnostics['ko-KR'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...koKR.settings, ...resourceMarketKo },
  workspace: { ...koKR.workspace, activity: chatActivity['ko-KR'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceKo
} as const

const ruMessages = {
  ...ruRU,
  celebrationGift: celebrationGiftMessages['ru-RU'],
  sky: skyMessages['ru-RU'],
  mcp: mcpMessages['ru-RU'],
  seasonalTheme: seasonalThemeMessages['ru-RU'],
  festival: festivalMessages['ru-RU'],
  christmasEffects: christmasEffectsMessages['ru-RU'],
  imageStudio: imageStudioMessages['ru-RU'],
  imageOptions: imageOptions['ru-RU'],
  videoStudio: videoStudioMessages['ru-RU'],
  promptStudio: promptStudioMessages['ru-RU'],
  mediaSidebar: mediaSidebarMessages['ru-RU'],
  providerDiagnostics: providerDiagnostics['ru-RU'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...ruRU.settings, ...resourceMarketRu },
  workspace: { ...ruRU.workspace, activity: chatActivity['ru-RU'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceRu
} as const

const frMessages = {
  ...frFR,
  celebrationGift: celebrationGiftMessages['fr-FR'],
  sky: skyMessages['fr-FR'],
  mcp: mcpMessages['fr-FR'],
  seasonalTheme: seasonalThemeMessages['fr-FR'],
  festival: festivalMessages['fr-FR'],
  christmasEffects: christmasEffectsMessages['fr-FR'],
  imageStudio: imageStudioMessages['fr-FR'],
  imageOptions: imageOptions['fr-FR'],
  videoStudio: videoStudioMessages['fr-FR'],
  promptStudio: promptStudioMessages['fr-FR'],
  mediaSidebar: mediaSidebarMessages['fr-FR'],
  providerDiagnostics: providerDiagnostics['fr-FR'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...frFR.settings, ...resourceMarketFr },
  workspace: { ...frFR.workspace, activity: chatActivity['fr-FR'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceFr
} as const

const deMessages = {
  ...deDE,
  celebrationGift: celebrationGiftMessages['de-DE'],
  sky: skyMessages['de-DE'],
  mcp: mcpMessages['de-DE'],
  seasonalTheme: seasonalThemeMessages['de-DE'],
  festival: festivalMessages['de-DE'],
  christmasEffects: christmasEffectsMessages['de-DE'],
  imageStudio: imageStudioMessages['de-DE'],
  imageOptions: imageOptions['de-DE'],
  videoStudio: videoStudioMessages['de-DE'],
  promptStudio: promptStudioMessages['de-DE'],
  mediaSidebar: mediaSidebarMessages['de-DE'],
  providerDiagnostics: providerDiagnostics['de-DE'],
  providerAdvanced: providerAdvancedEn,
  providerAccounts: providerAccountsEn,
  settings: { ...deDE.settings, ...resourceMarketDe },
  workspace: { ...deDE.workspace, activity: chatActivity['de-DE'] },
  agentSettings: agentSettingsEn,
  liveVoice: liveVoiceEn,
  mcpMarket: mcpMarketEn,
  runtime: runtimeEn,
  intelligence: intelligenceDe
} as const

type AppMessages = {
  'en-US': typeof enMessages
  'zh-CN': typeof zhMessages
  'zh-TW': typeof zhTwMessages
  'ja-JP': typeof jaMessages
  'ko-KR': typeof koMessages
  'ru-RU': typeof ruMessages
  'fr-FR': typeof frMessages
  'de-DE': typeof deMessages
}

export const messages: AppMessages = {
  'en-US': enMessages,
  'zh-CN': zhMessages,
  'zh-TW': zhTwMessages,
  'ja-JP': jaMessages,
  'ko-KR': koMessages,
  'ru-RU': ruMessages,
  'fr-FR': frMessages,
  'de-DE': deMessages
}

export type AppLocale = keyof typeof messages

export const i18n = createI18n({
  legacy: false,
  locale: resolveLocale('auto'),
  fallbackLocale: 'en-US',
  messages
})

/** Resolve settings language → active locale. The default (`auto`) follows the system. */
export function resolveLocale(language: AppLanguage, systemLocale?: string): AppLocale {
  const nav = systemLocale ?? (typeof navigator !== 'undefined' ? navigator.language : 'en-US')
  return resolveAppLocale(language, nav) as AppLocale
}
