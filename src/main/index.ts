import { CHATGPT_PROVIDER_PREFIX } from '@shared/providers/account-management'
import { ChatGptAccounts } from './services/chatgpt-accounts'
import {
  FreeModelService,
  removeLegacyFreeModelGateway
} from './services/free-models/free-model-service'
import { LocalProviderGateway } from './services/local-provider-gateway'
import { OpenRouterAuthorization } from './services/openrouter-authorization'
import { LocalAccountDiscovery } from './services/local-account-discovery'
import { ProviderQuota } from './services/provider-quota'
import { FileUndoService } from './harness/file-undo/file-undo-service'
import { canUseVoiceMicrophone } from './agent-settings/voice-service'
import fs from 'node:fs/promises'
import { HarnessPluginHost } from './harness/plugins/plugin-host'
import { createElectronPluginProcess } from './harness/plugins/electron-process'
import { approveHarnessPlugin } from './ipc/register-harness-plugins'
/**
 * Electron main process entry.
 */

import { app, BrowserWindow, nativeTheme, net } from 'electron'
import path from 'node:path'
import {
  initAppPaths,
  getPiConfigDir,
  appSettingsPath,
  appUiStatePath,
  appAuthorizedRootsPath,
  appWorkspaceStatePath,
  appDefaultWorkspacePath,
  appDefaultWorkspaceAliases,
  userData,
  harnessCheckpointsPath,
  harnessPolicyPath,
  customSkinsDir
} from './services/app-paths'
import { JsonStore } from './services/storage'
import { UniversalSessionService } from './universal/service'
import { UniversalHandoffService } from './universal/handoff'
import { UniversalAiSummaryService } from './universal/ai-summary'
import { defaultSources } from './universal/sources'
import { ProjectIntelligenceService } from './intelligence/service'
import { ArchitectureSnapshots } from './intelligence/snapshots'
import { ArchifyProvider } from './intelligence/archify'
import { ArchitectureModel } from './intelligence/model'
import { SkyHost } from './skydive/host'
import { architectureTools } from './intelligence/tools'
import { ArchitectureViewer } from './intelligence/viewer'
import { canUseArchitectureFullscreen } from './intelligence/fullscreen-permission'
import { log } from './services/logger'
import { BackupService } from './backup/backup-service'
import { PiConfigService } from './pi/config-service'
import { createMetadataStore } from './services/metadata-store'
import { ProviderService } from './services/provider-service'
import { VideoService } from './services/video/video-service'
import { PromptStudioService } from './services/prompt-studio/prompt-studio-service'
import { VideoTaskStore } from './services/video/video-task-store'
import { VideoTurnCache } from './services/video/video-turn-cache'
import { ImageOutputService } from './services/media/image-output-service'
import { MediaProjectService } from './services/media/media-project-service'
import { registerMediaProtocolHandler, registerMediaProtocolScheme } from './media/protocol'
import { ModelService } from './services/model-service'
import { SkillsService } from './services/skills-service'
import { DiagnosticsService } from './services/diagnostics-service'
import { registerIpc, broadcastConfigChanged, broadcastNotification } from './ipc/register'
import { createMainWindow } from './window/create-window'
import { installAppMenu } from './window/app-menu'
import { AppTrayController } from './window/app-tray'
import { installCloseToTray } from './window/close-to-tray'
import { createTaskCompletionNotifier } from './notifications/task-notifier'
import { ensureWindowsToastIdentity } from './notifications/windows-toast'
import { ScreenMotionOverlayController } from './window/screen-motion-overlay'
import { PetService, userPetPacksRoot, type PetEventAgentSource } from './pet/service'
import { MarketService } from './market/service'
import { seasonalThemeSchedule, SeasonalThemeService } from './market/seasonal-theme'
import type { AgentEvent } from '@shared/types/workspace'
import type { AppSettings } from '@shared/ipc/api-types'
import { APP_ID, APP_NAME } from '@shared/constants/index'
import { isChineseLocale, resolveAppLocale } from '@shared/constants/language'
import { DEFAULT_MASCOT_STYLE } from '@shared/constants/mascot'
import { DEFAULT_NAV_ORDER } from '@shared/constants/navigation'
import { normalizeAppTheme, themeAppearance } from '@shared/constants/theme'
import { DEFAULT_MACOS27_BACKGROUND } from '@shared/constants/macos27-background'
import { defaultDesktopPetSettings } from '@shared/pet/desktop'
import { MASCOT_ENABLED } from '@shared/feature-flags'
import { createStartupSelector, startupOverride } from '@shared/startup-selection'
import { FileAccessService, type AuthorizedRootsState } from './files/file-access-service'
import { FileService } from './files/file-service'
import { GitService } from './git/git-service'
import { GitCommitMessageService } from './git/commit-message-service'
import { WorktreeService } from './git/worktree-service'
import { SessionTitleService, createSessionTitleGenerator } from './sessions/session-title-service'
import { CelebrationGiftService } from './services/celebration-gift-service'
import { SessionService } from './sessions/session-service'
import { SessionExportService } from './sessions/session-export-service'
import { SessionCleanupService } from './sessions/session-cleanup-service'
import { RuntimeManager } from './runtime/runtime-manager'
import { setRuntimeProvider } from './runtime/active'
import { PiRpcRuntime } from './agent/pi-rpc-runtime'
import { activateMainWindow } from './window/activate-main'
import { AgentRuntimeService } from './agent/agent-runtime-service'
import { ChatGptResponsesBridge } from './agent/chatgpt-responses-bridge'
import { extractToolPath, resolveWorkspaceToolPath } from './workspace/workspace-tool-guard'
import { assertAgentFilePermission } from './workspace/agent-file-permission'
import { WorkspaceService, type WorkspaceStateRecord } from './workspace/workspace-service'
import { PiHarnessAdapter } from './harness/adapters/pi-harness-adapter'
import { HarnessRuntime } from './harness/harness-runtime'
import { createOrchestrator } from './harness/orchestrator/orchestrator-host'
import { PolicyEngine } from './harness/policy/policy-engine'
import { DEFAULT_POLICY_CONFIG } from './harness/policy/policy-defaults'
import { projectIdentityKey } from '@shared/workspace/project-identity'
import { DEFAULT_TOOL_PRESET } from '@shared/workspace/tool-presets'
import { assertPolicyToolAllowed } from './harness/policy/policy-tool-guard'
import { EMPTY_CHECKPOINT_STORE } from './harness/checkpoint/checkpoint-service'
import { onUpdateState, startAutomaticUpdates, stopAutomaticUpdates } from './updater'
import { IPC_EVENT } from '@shared/ipc/channels'
import { SkillRegistry } from './capabilities/skill-registry'
import { CapabilityService } from './capabilities/capability-service'
import { PiPackageManager } from './packages/package-manager'
import { PiPackageRegistry } from './packages/pi-package-registry'
import { BuiltinSkillService } from './skills/builtin-skill-service'
import { PackageHealthError, PathDeniedError } from './services/errors'
import { EnvironmentManager } from './environment/environment-manager'
import { applyChromiumGpuWorkarounds } from './window/chromium-flags'
import { applyAppIcon, selectedAppIconPath, windowIconPath } from './window/app-icon'
import { normalizeAppIconPreference } from '@shared/constants/app-icon'
import { runWindowsStartupPreflight } from './services/windows-startup-preflight'
import { CustomSkinService } from './skins/custom-skin-service'
import { DEFAULT_ASSISTANT_NAME, DEFAULT_USER_NAME } from '@shared/constants/chat-participants'
import {
  DEFAULT_SMART_COMPACTION,
  normalizeSmartCompaction
} from '@shared/workspace/smart-compaction'
import {
  DEFAULT_NO_PROGRESS_TIMEOUT_MS,
  normalizeNoProgressTimeoutMs
} from '@shared/workspace/no-progress-timeout'
import { smartCompactionGate } from './agent/smart-compaction-gate'

declare const __PI_HARNESS_DEV_PACKS__: boolean

/**
 * How long the native shutdown hooks may run before Electron is forced to exit.
 * A plugin host or child process that never settles must not pin the app open.
 */
const QUIT_CLEANUP_TIMEOUT_MS = 8000

const DEFAULT_SETTINGS: AppSettings = {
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
  navOrder: [...DEFAULT_NAV_ORDER],
  media: { videoFolder: '', imageFolder: '' }
}

app.setName(APP_NAME)
// Windows attributes native notifications and the taskbar entry to this id;
// it matches `appId` in electron-builder.yml.
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
applyChromiumGpuWorkarounds()

process.on('uncaughtException', (error) => {
  log.app.error('uncaughtException', error)
})
process.on('unhandledRejection', (reason) => {
  log.app.error('unhandledRejection', reason)
})

// Keep development isolated from an installed Pi-Harness instance. Electron's
// single-instance lock is scoped by userData, so sharing the production path
// makes `pnpm dev` exit cleanly as soon as the installed app is open.
const userDataOverride =
  process.env.PI_HARNESS_USER_DATA?.trim() ||
  process.env.PI_SWITCH_USER_DATA?.trim() ||
  (!app.isPackaged ? path.join(app.getPath('appData'), `${APP_NAME}-dev`) : null)
if (userDataOverride) {
  app.setPath('userData', path.resolve(userDataOverride))
}

// Single instance
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  void bootstrap()
}

async function bootstrap(): Promise<void> {
  PetService.registerScheme()
  registerMediaProtocolScheme()
  initAppPaths(app)

  if (process.platform === 'win32') {
    try {
      const result = await runWindowsStartupPreflight(
        userData(),
        app.getVersion(),
        DEFAULT_SETTINGS
      )
      let processFailed = false
      app.on('render-process-gone', (_event, _contents, details) => {
        if (details.reason !== 'clean-exit' && details.reason !== 'killed') processFailed = true
      })
      app.on('child-process-gone', (_event, details) => {
        if (details.type === 'GPU' && details.reason !== 'clean-exit') processFailed = true
      })
      app.on('will-quit', () => {
        if (!processFailed) result.markClean()
      })
      if (result.repaired.length)
        log.app.info('Windows startup preflight repaired', result.repaired)
    } catch (error) {
      log.app.error('Windows startup preflight failed', error)
    }
  }

  await app.whenReady()

  // Harden: deny permission requests by default
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (e) => e.preventDefault())
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.session.setPermissionCheckHandler(
      (requester, permission, _origin, details) =>
        canUseArchitectureFullscreen(requester, permission, details) ||
        canUseVoiceMicrophone(requester, permission, details)
    )
    contents.session.setPermissionRequestHandler((requester, permission, callback, details) => {
      callback(
        canUseArchitectureFullscreen(requester, permission, details) ||
          canUseVoiceMicrophone(requester, permission, details)
      )
    })
  })

  const settingsStore = new JsonStore<AppSettings>(appSettingsPath(), DEFAULT_SETTINGS)
  const storedSettings = await settingsStore.read()
  const theme = normalizeAppTheme(storedSettings.theme)
  if (theme !== storedSettings.theme) await settingsStore.update({ theme })
  const appIcon = normalizeAppIconPreference(storedSettings.appIcon)
  if (appIcon !== storedSettings.appIcon) await settingsStore.update({ appIcon })
  nativeTheme.themeSource = themeAppearance(theme)
  applyAppIcon(settingsStore.peek(), null)
  // Windows resolves a toast and the taskbar button through its Application
  // User Model ID: register the name and icon once per icon change so the
  // notification and the taskbar entry are Pi-Harness' own rather than the
  // runtime's. The registered image is the same multi-size `.ico` the window
  // uses, because a single 1024px PNG is not what the shell asks for.
  let registeredToastIcon: string | null = null
  const ensureToastIdentity = (iconPath: string): void => {
    if (process.platform !== 'win32' || registeredToastIcon === iconPath) return
    registeredToastIcon = iconPath
    void ensureWindowsToastIdentity({ aumid: APP_ID, displayName: APP_NAME, iconPath }).catch(
      (error) => log.app.warn('windows toast identity unavailable:', error)
    )
  }
  ensureToastIdentity(windowIconPath(settingsStore.peek()))
  // Install before the first window opens: replaces Electron's default menu,
  // whose CmdOrCtrl+W "Close Window" accelerator hijacked the workspace
  // close-tab shortcut and closed the whole window mid-conversation.
  installAppMenu(storedSettings.language)
  const uiStateStore = new JsonStore<Record<string, unknown>>(appUiStatePath(), {})
  await uiStateStore.read()
  const authorizedRootsStore = new JsonStore<AuthorizedRootsState>(appAuthorizedRootsPath(), {
    roots: []
  })
  await authorizedRootsStore.read()
  const workspaceStateStore = new JsonStore<WorkspaceStateRecord>(appWorkspaceStatePath(), {
    active: null,
    recent: [],
    sessionBindings: {}
  })
  await workspaceStateStore.read()

  const metadata = createMetadataStore()
  await metadata.read()

  let mainWindow: BrowserWindow | null = null
  // Set while a real quit is running: closing must destroy the window then,
  // not hide it in the tray.
  let quitting = false
  const selectWindowStartup = createStartupSelector()
  const isolatedStartupTest =
    process.env.PI_HARNESS_STARTUP_TEST === '1' && Boolean(process.env.PI_HARNESS_USER_DATA?.trim())
  const forcedStartup = startupOverride(
    process.env.PI_HARNESS_STARTUP,
    !app.isPackaged,
    isolatedStartupTest
  )
  const screenMotion = new ScreenMotionOverlayController()

  const openMainWindow = (initialHash?: string, userActivation = false): void => {
    const settings = settingsStore.peek()
    mainWindow = createMainWindow(
      windowIconPath(settings),
      initialHash,
      selectWindowStartup(forcedStartup)
    )
    if (userActivation) {
      const created = mainWindow
      created.once('ready-to-show', () => activateMainWindow(created))
    }
    applyAppIcon(settings, mainWindow)
    // Closing the window keeps the agent running in the main process; the tray
    // entry is the way back in.
    installCloseToTray(mainWindow, { isQuitting: () => quitting })
    mainWindow.on('closed', () => {
      screenMotion.stop()
      sky.close()
      mainWindow = null
    })
    screenMotion.start()
  }

  const revealMainWindow = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) openMainWindow(undefined, true)
    else activateMainWindow(mainWindow)
  }

  const appTray = new AppTrayController({
    language: settingsStore.peek().language,
    iconPath: selectedAppIconPath(settingsStore.peek()),
    appLocale: app.getLocale(),
    actions: { open: revealMainWindow, quit: () => app.quit() }
  })
  appTray.start()

  const backup = new BackupService(settingsStore)
  const customSkins = new CustomSkinService(customSkinsDir())
  const config = new PiConfigService(settingsStore, backup)
  backup.attachConfig(config)
  // Establish the conflict baseline eagerly so the first write after launch
  // can detect an external change (config.read also caches the raw content
  // used by the Configuration Conflict "Compare" view). Safe when Pi is not
  // installed — missing files yield null mtimes (no false conflicts).
  await config.read().catch((err) => log.config.warn('initial config read failed:', err))
  const providers = new ProviderService(config, metadata)
  await providers
    .removeRetiredOpenCodeProvider(path.join(userData(), 'opencode-free.json'))
    .catch(() => log.config.warn('Could not remove retired provider configuration'))
  if (process.platform !== 'darwin')
    void providers
      .migrateManagedPlaintextKeys()
      .catch(() => log.config.warn('Stored provider key migration was not completed'))
  const chatGpt = new ChatGptAccounts(path.join(userData(), 'chatgpt-accounts.json'))
  chatGpt.useFastMode(() => providers.fastMode())
  providers.useImageAccountToken((providerKey, modelId) =>
    providerKey.startsWith(CHATGPT_PROVIDER_PREFIX)
      ? chatGpt.resolve(providerKey, modelId)
      : Promise.resolve(null)
  )
  const openRouter = new OpenRouterAuthorization(providers)
  const localAccounts = new LocalAccountDiscovery()
  const providerGateway = new LocalProviderGateway(providers, chatGpt)
  const providerQuota = new ProviderQuota(providers)
  void localAccounts.list()
  const models = new ModelService(config, metadata)
  await models
    .fillPresetReasoning()
    .catch(() => log.config.warn('Could not fill model thinking levels'))
  const freeModels = new FreeModelService(path.join(userData(), 'free-models'), (snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send(IPC_EVENT.freeModelsChanged, snapshot)
  })
  void removeLegacyFreeModelGateway(config).catch(() =>
    log.config.warn('Could not remove retired built-in free model gateway')
  )
  const access = new FileAccessService(authorizedRootsStore)
  const packageManager = new PiPackageManager(settingsStore, config, access)
  const packageRegistry = new PiPackageRegistry(
    process.env.PI_HARNESS_E2E === '1'
      ? {
          searchUrl: process.env.PI_HARNESS_REGISTRY_SEARCH_URL,
          registryUrl: process.env.PI_HARNESS_REGISTRY_URL,
          downloadsUrl: process.env.PI_HARNESS_DOWNLOADS_URL
        }
      : undefined
  )
  const builtinSkills = new BuiltinSkillService(settingsStore, metadata, access)
  const skills = new SkillsService(
    settingsStore,
    packageManager,
    builtinSkills,
    access,
    packageRegistry
  )
  const skillRegistry = new SkillRegistry(settingsStore, metadata, skills)
  const capabilities = new CapabilityService(metadata, skillRegistry, undefined, packageManager)
  const diagnostics = new DiagnosticsService(
    settingsStore,
    config,
    packageManager,
    capabilities,
    skills
  )
  const environment = new EnvironmentManager(settingsStore, {
    onTask: (task) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENT.environmentInstallTask, task)
      }
    },
    onEnvironmentChanged: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_EVENT.piEnvironmentChanged, state)
        mainWindow.webContents.send(IPC_EVENT.configChanged, { at: Date.now() })
      }
    }
  })

  const worktrees = new WorktreeService(access)
  const sessionTitleStore = new JsonStore<import('./sessions/session-title-service').SessionTitles>(
    path.join(userData(), 'session-titles.json'),
    {}
  )
  await sessionTitleStore.read()
  const sessionTitles = new SessionTitleService(
    sessionTitleStore,
    createSessionTitleGenerator(config),
    (sessionId) => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed())
        mainWindow.webContents.send(IPC_EVENT.sessionsChanged, { sessionId })
    }
  )
  const sessions = new SessionService(settingsStore, worktrees, access, undefined, sessionTitles)
  access.attachSessionLister(() => sessions.list())
  const files = new FileService(access)
  const git = new GitService(access)
  const gitCommitMessages = new GitCommitMessageService(config)
  const promptStudio = new PromptStudioService(config)
  const workspaceState = new WorkspaceService(
    access,
    workspaceStateStore,
    appDefaultWorkspacePath(),
    appDefaultWorkspaceAliases(),
    [userData()]
  )
  await workspaceState.load().catch((error) => log.app.warn('workspace load failed:', error))
  workspaceState.onFilesChanged((roots) => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return
    mainWindow.webContents.send(IPC_EVENT.workspaceChanged, { roots })
  })
  const videoTasks = new VideoTaskStore(path.join(userData(), 'video-tasks'))
  await videoTasks.init().catch((error) => log.app.warn('video task store init failed:', error))
  // Reference images of finished turns: files plus an index, both under user
  // data, so the renderer never keeps image bytes in its own storage.
  const videoTurnImages = new VideoTurnCache(path.join(userData(), 'video-turn-images'))
  await videoTurnImages
    .init()
    .catch((error) => log.app.warn('video turn image cache init failed:', error))
  // Generated media has its own project list: a folder imported for chat is
  // not a media destination, and removing one here never touches Home.
  const mediaProjects = new MediaProjectService(
    new JsonStore<{ roots: string[] }>(path.join(userData(), 'media-projects.json'), {
      roots: []
    }),
    access
  )
  await mediaProjects.load().catch((error) => log.app.warn('media projects load failed:', error))
  // A plain media session writes into the app's own profile, never into the
  // folder Home has open.
  access.allowMediaRoot(userData())
  const video = new VideoService({
    providers,
    store: videoTasks,
    settings: settingsStore,
    access,
    projects: mediaProjects,
    userData: userData()
  })
  registerMediaProtocolHandler(video, videoTurnImages)
  providers.useVideoProbe(video)
  const imageOutput = new ImageOutputService({
    settings: settingsStore,
    access,
    projects: mediaProjects,
    userData: userData()
  })
  const sessionExport = new SessionExportService(sessions)
  const sessionCleanup = new SessionCleanupService({
    listSessions: (force) => sessions.list(force),
    invalidateSessions: () => sessions.invalidate(),
    listRunning: () => harness.listRunning(),
    unbindSession: (id) => workspaceState.unbindSession(id).catch(() => undefined),
    sessionsRoot: () => sessions.sessionsRoot()
  })
  const policyEngine = new PolicyEngine(
    new JsonStore(harnessPolicyPath(), structuredClone(DEFAULT_POLICY_CONFIG))
  )
  const harnessRef: { current: HarnessRuntime | null } = { current: null }
  const intelligenceModel = new ArchitectureModel(config, policyEngine)
  const intelligence = new ProjectIntelligenceService(
    access,
    new ArchitectureSnapshots(path.join(userData(), 'project-intelligence')),
    new ArchifyProvider(
      app.isPackaged
        ? path.join(process.resourcesPath, 'archify')
        : path.resolve(import.meta.dirname, '../../resources/archify'),
      path.join(userData(), 'project-intelligence-render')
    ),
    (root, graph, scan, signal, locale) =>
      intelligenceModel.enrich(root, graph, scan, signal, locale)
  )

  const undoDirectory = path.join(userData(), 'file-undo')
  await fs.mkdir(undoDirectory, { recursive: true, mode: 0o700 })
  const fileUndo = new FileUndoService(
    new JsonStore(path.join(undoDirectory, 'snapshots.json'), { runs: [] }),
    files,
    async (sessionId, target) => {
      const folders = workspaceState.getFoldersForSession(sessionId)
      if (!folders.length) throw new PathDeniedError('No session workspace')
      return access.assertWritableInFolders(target, folders)
    }
  )
  const sdkProviderGateway =
    process.env.PI_HARNESS_AGENT_MODE === 'sdk'
      ? new ChatGptResponsesBridge(undefined, (key, baseUrl, input, init) =>
          providers.runtimeFetch(key, baseUrl, input, init)
        )
      : undefined
  const desktopHooks: NonNullable<ConstructorParameters<typeof AgentRuntimeService>[1]> = {
    providerSettings: (key, baseUrl) =>
      key.startsWith('chatgpt-account-')
        ? chatGpt.runtimeSettings(key, baseUrl)
        : providers.runtimeSettings(key, baseUrl),
    providerNetwork: {
      googleBaseUrl: sdkProviderGateway
        ? (key, baseUrl) => sdkProviderGateway.googleBaseUrl(key, baseUrl)
        : undefined,
      list: () => providers.runtimeProviders(),
      fetch: (key, baseUrl, input, init) => providers.runtimeFetch(key, baseUrl, input, init),
      acquire: (key, baseUrl, signal) => providers.runtimeAcquire(key, baseUrl, signal)
    },
    prepareSession: async (sessionId, cwd) => {
      if (workspaceState.getFoldersForSession(sessionId).length) return
      const active = workspaceState.getActive()
      if (
        active?.folders.some(
          (folder) => projectIdentityKey(folder.resolvedPath) === projectIdentityKey(cwd)
        )
      ) {
        await workspaceState.bindActiveToSession(sessionId)
      } else {
        const id = projectIdentityKey(cwd)
        await workspaceState.bindSession(sessionId, {
          workspaceId: `session:${sessionId}`,
          mainFolderId: id,
          folders: [{ id, path: cwd, role: 'main' }]
        })
      }
    },
    architectureHint: (cwd) => intelligence.hint(cwd),
    customTools: async (_cwd, sessionId) => [
      ...architectureTools(
        intelligence,
        () => workspaceState.getFoldersForSession(sessionId)[0]?.resolvedPath ?? null
      ),
      ...sky.codingTools(sessionId)
    ],
    getPrompt: (sessionId) => workspaceState.getPromptForSession(sessionId),
    assertWritable: (target, sessionId, permissionMode, signal) => {
      const folders = workspaceState.getFoldersForSession(sessionId)
      if (!folders.length) {
        throw new PathDeniedError('No projects are attached to this session.', { sessionId })
      }
      const primary = folders.find((folder) => folder.role === 'main') ?? folders[0]
      return assertAgentFilePermission(
        resolveWorkspaceToolPath(target, primary.resolvedPath),
        permissionMode,
        (resolved) => access.assertWritableInFolders(resolved, folders),
        (resolved) =>
          policyEngine.resolveAsk(
            sessionId,
            resolved,
            {
              decision: 'ask',
              domain: 'file',
              rule: 'files.outsideWorkspace'
            },
            signal
          ),
        signal
      )
    },
    assertToolAllowed: async (toolName, input, sessionId, signal, permissionMode) => {
      await assertPolicyToolAllowed(
        policyEngine,
        {
          sessionId,
          signal,
          permissionMode,
          report: (payload) =>
            harnessRef.current?.recordPolicyDecision(sessionId, { sessionId, ...payload })
        },
        toolName,
        input
      )
      const run = harnessRef.current?.runs.getCurrentRun(sessionId)
      const target = extractToolPath(input)
      if (run?.cwd && target && (toolName === 'write' || toolName === 'edit')) {
        await fileUndo
          .capture(
            sessionId,
            run.id,
            resolveWorkspaceToolPath(target, run.cwd),
            toolName,
            input as Record<string, unknown>
          )
          .catch(() => undefined)
      }
    }
  }
  smartCompactionGate.configure(() =>
    normalizeSmartCompaction(settingsStore.peek().smartCompaction)
  )
  const sky = new SkyHost(() => mainWindow, {
    agentDir: () => path.dirname(config.modelsPath()),
    chatGpt,
    freeModels,
    providerSettings: desktopHooks.providerSettings,
    providerNetwork: desktopHooks.providerNetwork
  })
  const piAgent = new AgentRuntimeService(sessions, desktopHooks, chatGpt, freeModels)
  let rpcAgent: PiRpcRuntime | null = null
  const runtimes = new RuntimeManager({
    bundledRoot: app.isPackaged
      ? path.join(process.resourcesPath, 'runtimes')
      : path.resolve(
          import.meta.dirname,
          '../../resources/runtimes',
          `${process.platform}-${process.arch}`
        ),
    userRoot: path.join(userData(), 'runtimes'),
    stateFile: path.join(userData(), 'runtime-configuration.json'),
    cache: path.join(userData(), 'runtime-downloads'),
    fetcher: net.fetch,
    versionFetcher: net.fetch,
    appVersion: app.getVersion(),
    compatibilityMode: process.env.PI_HARNESS_AGENT_MODE === 'sdk',
    piConfigDir: () => getPiConfigDir(settingsStore.peek().manualConfigDir),
    legacyPiPath:
      process.env.PI_HARNESS_AGENT_MODE === 'sdk'
        ? (process.env.PI_HARNESS_PI_CLI_PATH ?? settingsStore.peek().manualCliPath)
        : settingsStore.peek().manualCliPath,
    busy: () => Boolean(rpcAgent?.isBusy() || piAgent.listRunning().length),
    activeSessions: () => (rpcAgent?.listRunning().length ?? 0) + piAgent.listRunning().length,
    stopIdle: async () => {
      await rpcAgent?.stopIdle()
    }
  })
  await runtimes.initialize()
  setRuntimeProvider(runtimes)
  rpcAgent = new PiRpcRuntime(sessions, runtimes, {
    extensionPath: app.isPackaged
      ? path.join(process.resourcesPath, 'desktop-extension/index.mjs')
      : path.resolve(import.meta.dirname, '../../resources/desktop-extension/index.mjs'),
    configDir: () => getPiConfigDir(settingsStore.peek().manualConfigDir),
    noProgressTimeoutMs: () =>
      normalizeNoProgressTimeoutMs(settingsStore.peek().noProgressTimeoutMs),
    chatGpt,
    freeModels,
    workspace: desktopHooks
  })
  const harness = new HarnessRuntime(
    process.env.PI_HARNESS_AGENT_MODE === 'sdk' ? new PiHarnessAdapter(piAgent) : rpcAgent,
    {
      fileUndo,
      policy: policyEngine,
      checkpointStore: new JsonStore(harnessCheckpointsPath(), EMPTY_CHECKPOINT_STORE),
      providerUsageSettings: async () => ({
        ...Object.fromEntries(
          Object.entries((await metadata.read()).providers).flatMap(([key, provider]) =>
            provider.advanced ? [[key, provider.advanced]] : []
          )
        ),
        ...(await chatGpt.usageSettings())
      }),
      sessions,
      git
    }
  )
  harnessRef.current = harness
  const orchestrator = createOrchestrator(harness, workspaceState, worktrees)
  const harnessPlugins = new HarnessPluginHost({
    directory: path.join(await fs.realpath(app.getPath('userData')), 'harness-plugins'),
    harness,
    orchestrator,
    processFactory: createElectronPluginProcess,
    approve: (record) =>
      approveHarnessPlugin(
        record,
        isChineseLocale(resolveAppLocale(settingsStore.peek().language, app.getLocale()))
      )
  })
  await harnessPlugins
    .initialize()
    .catch((error) => log.harness.warn('Harness plugins unavailable', error))

  diagnostics.attachWorkspace({
    sessions,
    agent: harness,
    access
  })

  piAgent.attachWindow(() => mainWindow)
  rpcAgent.attachWindow(() => mainWindow)
  harness.attachWindow(() => mainWindow)

  // Every finished task notifies through the OS; clicking the notification
  // brings Pi-Harness back.
  const taskNotifier = createTaskCompletionNotifier({
    language: () => settingsStore.peek().language,
    appLocale: () => app.getLocale(),
    icon: () => selectedAppIconPath(settingsStore.peek()),
    reveal: revealMainWindow
  })
  const unsubscribeTaskNotifier = harness.onEvent(({ event }) => taskNotifier.handleEvent(event))

  // Desktop pet (BigFish) — attach the active agent runtime and start lazily.
  const petService = MASCOT_ENABLED
    ? new PetService(settingsStore, userPetPacksRoot(app.getPath('userData')), {
        onSettingsChanged: () => {
          mainWindow?.webContents.send(IPC_EVENT.uiCommand, { type: 'refresh-settings' })
        },
        openMain: (view) => {
          if (!mainWindow || mainWindow.isDestroyed()) {
            // A fresh renderer needs its route before mounting; an IPC command
            // sent while it loads would be lost before the listener subscribes.
            openMainWindow(view === 'settings' ? '/settings/desktop-pet' : undefined, true)
            return
          }
          activateMainWindow(mainWindow)
          if (view === 'settings') {
            mainWindow.webContents.send(IPC_EVENT.uiCommand, {
              type: 'open-settings',
              section: 'desktop-pet'
            })
          }
        },
        onQuitRequest: () => {
          app.quit()
        }
      })
    : null
  const petAgentRpc = rpcAgent
  const petAgentSource: PetEventAgentSource | null =
    process.env.PI_HARNESS_AGENT_MODE === 'sdk'
      ? piAgent
      : {
          onEvent: (listener: (event: AgentEvent) => void) => petAgentRpc.onAgentEvent(listener),
          listRunning: () => petAgentRpc.listRunning()
        }
  petService?.attachAgent(petAgentSource, (listener) => petAgentRpc.onPermissionRequest(listener))
  void petService?.start()

  // Multi-Agent Orchestration — one subscription onto the unified stream.
  orchestrator.attach()
  await orchestrator
    .recoverAll()
    .then((count) => {
      if (count) log.harness.info(`recovered ${count} interrupted orchestration(s) after restart`)
    })
    .catch((error) => log.harness.warn('orchestration recovery failed:', error))
  await orchestrator
    .ensureBuiltinPresets()
    .catch((error) => log.harness.warn('orchestration presets failed:', error))

  const beforeAgentStart = async (
    cwd: string | null | undefined,
    sessionId: string | null | undefined
  ) => {
    const sessionInfo = !cwd && sessionId ? (await sessions.get(sessionId)).info : null
    const projectRoot = cwd ?? sessionInfo?.projectRoot ?? sessionInfo?.cwd ?? null
    if (sessionId) await workspaceState.activateSession(sessionId, projectRoot)
    const risky = (await packageManager.list(projectRoot)).filter(
      (pkg) => pkg.registered && ['missing', 'permission-error', 'corrupted'].includes(pkg.health)
    )
    if (risky.length) {
      throw new PackageHealthError(
        `Pi package startup preflight failed: ${risky.map((pkg) => `${pkg.name} (${pkg.health})`).join(', ')}. Repair or fully uninstall them in Skills > Packages before starting Pi.`,
        {
          packages: risky.map((pkg) => ({
            id: pkg.id,
            name: pkg.name,
            health: pkg.health,
            scope: pkg.scope
          }))
        }
      )
    }
  }
  const universalHome = process.env.PI_HARNESS_SESSION_HOME
  const universal = new UniversalSessionService(path.join(userData(), 'universal-sessions'), [
    ...defaultSources(
      universalHome,
      process.platform,
      universalHome ? { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR } : process.env
    ),
    { provider: 'pi', root: sessions.sessionsRoot(), custom: false }
  ])
  const universalHandoff = new UniversalHandoffService({
    history: universal,
    access,
    workspace: workspaceState,
    agent: harness,
    config,
    organizeHistory: (handoff) => new UniversalAiSummaryService(config).organize(handoff),
    beforeStart: (cwd) => beforeAgentStart(cwd, null)
  })

  const catalogOverride = process.env.PI_HARNESS_MARKET_CATALOG
  const marketCatalogUrl =
    !app.isPackaged &&
    catalogOverride &&
    /^http:\/\/127\.0\.0\.1:\d+\/catalog\.json$/.test(catalogOverride)
      ? catalogOverride
      : undefined
  const market = new MarketService({
    userData: app.getPath('userData'),
    petRoot: userPetPacksRoot(app.getPath('userData')),
    appVersion: app.getVersion(),
    catalogUrl: marketCatalogUrl,
    pets: {
      install: (source) =>
        petService?.importPack(source) ??
        Promise.reject(new Error('Desktop pets are unavailable in this build')),
      remove: (id) =>
        petService?.removePack(id) ??
        Promise.reject(new Error('Desktop pets are unavailable in this build'))
    },
    onProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(IPC_EVENT.marketProgress, progress)
      }
    }
  })
  const developmentPackPaths =
    __PI_HARNESS_DEV_PACKS__ && !app.isPackaged ? process.env.PI_HARNESS_DEV_PACK_PATHS : undefined
  if (developmentPackPaths) {
    try {
      const { loadDevelopmentPacks } = await import('./market/dev-packs')
      const selection = await loadDevelopmentPacks(developmentPackPaths, {
        userData: userData(),
        pets: petService,
        skins: customSkins
      })
      await settingsStore.update(selection)
    } catch (error) {
      log.app.error('Could not load development packs:', error)
      app.exit(1)
      return
    }
  }
  market.start()
  const seasonal = new SeasonalThemeService({
    directory: userData(),
    market,
    ...seasonalThemeSchedule({
      packaged: app.isPackaged,
      isolatedTest: isolatedStartupTest,
      date: process.env.PI_HARNESS_SEASONAL_DATE,
      localCatalog: Boolean(marketCatalogUrl)
    }),
    onError: (error) => log.app.warn('Seasonal theme prefetch failed:', error)
  })
  seasonal.start()

  registerIpc({
    sky,
    celebrationGift: new CelebrationGiftService(userData(), config, chatGpt, freeModels),
    seasonal,
    runtimes,
    intelligence,
    architectureViewer: new ArchitectureViewer(
      intelligence,
      app.isPackaged
        ? path.join(process.resourcesPath, 'archify')
        : path.resolve(import.meta.dirname, '../../resources/archify'),
      () => mainWindow
    ),
    universal,
    universalHandoff,
    settingsStore,
    uiStateStore,
    config,
    providers,
    providerGateway,
    chatGpt,
    openRouter,
    localAccounts,
    providerQuota,
    freeModels,
    models,
    video,
    videoTurnImages,
    imageOutput,
    mediaProjects,
    promptStudio,
    backup,
    skills,
    capabilities,
    diagnostics,
    customSkins,
    environment,
    harness,
    orchestrator,
    harnessPlugins,
    workspace: {
      access,
      files,
      git,
      gitCommitMessages,
      worktrees,
      sessions,
      sessionCleanup,
      sessionExport,
      agent: harness,
      workspaceState,
      beforeAgentStart
    },
    getMainWindow: () => mainWindow,
    setAppIcon: (settings) => {
      applyAppIcon(settings, mainWindow)
      appTray.updateIcon(selectedAppIconPath(settings))
      appTray.updateLanguage(settings.language)
      ensureToastIdentity(windowIconPath(settings))
    },
    setDesktopPetSettings: (settings, language) => {
      petService?.setLanguage(language)
      void petService?.applySettings(settings)
    },
    petListPacks: () => petService?.listPacks() ?? Promise.resolve([]),
    petPackDetail: (id) => petService?.packDetail(id) ?? Promise.resolve(null),
    petImportPack: (source) =>
      petService?.importPack(source) ??
      Promise.reject(new Error('Desktop pets are unavailable in this build')),
    petRemovePack: (id) =>
      petService?.removePack(id) ??
      Promise.reject(new Error('Desktop pets are unavailable in this build')),
    petSetActivePack: (id) =>
      petService?.setActivePack(id) ??
      Promise.reject(new Error('Desktop pets are unavailable in this build')),
    marketSearch: (query, kind, refresh) => market.search(query, kind, refresh),
    marketInstalled: () => market.installed(),
    marketRefresh: () => market.refreshLatest(),
    marketInstall: (name, version) => market.install(name, version),
    marketUninstall: (name) => market.uninstall(name),
    marketCancel: (name) => market.cancel(name),
    setScreenMotionActive: (payload) => {
      const restoreMainWindow = payload.active && mainWindow?.isFocused() === true
      screenMotion.setActive(payload)
      if (!restoreMainWindow) return
      setImmediate(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return
        if (!mainWindow.isVisible()) mainWindow.show()
        mainWindow.focus()
      })
    }
  })

  openMainWindow(developmentPackPaths ? '/workspace' : undefined)

  void packageManager
    .list()
    .then((packages) => {
      const risky = packages.filter(
        (pkg) => pkg.registered && ['missing', 'permission-error', 'corrupted'].includes(pkg.health)
      )
      if (!risky.length) return
      const chinese = isChineseLocale(
        resolveAppLocale(settingsStore.peek().language, app.getLocale())
      )
      broadcastNotification(mainWindow, {
        level: 'warning',
        title: chinese ? '检测到扩展包启动风险' : 'Package startup risk detected',
        message: chinese
          ? `${risky.map((pkg) => pkg.name).join('、')} 需要先修复或彻底卸载。`
          : `${risky.map((pkg) => pkg.name).join(', ')} must be repaired or fully uninstalled.`
      })
    })
    .catch((error) => log.skills.warn('startup package health check failed', error))

  const unsubscribeUpdateState = onUpdateState((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_EVENT.updaterState, state)
    }
  })
  startAutomaticUpdates()

  config.startWatcher(() => {
    broadcastConfigChanged(mainWindow)
  })

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      openMainWindow(undefined, true)
    } else activateMainWindow(mainWindow)
  })

  app.on('window-all-closed', () => {
    void intelligence.cancelAll()
    screenMotion.stop()
    petService?.stop()
    if (process.platform !== 'darwin' || developmentPackPaths) app.quit()
  })

  let quitCleanup: Promise<void> | null = null
  let quitCleanupComplete = false
  // A stuck native shutdown hook must never keep the app (and its renderer and
  // utility processes) alive forever. The cleanup is awaited so stores close
  // cleanly, but this watchdog releases the quit when it cannot finish.
  let quitFallback: NodeJS.Timeout | null = null
  app.on('before-quit', (event) => {
    if (quitCleanupComplete) return
    event.preventDefault()
    if (quitCleanup) return
    quitting = true
    quitFallback = setTimeout(() => {
      log.app.error('runtime shutdown timed out; exiting anyway')
      quitCleanupComplete = true
      app.exit(0)
    }, QUIT_CLEANUP_TIMEOUT_MS)
    quitFallback.unref()
    unsubscribeTaskNotifier()
    appTray.destroy()
    screenMotion.stop()
    stopAutomaticUpdates()
    seasonal.stop()
    unsubscribeUpdateState()
    config.stopWatcher()
    localAccounts.close()
    providerQuota.close()
    chatGpt.close()
    const stopFreeModels = freeModels.stop()
    openRouter.close()
    orchestrator.detach()
    petService?.stop()
    quitCleanup = (async () => {
      // Native shutdown hooks must finish before Electron exits or stores close.
      try {
        await harnessPlugins.close()
        await providerGateway.stop()
        await sdkProviderGateway?.close()
        await harness.shutdownAll()
      } finally {
        const results = await Promise.allSettled([
          stopFreeModels,
          sessions.close(),
          intelligence.close(),
          universal.close(),
          workspaceState.close()
        ])
        for (const result of results) {
          if (result.status === 'rejected') log.app.error('shutdown cleanup failed:', result.reason)
        }
      }
    })()
    void quitCleanup
      .catch((error) => log.app.error('runtime shutdown failed:', error))
      .finally(() => {
        if (quitFallback) {
          clearTimeout(quitFallback)
          quitFallback = null
        }
        quitCleanupComplete = true
        app.quit()
      })
  })

  // Last line of defence: once the window is gone every renderer and utility
  // child must follow the main process. Chromium normally reaps them with the
  // main process, but a renderer wedged in native code can outlive it and keep
  // holding the userData lock on the next launch.
  app.on('will-quit', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy()
    mainWindow = null
  })

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) activateMainWindow(mainWindow)
    else openMainWindow(undefined, true)
  })

  log.app.info(`${APP_NAME} ready`)
}
