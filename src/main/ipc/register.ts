import { registerImageRequests } from './register-image-requests'
import { registerMediaOutputRequests } from './register-media-output'
import { registerVideoRequests } from './register-video-requests'
import { registerPromptStudioRequests } from './register-prompt-studio'
import type { VideoService } from '../services/video/video-service'
import type { VideoTurnCache } from '../services/video/video-turn-cache'
import type { ImageOutputService } from '../services/media/image-output-service'
import type { MediaProjectService } from '../services/media/media-project-service'
import type { PromptStudioService } from '../services/prompt-studio/prompt-studio-service'
import { registerProviderConnection } from './register-provider-connection'
import { registerProviderGatewaySwitch } from './register-provider-gateway-switch'
import { registerModelPreferences } from './register-model-preferences'
import { createVoiceHost } from '../agent-settings/voice-host'
import { registerAgentSettingsIpc } from './register-agent-settings'
import type { HarnessPluginHost } from '../harness/plugins/plugin-host'
import { registerHarnessPluginsIpc } from './register-harness-plugins'
import fs from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'
import type { RuntimeManager } from '../runtime/runtime-manager'
import {
  piMaintenanceTargetSchema,
  runtimeSwitchSchema,
  runtimeMaintenanceSchema
} from '@shared/runtime/schema'
/**
 * IPC handler registration — all channels validated; errors become AppErrorPayload.
 */

import {
  BrowserWindow,
  ipcMain as electronIpcMain,
  shell,
  clipboard,
  ClipboardItem,
  nativeImage,
  app,
  nativeTheme,
  dialog
} from 'electron'
import type { OpenDialogOptions, SaveDialogOptions } from 'electron'
import { IPC_EVENT, IPC_INVOKE } from '@shared/ipc/channels'
import { NODE_DOWNLOAD_URL, PI_INSTALL_COMMAND } from '@shared/constants/pi-install'
import { toErrorPayload } from '../services/errors'
import { log } from '../services/logger'
import { savePastedFiles } from '../services/paste-store'
import {
  pasteSaveSchema,
  externalUrlSchema,
  clipboardTextSchema,
  clipboardImageSchema
} from '@shared/schemas/ipc'
import { APP_VERSION, PROJECT_LINK_URLS } from '@shared/constants/index'
import { normalizePermissionMode } from '@shared/workspace/permission-mode'
import {
  normalizeDesktopPetSettings,
  type PetPackDetail,
  type PetPackInstallResult,
  type PetPackSummary
} from '@shared/pet/desktop'
import type { PetPackInstallSource } from '../pet/registry'
import type { AppLanguage } from '@shared/constants/language'
import { normalizeAgentMode } from '@shared/workspace/agent-mode'
import type { AppSettings, ScreenMotionActivePayload } from '@shared/ipc/api-types'
import type { JsonStore } from '../services/storage'
import type { PiConfigService } from '../pi/config-service'
import type { ProviderService } from '../services/provider-service'
import type { ModelService } from '../services/model-service'
import { registerFreeModelHandlers } from '../services/free-models/free-model-service'
import type { BackupService } from '../backup/backup-service'
import type { SkillsService } from '../services/skills-service'
import type { DiagnosticsService } from '../services/diagnostics-service'
import { piProcess } from '../process/pi-process'
import { logFilePath } from '../services/app-paths'
import { readTextFile } from '../services/storage'
import {
  builtinSkillMutationTargetSchema,
  optionalProjectRootSchema,
  piPackageRegistryDetailSchema,
  piPackageRegistrySearchSchema,
  piPackageTargetSchema,
  piPackageTargetsSchema,
  providerModelDiscoverySchema,
  skillFormSchema,
  skillImportSchema
} from '@shared/schemas/domain'
import { SecurityError, ValidationError } from '../services/errors'
import {
  cancelUpdate,
  retryUpdate,
  deferUpdate,
  revealUpdate,
  updatePreferences,
  checkForUpdates,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  applyUpdate,
  openReleasePage
} from '../updater'
import { updatePreferencesSchema } from '@shared/schemas/update'
import { registerWorkspaceIpc, type WorkspaceServices } from './register-workspace'
import { createTrustedIpcMain } from './trusted-ipc'
import type { CapabilityService } from '../capabilities/capability-service'
import { capabilityMutationSchema, capabilityToggleSchema } from '@shared/capabilities/schema'
import { findTrustedCapability } from '@shared/capabilities/catalog'
import type { EnvironmentManager } from '../environment/environment-manager'
import {
  DEFAULT_MASCOT_STYLE,
  isMascotUnlockAnswer,
  normalizeMascotStyle
} from '@shared/constants/mascot'
import { installAppMenu } from '../window/app-menu'
import { normalizeNavOrder } from '@shared/constants/navigation'
import { normalizeAppTheme, themeAppearance } from '@shared/constants/theme'
import { normalizeAppIconPreference } from '@shared/constants/app-icon'
import { normalizeAssistantName, normalizeUserName } from '@shared/constants/chat-participants'
import {
  normalizeMacOS27Background,
  normalizeMacOS27BackgroundImage
} from '@shared/constants/macos27-background'
import { providerKeySchema, backupIdSchema, pathSegmentSchema } from '@shared/schemas/domain'
import {
  appSettingsPatchSchema,
  giftGreetingSchema,
  giftOccasionSchema,
  pickKnownAppSettings,
  backupReasonSchema,
  backupRetentionSchema,
  configContentSchema,
  configFileSchema,
  modelCompositeIdSchema,
  noArgsSchema,
  generateGiftSchema,
  optionalBooleanSchema,
  overwriteOptionsSchema,
  projectLinkTargetSchema,
  screenMotionActiveSchema,
  systemPathSchema,
  uiStateSchema
} from '@shared/schemas/ipc'
import type { ZodType } from 'zod'
import { OpenPathPolicy } from '../security/open-path-policy'
import { FileSystemError } from '../services/errors'
import { checkNetwork } from '../services/network-check'
import type { HarnessRuntime } from '../harness/harness-runtime'
import type { OrchestratorService } from '../harness/orchestrator/orchestrator-service'
import { registerProviderAccounts } from './register-provider-accounts'
import type { ChatGptAccounts } from '../services/chatgpt-accounts'
import type { LocalProviderGateway } from '../services/local-provider-gateway'
import { registerLocalProviderGateway } from './register-local-provider-gateway'
import type { LocalAccountDiscovery } from '../services/local-account-discovery'
import type { ProviderQuota } from '../services/provider-quota'
import { registerHarnessIpc } from './register-harness'
import type { CustomSkinService } from '../skins/custom-skin-service'
import { registerUniversalIpc } from './register-universal'
import { registerIntelligenceIpc } from './register-intelligence'
import type { ProjectIntelligenceService } from '../intelligence/service'
import type { ArchitectureViewer } from '../intelligence/viewer'
import type { UniversalSessionService } from '../universal/service'
import type { UniversalHandoffService } from '../universal/handoff'
import type { CelebrationGiftService } from '../services/celebration-gift-service'
import type { SeasonalThemeService } from '../market/seasonal-theme'
import { registerSeasonalIpc } from './register-seasonal'
import { z } from 'zod'

export interface Services {
  runtimes: RuntimeManager
  intelligence: ProjectIntelligenceService
  architectureViewer: ArchitectureViewer
  universal: UniversalSessionService
  universalHandoff: UniversalHandoffService
  celebrationGift: CelebrationGiftService
  seasonal: SeasonalThemeService
  settingsStore: JsonStore<AppSettings>
  uiStateStore: JsonStore<Record<string, unknown>>
  config: PiConfigService
  providers: ProviderService
  providerGateway?: LocalProviderGateway
  chatGpt?: ChatGptAccounts
  openRouter?: import('../services/openrouter-authorization').OpenRouterAuthorization
  localAccounts?: LocalAccountDiscovery
  providerQuota?: ProviderQuota
  freeModels?: import('../services/free-models/free-model-service').FreeModelService
  models: ModelService
  video: VideoService
  /** Reference-image files for video turns, indexed under user data. */
  videoTurnImages: VideoTurnCache
  imageOutput: ImageOutputService
  /** Media-only project folders; never merged with Home's imported projects. */
  mediaProjects: MediaProjectService
  promptStudio: PromptStudioService
  backup: BackupService
  skills: SkillsService
  capabilities: CapabilityService
  diagnostics: DiagnosticsService
  customSkins: CustomSkinService
  environment: EnvironmentManager
  harness: HarnessRuntime
  harnessPlugins?: HarnessPluginHost
  orchestrator?: OrchestratorService
  workspace: WorkspaceServices
  petRemovePack: (id: string) => Promise<void>
  petSetActivePack: (id: string) => Promise<PetPackDetail | null>
  petImportPack: (source: PetPackInstallSource) => Promise<PetPackInstallResult>
  petListPacks: () => Promise<PetPackSummary[]>
  petPackDetail: (id: string) => Promise<PetPackDetail | null>
  marketSearch: (
    query: string,
    kind: 'all' | 'theme' | 'pet',
    refresh: boolean
  ) => Promise<import('@shared/market/types').MarketSearchResult>
  marketInstalled: () => Promise<import('@shared/market/types').MarketInstalled>
  marketRefresh: () => Promise<import('@shared/market/types').MarketInstalled>
  marketInstall: (
    name: string,
    version?: string
  ) => Promise<import('@shared/market/types').MarketInstallResult>
  marketUninstall: (name: string) => Promise<void>
  marketCancel: (name: string) => void
  getMainWindow: () => BrowserWindow | null
  setAppIcon: (settings: AppSettings) => void
  setScreenMotionActive: (payload: ScreenMotionActivePayload) => void
  setDesktopPetSettings: (settings: AppSettings['desktopPet'], language: AppLanguage) => void
}

function wrap<T>(
  fn: () => Promise<T>
): Promise<{ ok: true; data: T } | { ok: false; error: ReturnType<typeof toErrorPayload> }> {
  return fn()
    .then((data) => ({ ok: true as const, data }))
    .catch((err) => {
      const payload = toErrorPayload(err)
      if (payload.code === 'GIT_ERROR') {
        log.git.warn('operation failed', {
          code: payload.code,
          message: payload.userMessage ?? payload.message,
          details: payload.details
        })
      } else {
        log.ipc.error('handler failed:', payload.message, payload)
      }
      return { ok: false as const, error: payload }
    })
}

function parseInput<T>(schema: ZodType<T>, input: unknown, message: string): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new ValidationError(message, { issues: parsed.error.issues })
  return parsed.data
}

export function registerIpc(services: Services): void {
  const {
    settingsStore,
    uiStateStore,
    config,
    providers,
    models,
    video,
    videoTurnImages,
    backup,
    skills,
    capabilities,
    diagnostics,
    customSkins,
    environment
  } = services
  const ipcMain = createTrustedIpcMain(electronIpcMain, services.getMainWindow, () =>
    wrap(async () => {
      throw new SecurityError('Untrusted IPC sender')
    })
  )
  const openPathPolicy = new OpenPathPolicy({
    settingsStore,
    skills,
    access: services.workspace.access
  })
  registerIntelligenceIpc(ipcMain, wrap, services.intelligence, services.architectureViewer)
  registerAgentSettingsIpc(
    ipcMain,
    wrap,
    config,
    services.workspace.access,
    services.getMainWindow,
    createVoiceHost(config, services.providers, services.workspace)
  )
  const runtimePathGrants = new Map<string, string>()

  ipcMain.handle(IPC_INVOKE.celebrationGiftGet, (_event, ...args) =>
    wrap(async () => {
      const [occasion] = parseInput(z.tuple([giftOccasionSchema]), args, 'Invalid gift request')
      return services.celebrationGift.get(occasion)
    })
  )
  ipcMain.handle(IPC_INVOKE.celebrationGiftGenerate, (_event, ...args) =>
    wrap(async () => {
      const [input] = parseInput(
        z.tuple([generateGiftSchema]),
        args,
        'Invalid gift request'
      )
      return services.celebrationGift.generate(input)
    })
  )
  ipcMain.handle(IPC_INVOKE.celebrationGiftSave, (_event, ...args) =>
    wrap(async () => {
      const [occasion, greeting] = parseInput(
        z.tuple([giftOccasionSchema, giftGreetingSchema]),
        args,
        'Invalid gift greeting'
      )
      return services.celebrationGift.save(occasion, greeting)
    })
  )

  ipcMain.handle(IPC_INVOKE.runtimeDiagnostics, (_event, ...input) =>
    wrap(async () => {
      parseInput(noArgsSchema, input, 'Invalid runtime request')
      return services.runtimes.diagnostics()
    })
  )
  ipcMain.handle(IPC_INVOKE.runtimeSwitch, (_event, input) =>
    wrap(async () => {
      const { kind, selection } = parseInput(
        runtimeSwitchSchema,
        input,
        'Invalid runtime selection'
      )
      if (selection.source === 'custom') {
        const current = (await services.runtimes.configuration())[kind]
        const selectedPath = await fs.realpath(selection.customPath!).catch(() => null)
        const savedPath =
          current.source === 'custom' && current.customPath
            ? await fs.realpath(current.customPath).catch(() => null)
            : null
        if (
          !selectedPath ||
          (selectedPath !== savedPath && runtimePathGrants.get(kind) !== selectedPath)
        ) {
          throw new SecurityError(
            'Choose the executable with the file picker before applying a custom runtime'
          )
        }
      }
      const result = await services.runtimes.switchRuntime(kind, selection)
      piProcess.invalidateCache()
      return result
    })
  )
  for (const [channel, action] of [
    [IPC_INVOKE.runtimeVerify, (kind) => services.runtimes.verify(kind)],
    [IPC_INVOKE.runtimeUpdate, (kind) => environment.maintainRuntime(kind, 'update')],
    [IPC_INVOKE.runtimeRollback, (kind) => environment.maintainRuntime(kind, 'rollback')]
  ] as const satisfies ReadonlyArray<
    readonly [string, (kind: import('@shared/runtime/schema').RuntimeKind) => Promise<unknown>]
  >) {
    ipcMain.handle(channel, (_event, input) =>
      wrap(async () =>
        action(parseInput(runtimeMaintenanceSchema, input, 'Invalid runtime request').kind)
      )
    )
  }
  ipcMain.handle(IPC_INVOKE.runtimeCheckUpdates, (_event, ...input) =>
    wrap(async () => {
      parseInput(noArgsSchema, input, 'Invalid runtime request')
      return services.runtimes.checkUpdates()
    })
  )
  ipcMain.handle(IPC_INVOKE.runtimePick, (_event, input) =>
    wrap(async () => {
      const { kind } = parseInput(runtimeMaintenanceSchema, input, 'Invalid runtime request')
      const result = await dialog.showOpenDialog({
        title: kind === 'pi' ? 'Choose Pi executable' : 'Choose Node.js executable',
        properties: ['openFile']
      })
      if (result.canceled || !result.filePaths[0]) return null
      const selectedPath = await fs.realpath(result.filePaths[0])
      runtimePathGrants.set(kind, selectedPath)
      return selectedPath
    })
  )

  // ---- system ----
  ipcMain.handle(IPC_INVOKE.systemInfo, () =>
    wrap(async () => ({
      platform: process.platform,
      arch: process.arch,
      versions: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node
      },
      appVersion: APP_VERSION,
      packaged: app.isPackaged
    }))
  )
  ipcMain.handle(IPC_INVOKE.systemCheckNetwork, (_e, ...args: unknown[]) =>
    wrap(async () => {
      parseInput(noArgsSchema, args, 'Unexpected network check arguments')
      return checkNetwork()
    })
  )
  ipcMain.handle(IPC_INVOKE.systemOpenPath, (_e, input: unknown) =>
    wrap(async () => {
      const requested = parseInput(systemPathSchema, input, 'Invalid path')
      const authorized = await openPathPolicy.authorize(requested)
      const error = await shell.openPath(authorized)
      if (error) throw new FileSystemError('Failed to open path', { path: authorized, error })
    })
  )
  ipcMain.handle(IPC_INVOKE.systemShowItem, (_e, input: unknown) =>
    wrap(async () => {
      const requested = parseInput(systemPathSchema, input, 'Invalid path')
      shell.showItemInFolder(await openPathPolicy.authorize(requested))
    })
  )
  ipcMain.handle(IPC_INVOKE.systemOpenProjectLink, (_e, input: unknown) =>
    wrap(async () => {
      const target = parseInput(projectLinkTargetSchema, input, 'Invalid project link')
      await shell.openExternal(PROJECT_LINK_URLS[target])
    })
  )
  ipcMain.handle(IPC_INVOKE.systemOpenExternal, (_e, input: unknown) =>
    wrap(async () => {
      const url = parseInput(externalUrlSchema, input, 'Invalid external URL')
      await shell.openExternal(url)
    })
  )
  ipcMain.handle(IPC_INVOKE.systemCopyText, (_e, input: unknown) =>
    wrap(async () => {
      const text = parseInput(clipboardTextSchema, input, 'Invalid clipboard text')
      clipboard.writeText(text)
    })
  )
  ipcMain.handle(IPC_INVOKE.systemCopyImage, (_e, input: unknown) =>
    wrap(async () => {
      const image = parseInput(clipboardImageSchema, input, 'Invalid clipboard image')
      const decoded = nativeImage.createFromDataURL(`data:${image.mimeType};base64,${image.data}`)
      if (decoded.isEmpty()) throw new ValidationError('Could not decode clipboard image')
      const png = new Blob([new Uint8Array(decoded.toPNG())], { type: 'image/png' })
      await clipboard.write([new ClipboardItem({ 'image/png': png })])
    })
  )

  // ---- pi ----
  ipcMain.handle(IPC_INVOKE.piDetect, () => wrap(() => environment.detect()))
  ipcMain.handle(IPC_INVOKE.piGetTerminalInstallation, (_event, ...args: unknown[]) =>
    wrap(() => {
      parseInput(noArgsSchema, args, 'Invalid terminal installation request')
      return environment.getTerminalPi()
    })
  )
  ipcMain.handle(IPC_INVOKE.piGetVersion, () =>
    wrap(async () => {
      const s = settingsStore.peek()
      const cli = await piProcess.resolveCliPath(s.manualCliPath)
      const version = cli ? await piProcess.version() : null
      return { cli, version }
    })
  )
  ipcMain.handle(IPC_INVOKE.piRunHelp, () => wrap(() => piProcess.help()))
  ipcMain.handle(IPC_INVOKE.piCheckLatest, () => wrap(() => environment.checkLatest()))
  ipcMain.handle(IPC_INVOKE.piInstall, () => wrap(() => environment.installPi()))
  ipcMain.handle(IPC_INVOKE.piBootstrap, () => wrap(() => environment.bootstrap()))
  ipcMain.handle(IPC_INVOKE.piInstallNode, () => wrap(() => environment.installNode()))
  ipcMain.handle(IPC_INVOKE.piReinstall, (_event, target: unknown) =>
    wrap(() =>
      environment.reinstallPi(
        parseInput(piMaintenanceTargetSchema, target, 'Invalid Pi installation')
      )
    )
  )
  ipcMain.handle(IPC_INVOKE.piGetInstallTask, () => wrap(async () => environment.getTask()))
  ipcMain.handle(IPC_INVOKE.piCancelInstall, () => wrap(() => environment.cancel()))
  ipcMain.handle(IPC_INVOKE.piUpdate, (_e, force: unknown, target: unknown) =>
    wrap(() =>
      environment.updatePi(
        parseInput(optionalBooleanSchema, force, 'Invalid update option') ?? false,
        parseInput(piMaintenanceTargetSchema, target, 'Invalid Pi installation')
      )
    )
  )
  ipcMain.handle(IPC_INVOKE.piCopyInstallCommand, () =>
    wrap(async () => {
      clipboard.writeText(PI_INSTALL_COMMAND)
      return PI_INSTALL_COMMAND
    })
  )
  ipcMain.handle(IPC_INVOKE.piOpenNodeDownload, () =>
    wrap(async () => {
      await shell.openExternal(NODE_DOWNLOAD_URL)
    })
  )

  if (services.chatGpt && services.localAccounts && services.providerQuota)
    registerProviderAccounts(
      ipcMain,
      wrap,
      services.chatGpt,
      services.localAccounts,
      services.providerQuota,
      services.harness,
      (authorizationUrl) => shell.openExternal(authorizationUrl),
      services.openRouter
    )

  // ---- providers ----
  if (services.providerGateway)
    registerLocalProviderGateway(ipcMain, wrap, services.providerGateway, (value) =>
      clipboard.writeText(value)
    )
  if (services.freeModels) registerFreeModelHandlers(ipcMain, wrap, services.freeModels)
  ipcMain.handle(IPC_INVOKE.providerList, () => wrap(() => providers.list()))
  ipcMain.handle(IPC_INVOKE.providerGet, (_e, key: unknown) =>
    wrap(() => providers.get(parseInput(providerKeySchema, key, 'Invalid provider key')))
  )
  ipcMain.handle(
    IPC_INVOKE.providerCreate,
    (_e, form: unknown, options?: { overwrite?: boolean }) =>
      wrap(() =>
        providers.create(form, parseInput(overwriteOptionsSchema, options, 'Invalid write options'))
      )
  )
  ipcMain.handle(
    IPC_INVOKE.providerUpdate,
    (_e, key: unknown, form: unknown, options?: { overwrite?: boolean }) =>
      wrap(() =>
        providers.update(
          parseInput(providerKeySchema, key, 'Invalid provider key'),
          form,
          parseInput(overwriteOptionsSchema, options, 'Invalid write options')
        )
      )
  )
  ipcMain.handle(IPC_INVOKE.providerDelete, (_e, key: unknown, options?: { overwrite?: boolean }) =>
    wrap(() =>
      providers.delete(
        parseInput(providerKeySchema, key, 'Invalid provider key'),
        parseInput(overwriteOptionsSchema, options, 'Invalid write options')
      )
    )
  )
  ipcMain.handle(
    IPC_INVOKE.providerDuplicate,
    (_e, key: unknown, options?: { overwrite?: boolean }) =>
      wrap(() =>
        providers.duplicate(
          parseInput(providerKeySchema, key, 'Invalid provider key'),
          parseInput(overwriteOptionsSchema, options, 'Invalid write options')
        )
      )
  )
  ipcMain.handle(IPC_INVOKE.providerSetEnabled, (_e, key: unknown, enabled: unknown) =>
    wrap(() =>
      providers.setEnabled(
        parseInput(providerKeySchema, key, 'Invalid provider key'),
        parseInput(optionalBooleanSchema.unwrap(), enabled, 'Invalid enabled state')
      )
    )
  )
  registerProviderConnection(ipcMain, wrap, providers)
  registerProviderGatewaySwitch(ipcMain, wrap, providers)
  registerModelPreferences(ipcMain, wrap, models, providers)
  ipcMain.handle(IPC_INVOKE.providerDiscoverModels, (_e, input: unknown) =>
    wrap(() =>
      providers.discoverModels(
        parseInput(providerModelDiscoverySchema, input, 'Invalid model discovery input')
      )
    )
  )
  ipcMain.handle(IPC_INVOKE.providerCopyApiKey, (_e, key: unknown) =>
    wrap(async () => {
      const provider = parseInput(providerKeySchema, key, 'Invalid provider key')
      clipboard.writeText(await providers.revealApiKey(provider))
    })
  )

  // ---- models ----
  ipcMain.handle(IPC_INVOKE.modelList, () => wrap(() => models.list()))
  ipcMain.handle(IPC_INVOKE.modelCreate, (_e, form: unknown, options?: { overwrite?: boolean }) =>
    wrap(() =>
      models.create(form, parseInput(overwriteOptionsSchema, options, 'Invalid write options'))
    )
  )
  ipcMain.handle(
    IPC_INVOKE.modelUpdate,
    (_e, id: unknown, form: unknown, options?: { overwrite?: boolean }) =>
      wrap(() =>
        models.update(
          parseInput(modelCompositeIdSchema, id, 'Invalid model id'),
          form,
          parseInput(overwriteOptionsSchema, options, 'Invalid write options')
        )
      )
  )
  ipcMain.handle(IPC_INVOKE.modelDelete, (_e, id: unknown, options?: { overwrite?: boolean }) =>
    wrap(() =>
      models.delete(
        parseInput(modelCompositeIdSchema, id, 'Invalid model id'),
        parseInput(overwriteOptionsSchema, options, 'Invalid write options')
      )
    )
  )
  ipcMain.handle(
    IPC_INVOKE.modelSetActive,
    (_e, input: unknown, options?: { overwrite?: boolean }) =>
      wrap(() =>
        models.setActive(
          input,
          parseInput(overwriteOptionsSchema, options, 'Invalid write options')
        )
      )
  )
  ipcMain.handle(IPC_INVOKE.modelGetActive, () => wrap(() => models.getActive()))
  registerImageRequests(ipcMain, wrap, providers)
  registerMediaOutputRequests(ipcMain, wrap, services.imageOutput, services.mediaProjects)
  registerVideoRequests(ipcMain, wrap, video, videoTurnImages)
  registerPromptStudioRequests(ipcMain, wrap, services.promptStudio)

  // ---- config ----
  ipcMain.handle(IPC_INVOKE.configRead, () =>
    wrap(async () => {
      const raw = await config.readRaw('models')
      return raw
    })
  )
  ipcMain.handle(IPC_INVOKE.configReadRaw, (_e, file: unknown) =>
    wrap(() => config.readRaw(parseInput(configFileSchema, file, 'Invalid config file')))
  )
  ipcMain.handle(
    IPC_INVOKE.configWriteRaw,
    (_e, file: unknown, content: unknown, options?: { overwrite?: boolean }) =>
      wrap(async () => {
        const configFile = parseInput(configFileSchema, file, 'Invalid config file')
        const configContent = parseInput(configContentSchema, content, 'Invalid config content')
        const writeOptions = parseInput(overwriteOptionsSchema, options, 'Invalid write options')
        if (configFile === 'models')
          await config.writeModelsRaw(configContent, { overwrite: writeOptions?.overwrite })
        else await config.writeSettingsRaw(configContent, { overwrite: writeOptions?.overwrite })
      })
  )
  ipcMain.handle(IPC_INVOKE.configReadSettings, () => wrap(() => config.readRaw('settings')))
  ipcMain.handle(IPC_INVOKE.configReload, () =>
    wrap(async () => {
      await config.read()
      return config.getStatus()
    })
  )
  ipcMain.handle(IPC_INVOKE.configGetStatus, () => wrap(() => config.getStatus()))
  ipcMain.handle(IPC_INVOKE.configConflictSnapshot, (_e, file: unknown) =>
    wrap(() =>
      config.getConflictSnapshot(parseInput(configFileSchema, file, 'Invalid config file'))
    )
  )

  // ---- skills ----
  const parseProjectRoot = (input: unknown): string | null | undefined => {
    const parsed = optionalProjectRootSchema.safeParse(input)
    if (!parsed.success) throw new ValidationError('Invalid project root')
    return parsed.data
  }
  const parsePackageTarget = (input: unknown) => {
    const parsed = piPackageTargetSchema.safeParse(input)
    if (!parsed.success) {
      throw new ValidationError('Invalid package target', { issues: parsed.error.issues })
    }
    return parsed.data
  }
  const notifyPackageMutation = <T>(operation: () => Promise<T>): Promise<T> =>
    operation().then((result) => {
      broadcastConfigChanged(services.getMainWindow())
      return result
    })

  ipcMain.handle(IPC_INVOKE.skillsList, (_e, projectRoot: unknown) =>
    wrap(() => skills.list(parseProjectRoot(projectRoot)))
  )
  ipcMain.handle(IPC_INVOKE.skillsPackages, (_e, projectRoot: unknown) =>
    wrap(() => skills.listPackages(parseProjectRoot(projectRoot)))
  )
  ipcMain.handle(IPC_INVOKE.skillsMarket, (_e, projectRoot: unknown) =>
    wrap(() => skills.listMarket(parseProjectRoot(projectRoot)))
  )
  const parseBuiltinSkillTarget = (input: unknown) => {
    const parsed = builtinSkillMutationTargetSchema.safeParse(input)
    if (!parsed.success) {
      throw new ValidationError('Invalid built-in Skill target', { issues: parsed.error.issues })
    }
    return parsed.data
  }
  ipcMain.handle(IPC_INVOKE.skillsInstallBuiltin, (_e, target: unknown) =>
    wrap(() =>
      notifyPackageMutation(() => skills.installBuiltinSkills(parseBuiltinSkillTarget(target)))
    )
  )
  ipcMain.handle(IPC_INVOKE.skillsUpdateBuiltin, (_e, target: unknown) =>
    wrap(() =>
      notifyPackageMutation(() => skills.updateBuiltinSkills(parseBuiltinSkillTarget(target)))
    )
  )
  ipcMain.handle(IPC_INVOKE.skillsUninstallBuiltin, (_e, target: unknown) =>
    wrap(() =>
      notifyPackageMutation(() => skills.uninstallBuiltinSkills(parseBuiltinSkillTarget(target)))
    )
  )
  ipcMain.handle(IPC_INVOKE.skillsInstallPackages, (_e, targets: unknown) =>
    wrap(() => {
      const parsed = piPackageTargetsSchema.safeParse(targets)
      if (!parsed.success) {
        throw new ValidationError('Invalid package targets', { issues: parsed.error.issues })
      }
      return notifyPackageMutation(() => skills.installPackages(parsed.data))
    })
  )
  ipcMain.handle(IPC_INVOKE.packagesRegistrySearch, (_e, input: unknown) =>
    wrap(() => {
      const parsed = piPackageRegistrySearchSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid package Registry search', {
          issues: parsed.error.issues
        })
      }
      return skills.searchRegistry(parsed.data)
    })
  )
  ipcMain.handle(IPC_INVOKE.packagesRegistryDetail, (_e, input: unknown) =>
    wrap(() => {
      const parsed = piPackageRegistryDetailSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid package Registry detail request', {
          issues: parsed.error.issues
        })
      }
      return skills.getRegistryPackageDetail(parsed.data.name, parsed.data.refresh)
    })
  )
  ipcMain.handle(IPC_INVOKE.packagesCheckUpdates, (_e, projectRoot: unknown) =>
    wrap(() => skills.checkPackageUpdates(parseProjectRoot(projectRoot)))
  )
  ipcMain.handle(IPC_INVOKE.packagesUpdate, (_e, target: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.updatePackage(parsePackageTarget(target))))
  )
  ipcMain.handle(IPC_INVOKE.packagesUpdateAll, (_e, projectRoot: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.updateAllPackages(parseProjectRoot(projectRoot))))
  )
  ipcMain.handle(IPC_INVOKE.skillsRepairPackage, (_e, target: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.repairPackage(parsePackageTarget(target))))
  )
  ipcMain.handle(IPC_INVOKE.skillsRegisterPackage, (_e, target: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.registerPackage(parsePackageTarget(target))))
  )
  ipcMain.handle(IPC_INVOKE.skillsRemovePackages, (_e, targets: unknown) =>
    wrap(() => {
      const parsed = piPackageTargetsSchema.safeParse(targets)
      if (!parsed.success) {
        throw new ValidationError('Invalid package targets', { issues: parsed.error.issues })
      }
      return notifyPackageMutation(() => skills.removePackages(parsed.data))
    })
  )
  ipcMain.handle(IPC_INVOKE.skillsRemovePackage, (_e, target: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.removePackage(parsePackageTarget(target))))
  )
  ipcMain.handle(IPC_INVOKE.skillsDeleteOrphanPackage, (_e, target: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.deleteOrphanPackage(parsePackageTarget(target))))
  )
  ipcMain.handle(IPC_INVOKE.skillsCleanupPlan, (_e, projectRoot: unknown) =>
    wrap(() => skills.cleanupPlan(parseProjectRoot(projectRoot)))
  )
  ipcMain.handle(IPC_INVOKE.skillsCleanupThirdParty, (_e, projectRoot: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.cleanupThirdParty(parseProjectRoot(projectRoot))))
  )
  ipcMain.handle(IPC_INVOKE.skillsRepairPermissions, (_e, projectRoot: unknown) =>
    wrap(() => notifyPackageMutation(() => skills.repairPermissions(parseProjectRoot(projectRoot))))
  )
  ipcMain.handle(IPC_INVOKE.skillRead, (_e, input: unknown) =>
    wrap(() => skills.read(parseInput(pathSegmentSchema, input, 'Invalid skill path')))
  )
  ipcMain.handle(IPC_INVOKE.skillCreate, (_e, form: unknown) =>
    wrap(() => {
      const r = skillFormSchema.safeParse(form)
      if (!r.success) throw new ValidationError('Invalid skill form', { issues: r.error.issues })
      return skills.create(r.data)
    })
  )
  ipcMain.handle(IPC_INVOKE.skillUpdate, (_e, form: unknown) =>
    wrap(() => {
      const r = skillFormSchema.safeParse(form)
      if (!r.success) throw new ValidationError('Invalid skill form', { issues: r.error.issues })
      return skills.update(r.data)
    })
  )
  ipcMain.handle(IPC_INVOKE.skillImport, (_e, input: unknown) =>
    wrap(() => {
      const r = skillImportSchema.safeParse(input)
      if (!r.success) throw new ValidationError('Invalid import input', { issues: r.error.issues })
      return skills.import(r.data)
    })
  )
  ipcMain.handle(IPC_INVOKE.skillValidate, (_e, form: unknown) =>
    wrap(async () => {
      const r = skillFormSchema.safeParse(form)
      if (!r.success) {
        return {
          valid: false,
          issues: r.error.issues.map((i) => ({ level: 'error' as const, message: i.message }))
        }
      }
      return skills.validate(r.data)
    })
  )
  ipcMain.handle(IPC_INVOKE.skillDelete, (_e, input: unknown) =>
    wrap(() => skills.delete(parseInput(pathSegmentSchema, input, 'Invalid skill path')))
  )
  ipcMain.handle(IPC_INVOKE.skillsRefresh, (_e, projectRoot: unknown) =>
    wrap(() => skills.list(parseProjectRoot(projectRoot)))
  )

  // ---- capabilities ----
  capabilities.onProgress((progress) => {
    const window = services.getMainWindow()
    if (window && !window.isDestroyed()) {
      window.webContents.send(IPC_EVENT.capabilityProgress, progress)
    }
  })
  ipcMain.handle(IPC_INVOKE.capabilitiesList, () => wrap(() => capabilities.list()))
  ipcMain.handle(IPC_INVOKE.capabilityOpenHomepage, (_e, input: unknown) =>
    wrap(async () => {
      const parsed = capabilityMutationSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid capability homepage input', {
          issues: parsed.error.issues
        })
      }
      const definition = findTrustedCapability(parsed.data.skillId)
      if (!definition?.sourceUrl?.startsWith('https://github.com/')) {
        throw new SecurityError('Capability has no trusted GitHub homepage')
      }
      await shell.openExternal(definition.sourceUrl)
    })
  )
  ipcMain.handle(IPC_INVOKE.capabilityInstallSkill, (_e, input: unknown) =>
    wrap(() => {
      const parsed = capabilityMutationSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid capability install input', {
          issues: parsed.error.issues
        })
      }
      return capabilities.install(parsed.data.skillId)
    })
  )
  ipcMain.handle(IPC_INVOKE.capabilityUpdateSkill, (_e, input: unknown) =>
    wrap(() => {
      const parsed = capabilityMutationSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid capability update input', {
          issues: parsed.error.issues
        })
      }
      return capabilities.update(parsed.data.skillId)
    })
  )
  ipcMain.handle(IPC_INVOKE.capabilityUninstallSkill, (_e, input: unknown) =>
    wrap(() => {
      const parsed = capabilityMutationSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid capability uninstall input', {
          issues: parsed.error.issues
        })
      }
      return capabilities.uninstall(parsed.data.skillId)
    })
  )
  ipcMain.handle(IPC_INVOKE.capabilitySetSkillEnabled, (_e, input: unknown) =>
    wrap(() => {
      const parsed = capabilityToggleSchema.safeParse(input)
      if (!parsed.success) {
        throw new ValidationError('Invalid capability enable input', {
          issues: parsed.error.issues
        })
      }
      return capabilities.setEnabled(parsed.data.skillId, parsed.data.enabled)
    })
  )

  // ---- backup ----
  ipcMain.handle(IPC_INVOKE.backupList, () => wrap(() => backup.list()))
  ipcMain.handle(IPC_INVOKE.backupCreate, (_e, reason: unknown) =>
    wrap(() =>
      backup.create(parseInput(backupReasonSchema, reason, 'Invalid backup reason') ?? 'manual')
    )
  )
  ipcMain.handle(IPC_INVOKE.backupRestore, (_e, id: unknown) =>
    wrap(() => backup.restore(parseInput(backupIdSchema, id, 'Invalid backup id')))
  )
  ipcMain.handle(IPC_INVOKE.backupDelete, (_e, id: unknown) =>
    wrap(() => backup.delete(parseInput(backupIdSchema, id, 'Invalid backup id')))
  )
  ipcMain.handle(IPC_INVOKE.backupPruneToRetention, (_e, retention: unknown) =>
    wrap(() =>
      backup.pruneToRetention(
        parseInput(backupRetentionSchema, retention, 'Invalid backup retention')
      )
    )
  )
  ipcMain.handle(IPC_INVOKE.backupOpenFolder, () =>
    wrap(async () => {
      const folder = await backup.openFolder()
      await shell.openPath(folder)
    })
  )

  // ---- settings ----
  ipcMain.handle(IPC_INVOKE.settingsGet, () =>
    wrap(async () => {
      const settings = pickKnownAppSettings(await settingsStore.read())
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
      settings.navOrder = normalizeNavOrder(settings.navOrder)
      return settings
    })
  )
  ipcMain.handle(IPC_INVOKE.settingsSet, (_e, patch: unknown) =>
    wrap(async () => {
      const parsedPatch = parseInput(appSettingsPatchSchema, patch, 'Invalid settings')
      const current = pickKnownAppSettings(await settingsStore.read())
      current.theme = normalizeAppTheme(current.theme)
      current.macos27Background = normalizeMacOS27Background(current.macos27Background)
      current.macos27BackgroundImage = normalizeMacOS27BackgroundImage(
        current.macos27BackgroundImage
      )
      current.userName = normalizeUserName(current.userName)
      current.assistantName = normalizeAssistantName(current.assistantName)
      current.appIcon = normalizeAppIconPreference(current.appIcon)
      current.navOrder = normalizeNavOrder(current.navOrder)
      const nextPatch: Partial<AppSettings> = { ...parsedPatch }
      if (!current.mascotUnlocked) nextPatch.mascotUnlocked = false
      const mascotUnlocked = current.mascotUnlocked && nextPatch.mascotUnlocked !== false
      if (!mascotUnlocked) {
        nextPatch.mascotUnlocked = false
        nextPatch.mascotStyle = DEFAULT_MASCOT_STYLE
        nextPatch.customSkinId = null
      }
      if (nextPatch.customSkinId && !(await customSkins.has(nextPatch.customSkinId))) {
        throw new ValidationError('Custom skin is not installed')
      }
      const settings = { ...current, ...nextPatch }
      settings.macos27Background = normalizeMacOS27Background(settings.macos27Background)
      settings.macos27BackgroundImage = normalizeMacOS27BackgroundImage(
        settings.macos27BackgroundImage
      )
      settings.userName = normalizeUserName(settings.userName)
      settings.assistantName = normalizeAssistantName(settings.assistantName)
      settings.desktopPet = normalizeDesktopPetSettings(settings.desktopPet)
      settings.mascotStyle = normalizeMascotStyle(settings.mascotStyle)
      settings.navOrder = normalizeNavOrder(settings.navOrder)
      await settingsStore.write(settings)
      // Media output is the app's own folder or an absolute folder the user
      // typed here: create it and grant write access instead of failing at save
      // time. An empty value means the app profile folder, which needs no grant.
      for (const mediaFolder of [
        (settings.media?.videoFolder ?? '').trim(),
        (settings.media?.imageFolder ?? '').trim()
      ]) {
        if (!mediaFolder) continue
        const expanded = mediaFolder.startsWith('~')
          ? path.join(homedir(), mediaFolder.slice(1))
          : mediaFolder
        if (!path.isAbsolute(expanded)) continue
        try {
          await fs.mkdir(expanded, { recursive: true })
          await services.workspace.access.allowMediaRoot(expanded)
        } catch {
          throw new ValidationError('The media folder could not be opened for writing')
        }
      }
      nativeTheme.themeSource = themeAppearance(settings.theme)
      services.setAppIcon(settings)
      services.setDesktopPetSettings(settings.desktopPet, settings.language)
      if (settings.language !== current.language) installAppMenu(settings.language)
      return settings
    })
  )
  // ---- desktop pet pack management (main window) ----
  ipcMain.handle(IPC_INVOKE.petListPacks, () => wrap(() => services.petListPacks()))
  ipcMain.handle(IPC_INVOKE.petPackDetail, (_e, id: unknown) =>
    wrap(() => {
      if (typeof id !== 'string' || !id) throw new ValidationError('Invalid pet pack id')
      return services.petPackDetail(id)
    })
  )
  ipcMain.handle(IPC_INVOKE.petImportPack, async (_e, kind: unknown) =>
    wrap(async () => {
      if (kind !== 'zip' && kind !== 'directory') {
        throw new ValidationError('Invalid pet pack import kind')
      }
      const window = services.getMainWindow()
      const options: OpenDialogOptions =
        kind === 'zip'
          ? {
              title: 'Import pet pack (ZIP)',
              buttonLabel: 'Import',
              properties: ['openFile'],
              filters: [{ name: 'Pet pack', extensions: ['zip'] }]
            }
          : {
              title: 'Import pet pack (directory)',
              buttonLabel: 'Import',
              properties: ['openDirectory']
            }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) return null
      const selected = result.filePaths[0]
      if (kind === 'zip') {
        const data = await fs.readFile(selected)
        return services.petImportPack({ kind: 'zip', data })
      }
      return services.petImportPack({ kind: 'directory', path: selected })
    })
  )
  ipcMain.handle(IPC_INVOKE.petRemovePack, (_e, id: unknown) =>
    wrap(() => {
      if (typeof id !== 'string' || !id) throw new ValidationError('Invalid pet pack id')
      return services.petRemovePack(id)
    })
  )
  ipcMain.handle(IPC_INVOKE.petSetActivePack, (_e, id: unknown) =>
    wrap(() => {
      if (typeof id !== 'string' || !id) throw new ValidationError('Invalid pet pack id')
      return services.petSetActivePack(id)
    })
  )
  ipcMain.handle(IPC_INVOKE.marketSearch, (_e, input: unknown) =>
    wrap(() => {
      const payload = input as { query?: unknown; kind?: unknown; refresh?: unknown }
      const kind = payload?.kind
      if (typeof payload?.query !== 'string' || payload.query.length > 200) {
        throw new ValidationError('Invalid market query')
      }
      if (kind !== 'all' && kind !== 'theme' && kind !== 'pet') {
        throw new ValidationError('Invalid market kind')
      }
      return services.marketSearch(payload.query, kind, payload.refresh === true)
    })
  )
  ipcMain.handle(IPC_INVOKE.marketInstalled, () => wrap(() => services.marketInstalled()))
  ipcMain.handle(IPC_INVOKE.marketRefresh, () => wrap(() => services.marketRefresh()))
  ipcMain.handle(IPC_INVOKE.marketInstall, (_e, input: unknown) =>
    wrap(() => {
      const payload = input as { name?: unknown; version?: unknown }
      if (typeof payload?.name !== 'string' || payload.name.length > 200) {
        throw new ValidationError('Invalid market package')
      }
      if (payload.version !== undefined && typeof payload.version !== 'string') {
        throw new ValidationError('Invalid market version')
      }
      return services.marketInstall(payload.name, payload.version)
    })
  )
  ipcMain.handle(IPC_INVOKE.marketUninstall, (_e, input: unknown) =>
    wrap(() => {
      const name = (input as { name?: unknown })?.name
      if (typeof name !== 'string' || !name) throw new ValidationError('Invalid market package')
      return services.marketUninstall(name)
    })
  )
  ipcMain.handle(IPC_INVOKE.marketCancel, (_e, input: unknown) =>
    wrap(async () => {
      const name = (input as { name?: unknown })?.name
      if (typeof name !== 'string' || !name) throw new ValidationError('Invalid market package')
      services.marketCancel(name)
    })
  )

  ipcMain.handle(IPC_INVOKE.pasteSave, (_e, input: unknown) =>
    wrap(async () => {
      const parsed = parseInput(pasteSaveSchema, input, 'Invalid paste payload')
      return {
        files: await savePastedFiles(app.getPath('userData'), parsed.sessionId, parsed.files)
      }
    })
  )
  ipcMain.handle(IPC_INVOKE.settingsUnlockMascot, (_e, answer: unknown) =>
    wrap(async () => {
      if (typeof answer !== 'string' || answer.length > 64 || !isMascotUnlockAnswer(answer)) {
        return false
      }
      await settingsStore.update({ mascotUnlocked: true })
      return true
    })
  )
  ipcMain.handle(IPC_INVOKE.uiStateGet, () => wrap(() => uiStateStore.read()))
  ipcMain.handle(IPC_INVOKE.uiStateSet, (_e, state: unknown) =>
    wrap(() => uiStateStore.write(parseInput(uiStateSchema, state, 'Invalid UI state')))
  )

  // ---- declarative custom skins ----
  ipcMain.handle(IPC_INVOKE.skinsList, () => wrap(() => customSkins.list()))
  ipcMain.handle(IPC_INVOKE.skinsImport, () =>
    wrap(async () => {
      const window = services.getMainWindow()
      const options: OpenDialogOptions = {
        title: '导入 Pi-Harness 皮肤',
        buttonLabel: '导入皮肤',
        properties: ['openDirectory']
      }
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      const selected = result.filePaths[0]
      return result.canceled || !selected ? null : customSkins.importProject(selected)
    })
  )
  ipcMain.handle(IPC_INVOKE.skinsCreateProject, () =>
    wrap(async () => {
      const window = services.getMainWindow()
      const options: SaveDialogOptions = {
        title: '创建自定义皮肤项目',
        buttonLabel: '创建项目',
        defaultPath: customSkins.suggestedProjectPath(),
        nameFieldLabel: '项目目录'
      }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return null
      const project = await customSkins.createProject(result.filePath)
      const error = await shell.openPath(project.path)
      if (error) throw new FileSystemError('无法打开皮肤项目目录', { error })
      return project
    })
  )

  // ---- diagnostics ----
  ipcMain.handle(IPC_INVOKE.diagnosticsGet, () => wrap(() => diagnostics.get()))
  ipcMain.handle(IPC_INVOKE.diagnosticsCopy, () =>
    wrap(async () => {
      const text = await diagnostics.copyText()
      clipboard.writeText(text)
      return text
    })
  )
  ipcMain.handle(IPC_INVOKE.diagnosticsExport, () => wrap(() => diagnostics.export()))

  // ---- logs ----
  ipcMain.handle(IPC_INVOKE.logsRead, () =>
    wrap(async () => (await readTextFile(logFilePath())) ?? '')
  )
  ipcMain.handle(IPC_INVOKE.logsOpenFolder, () =>
    wrap(async () => {
      shell.showItemInFolder(logFilePath())
    })
  )

  // ---- updater ----
  for (const [channel, action] of [
    [IPC_INVOKE.updaterState, async () => getUpdateState()],
    [IPC_INVOKE.updaterCheck, checkForUpdates],
    [IPC_INVOKE.updaterDownload, downloadUpdate],
    [IPC_INVOKE.updaterInstall, installUpdate],
    [IPC_INVOKE.updaterApply, applyUpdate],
    [IPC_INVOKE.updaterCancel, cancelUpdate],
    [IPC_INVOKE.updaterRetry, retryUpdate],
    [IPC_INVOKE.updaterDefer, async () => deferUpdate()],
    [IPC_INVOKE.updaterReveal, revealUpdate],
    [IPC_INVOKE.updaterOpenReleasePage, openReleasePage]
  ] as const)
    ipcMain.handle(channel, (_event, ...args: unknown[]) =>
      wrap(async () => {
        parseInput(noArgsSchema, args, 'Unexpected update arguments')
        return action()
      })
    )
  ipcMain.handle(IPC_INVOKE.updaterPreferences, (_event, ...args: unknown[]) =>
    wrap(async () => {
      if (args.length !== 1) throw new ValidationError('Expected update preferences')
      return updatePreferences(
        parseInput(updatePreferencesSchema, args[0], 'Invalid update preferences')
      )
    })
  )

  // ---- window ----
  ipcMain.handle(IPC_INVOKE.windowMinimize, (e) =>
    wrap(async () => {
      BrowserWindow.fromWebContents(e.sender)?.minimize()
    })
  )
  ipcMain.handle(IPC_INVOKE.windowMaximizeToggle, (e) =>
    wrap(async () => {
      const win = BrowserWindow.fromWebContents(e.sender)
      if (!win) return
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    })
  )
  ipcMain.handle(IPC_INVOKE.windowClose, (e) =>
    wrap(async () => {
      BrowserWindow.fromWebContents(e.sender)?.close()
    })
  )

  ipcMain.handle(IPC_INVOKE.agentAuraSetActive, (_e, input: unknown) =>
    wrap(async () => {
      services.setScreenMotionActive(
        parseInput(screenMotionActiveSchema, input, 'Invalid screen motion state')
      )
    })
  )

  registerWorkspaceIpc(ipcMain, wrap, services.workspace, services.chatGpt)
  registerSeasonalIpc(ipcMain, wrap, services.seasonal)
  registerUniversalIpc(
    ipcMain,
    wrap,
    services.universal,
    services.universalHandoff,
    services.workspace.access
  )
  registerHarnessIpc(ipcMain, wrap, services.harness, services.orchestrator)
  if (services.harnessPlugins)
    registerHarnessPluginsIpc(ipcMain, wrap, services.harnessPlugins, services.workspace.access)

  void app
}

export function broadcastConfigChanged(win: BrowserWindow | null): void {
  win?.webContents.send(IPC_EVENT.configChanged, { at: Date.now() })
}

export function broadcastNotification(
  win: BrowserWindow | null,
  payload: { level: string; title: string; message?: string }
): void {
  win?.webContents.send(IPC_EVENT.notification, payload)
}
