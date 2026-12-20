/**
 * Preload bridge — exposes typed `window.piSwitch` via contextBridge.
 * Renderer never sees ipcRenderer or channel strings.
 */

import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC_EVENT, IPC_INVOKE } from '../shared/ipc/channels'
import { readChatGptConnectProgress } from '../shared/providers/connect-progress'
import { isCodeWorkspacePath } from '../shared/workspace/project-sources'
import type { PiSwitchAPI, IpcEventListener } from '../shared/ipc/api-types'
import type { AppErrorPayload } from '../shared/types/errors'
import type { HarnessTool } from '../shared/types/harness'
import { API_NAMESPACE } from '../shared/constants/index'

type IpcResult<T> = { ok: true; data: T } | { ok: false; error: AppErrorPayload }

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (!result || typeof result !== 'object' || !('ok' in result)) {
    throw { code: 'IPC_ERROR', message: 'Malformed IPC response' } satisfies AppErrorPayload
  }
  if (!result.ok) {
    // contextBridge preserves structured-cloneable objects, but strips custom
    // properties attached to Error instances. Reject with the typed payload so
    // renderer conflict/error handling receives the original error code.
    throw result.error
  }
  return result.data
}

function setHarnessTools(sessionId: string, toolNames: string[]): Promise<void>
function setHarnessTools(
  sessionId: string,
  toolNames: string[],
  options: { custom: true }
): Promise<HarnessTool[]>
function setHarnessTools(sessionId: string, toolNames: string[], options?: { custom: true }) {
  return invoke(IPC_INVOKE.harnessSetTools, { sessionId, toolNames, custom: options?.custom })
}

function onEvent(channel: string, listener: IpcEventListener): () => void {
  const handler = (_event: IpcRendererEvent, payload: unknown) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: PiSwitchAPI = {
  skydive: {
    request: (input) => invoke(IPC_INVOKE.skyHost, input),
    subscribe: (fn) =>
      onEvent(IPC_EVENT.skyStatus, (s) => fn(s as import('../shared/skydive').Status))
  },
  celebrationGift: {
    get: (occasion) => invoke(IPC_INVOKE.celebrationGiftGet, occasion),
    generate: (input) => invoke(IPC_INVOKE.celebrationGiftGenerate, input),
    save: (occasion, greeting) => invoke(IPC_INVOKE.celebrationGiftSave, occasion, greeting)
  },
  seasonal: {
    offer: () => invoke(IPC_INVOKE.seasonalThemeOffer)
  },
  agentSettings: {
    ai: {
      get: () => invoke(IPC_INVOKE.agentSettingsAiGet),
      set: (input) => invoke(IPC_INVOKE.agentSettingsAiSet, input)
    },
    instructions: {
      read: (input) => invoke(IPC_INVOKE.agentSettingsInstructionsRead, input),
      save: (input) => invoke(IPC_INVOKE.agentSettingsInstructionsSave, input)
    },
    mcp: {
      list: (input) => invoke(IPC_INVOKE.agentSettingsMcpList, input),
      scan: (input) => invoke(IPC_INVOKE.mcpScan, input),
      market: (input) => invoke(IPC_INVOKE.mcpMarket, input),
      install: (input) => invoke(IPC_INVOKE.mcpCatalogInstall, input),
      import: (input) => invoke(IPC_INVOKE.mcpImport, input),
      probe: (input) => invoke(IPC_INVOKE.mcpProbe, input),
      cancel: (input) => invoke(IPC_INVOKE.mcpCancel, input),
      save: (input) => invoke(IPC_INVOKE.agentSettingsMcpSave, input),
      toggle: (input) => invoke(IPC_INVOKE.agentSettingsMcpToggle, input),
      remove: (input) => invoke(IPC_INVOKE.agentSettingsMcpRemove, input)
    },
    voice: {
      get: () => invoke(IPC_INVOKE.voiceSettingsGet),
      save: (input) => invoke(IPC_INVOKE.voiceSettingsSave, input),
      reset: () => invoke(IPC_INVOKE.voiceSettingsReset),
      prepare: (input) => invoke(IPC_INVOKE.voicePrepare, input ?? {}),
      start: (callId, offerSdp) =>
        invoke(IPC_INVOKE.voiceStart, { callId, ...(offerSdp ? { offerSdp } : {}) }),
      signal: (callId, message) => invoke(IPC_INVOKE.voiceSignal, { callId, message }),
      review: (callId, operationId, accept) =>
        invoke(IPC_INVOKE.voiceReview, { callId, operationId, accept }),
      stop: (callId) => invoke(IPC_INVOKE.voiceStop, { callId }),
      audio: (callId, data) => invoke(IPC_INVOKE.voiceAudio, { callId, data }),
      mute: (callId, muted) => invoke(IPC_INVOKE.voiceMute, { callId, muted }),
      onEvent: (listener) =>
        onEvent(IPC_EVENT.voiceEvent, (payload) =>
          listener(payload as import('../shared/agent-settings/schema').VoiceEvent)
        )
    },
    remote: {
      list: () => invoke(IPC_INVOKE.remoteHostsList),
      pair: (input) => invoke(IPC_INVOKE.remoteHostsPair, input),
      connect: (id) => invoke(IPC_INVOKE.remoteHostsConnect, { id }),
      disconnect: (id) => invoke(IPC_INVOKE.remoteHostsDisconnect, { id }),
      remove: (id) => invoke(IPC_INVOKE.remoteHostsRemove, { id }),
      projects: (id) => invoke(IPC_INVOKE.remoteProjects, { id }),
      sessions: (id) => invoke(IPC_INVOKE.remoteSessions, { id }),
      history: (id, sessionId) => invoke(IPC_INVOKE.remoteHistory, { id, sessionId }),
      approve: (input) => invoke(IPC_INVOKE.remoteApprove, input),
      prompt: (id, sessionId, text) => invoke(IPC_INVOKE.remotePrompt, { id, sessionId, text }),
      stop: (id, sessionId) => invoke(IPC_INVOKE.remoteStop, { id, sessionId }),
      create: (id, projectId) => invoke(IPC_INVOKE.remoteCreate, { id, projectId })
    }
  },

  harnessPlugins: {
    list: () => invoke(IPC_INVOKE.harnessPluginsList),
    installLocal: () => invoke(IPC_INVOKE.harnessPluginsInstall),
    setEnabled: (id, enabled) => invoke(IPC_INVOKE.harnessPluginsToggle, { id, enabled }),
    uninstall: (id) => invoke(IPC_INVOKE.harnessPluginsUninstall, { id }),
    evaluate: (id, contributionId, sessionId, runId) =>
      invoke(IPC_INVOKE.harnessPluginsEvaluate, { id, contributionId, sessionId, runId }),
    exportTrace: (id, contributionId, sessionId, runId) =>
      invoke(IPC_INVOKE.harnessPluginsExport, { id, contributionId, sessionId, runId }),
    applyTeam: (id, contributionId) =>
      invoke(IPC_INVOKE.harnessPluginsApplyTeam, { id, contributionId })
  },
  runtimes: {
    diagnostics: () => invoke(IPC_INVOKE.runtimeDiagnostics),
    switch: (kind, selection) => invoke(IPC_INVOKE.runtimeSwitch, { kind, selection }),
    verify: (kind) => invoke(IPC_INVOKE.runtimeVerify, { kind }),
    checkUpdates: () => invoke(IPC_INVOKE.runtimeCheckUpdates),
    update: (kind) => invoke(IPC_INVOKE.runtimeUpdate, { kind }),
    rollback: (kind) => invoke(IPC_INVOKE.runtimeRollback, { kind }),
    pick: (kind) => invoke(IPC_INVOKE.runtimePick, { kind })
  },
  intelligence: {
    map: (input) => invoke(IPC_INVOKE.intelligenceMap, input),
    viewer: (input) => invoke(IPC_INVOKE.intelligenceViewer, input),
    analyze: (input) => invoke(IPC_INVOKE.intelligenceAnalyze, input),
    status: (root) => invoke(IPC_INVOKE.intelligenceStatus, { root }),
    cancel: (root) => invoke(IPC_INVOKE.intelligenceCancel, { root }),
    history: (root) => invoke(IPC_INVOKE.intelligenceHistory, { root }),
    snapshot: (input) => invoke(IPC_INVOKE.intelligenceSnapshot, input),
    query: (root, query) => invoke(IPC_INVOKE.intelligenceQuery, { root, query }),
    source: (root, snapshotId, moduleId, path) =>
      invoke(IPC_INVOKE.intelligenceSource, { root, snapshotId, moduleId, path }),
    export: (root, snapshotId, format, viewerUrl) =>
      invoke(IPC_INVOKE.intelligenceExport, {
        root,
        snapshotId,
        format,
        ...(viewerUrl ? { viewerUrl } : {})
      }),
    clear: (root) => invoke(IPC_INVOKE.intelligenceClear, { root })
  },
  universal: {
    origin: (piSessionId) => invoke(IPC_INVOKE.universalOrigin, piSessionId),
    list: (input) => invoke(IPC_INVOKE.universalList, input),
    read: (input) => invoke(IPC_INVOKE.universalRead, input),
    sources: () => invoke(IPC_INVOKE.universalSources),
    addSource: (provider) => invoke(IPC_INVOKE.universalAddSource, { provider }),
    sync: () => invoke(IPC_INVOKE.universalSync),
    cancelSync: () => invoke(IPC_INVOKE.universalCancel),
    status: () => invoke(IPC_INVOKE.universalStatus),
    setWatch: (enabled) => invoke(IPC_INVOKE.universalWatch, { enabled }),
    map: (id, workspacePath, workspaceRoots) =>
      invoke(IPC_INVOKE.universalMap, { id, workspacePath, workspaceRoots }),
    resolveProject: (id) => invoke(IPC_INVOKE.universalResolveProject, { id }),
    clear: () => invoke(IPC_INVOKE.universalClear),
    forget: (id) => invoke(IPC_INVOKE.universalForget, { id }),
    preview: (id, instruction) => invoke(IPC_INVOKE.universalPreview, { id, instruction }),
    organize: (id) => invoke(IPC_INVOKE.universalOrganize, { id }),
    continue: (id) => invoke(IPC_INVOKE.universalContinue, { id })
  },
  system: {
    info: () => invoke(IPC_INVOKE.systemInfo),
    checkNetwork: () => invoke(IPC_INVOKE.systemCheckNetwork),
    openPath: (path) => invoke(IPC_INVOKE.systemOpenPath, path),
    showItem: (path) => invoke(IPC_INVOKE.systemShowItem, path),
    openProjectLink: (target) => invoke(IPC_INVOKE.systemOpenProjectLink, target),
    openExternal: (url) => invoke(IPC_INVOKE.systemOpenExternal, url),
    copyText: (text) => invoke(IPC_INVOKE.systemCopyText, text),
    copyImage: (image) => invoke(IPC_INVOKE.systemCopyImage, image)
  },
  pi: {
    detect: () => invoke(IPC_INVOKE.piDetect),
    getTerminalInstallation: () => invoke(IPC_INVOKE.piGetTerminalInstallation),
    getVersion: () => invoke(IPC_INVOKE.piGetVersion),
    runHelp: () => invoke(IPC_INVOKE.piRunHelp),
    checkLatest: () => invoke(IPC_INVOKE.piCheckLatest),
    install: () => invoke(IPC_INVOKE.piInstall),
    bootstrap: () => invoke(IPC_INVOKE.piBootstrap),
    installNode: () => invoke(IPC_INVOKE.piInstallNode),
    reinstall: (target) => invoke(IPC_INVOKE.piReinstall, target),
    getInstallTask: () => invoke(IPC_INVOKE.piGetInstallTask),
    cancelInstall: () => invoke(IPC_INVOKE.piCancelInstall),
    update: (force, target) => invoke(IPC_INVOKE.piUpdate, force, target),
    copyInstallCommand: () => invoke(IPC_INVOKE.piCopyInstallCommand),
    openNodeDownload: () => invoke(IPC_INVOKE.piOpenNodeDownload)
  },
  freeModels: {
    snapshot: () => invoke(IPC_INVOKE.freeModelsSnapshot),
    refresh: () => invoke(IPC_INVOKE.freeModelsRefresh),
    acceptPrivacy: () => invoke(IPC_INVOKE.freeModelsAcceptPrivacy),
    onChange: (listener) => onEvent(IPC_EVENT.freeModelsChanged, listener as IpcEventListener)
  },
  accounts: {
    local: (input) => invoke(IPC_INVOKE.localAccounts, input),
    chatGpt: () => invoke(IPC_INVOKE.chatGptAccounts),
    connect: () => invoke(IPC_INVOKE.chatGptConnect),
    onConnectProgress: (listener) =>
      onEvent(IPC_EVENT.chatGptConnectProgress, (payload) => {
        if (readChatGptConnectProgress(payload)) listener()
      }),
    cancel: () => invoke(IPC_INVOKE.chatGptCancel),
    connectOpenRouter: () => invoke(IPC_INVOKE.openRouterConnect),
    cancelOpenRouter: () => invoke(IPC_INVOKE.openRouterCancel),
    verify: (input) => invoke(IPC_INVOKE.chatGptVerify, input),
    refreshCatalog: (id) => invoke(IPC_INVOKE.chatGptCatalogRefresh, id),
    setModelEnabled: (input) => invoke(IPC_INVOKE.chatGptModelEnabled, input),
    setModelSelection: (input) => invoke(IPC_INVOKE.chatGptModelSelection, input),
    exportChatGptAccount: (input) => invoke(IPC_INVOKE.chatGptExportAccount, input),
    importChatGptAccount: (input) => invoke(IPC_INVOKE.chatGptImportAccount, input),
    setDefaultModel: (input) => invoke(IPC_INVOKE.chatGptDefaultModel, input),
    setFallback: (input) => invoke(IPC_INVOKE.chatGptFallback, input),
    setRoutingMode: (mode) => invoke(IPC_INVOKE.chatGptRoutingMode, mode),
    setLabel: (input) => invoke(IPC_INVOKE.chatGptLabel, input),
    allowance: (id) => invoke(IPC_INVOKE.chatGptAllowance, id),
    setResetPolicy: (input) => invoke(IPC_INVOKE.chatGptResetPolicy, input),
    useReset: (id) => invoke(IPC_INVOKE.chatGptUseReset, id),
    disconnect: (id) => invoke(IPC_INVOKE.chatGptDisconnect, id),
    gatewaySettings: () => invoke(IPC_INVOKE.chatGptGatewaySettings),
    setGatewaySettings: (input) => invoke(IPC_INVOKE.chatGptSetGatewaySettings, input),
    quota: (provider) => invoke(IPC_INVOKE.providerQuota, provider),
    usage: (range) => invoke(IPC_INVOKE.providerUsage, range),
    clearUsage: () => invoke(IPC_INVOKE.providerUsageClear)
  },
  providers: {
    gatewayState: () => invoke(IPC_INVOKE.providerGatewayState),
    startGateway: (input) => invoke(IPC_INVOKE.providerGatewayStart, input),
    stopGateway: () => invoke(IPC_INVOKE.providerGatewayStop),
    copyGatewayKey: () => invoke(IPC_INVOKE.providerGatewayCopyKey),
    list: () => invoke(IPC_INVOKE.providerList),
    get: (key) => invoke(IPC_INVOKE.providerGet, key),
    create: (form, options) => invoke(IPC_INVOKE.providerCreate, form, options ?? {}),
    update: (key, form, options) => invoke(IPC_INVOKE.providerUpdate, key, form, options ?? {}),
    delete: (key, options) => invoke(IPC_INVOKE.providerDelete, key, options ?? {}),
    duplicate: (key, options) => invoke(IPC_INVOKE.providerDuplicate, key, options ?? {}),
    setEnabled: (key, enabled) => invoke(IPC_INVOKE.providerSetEnabled, key, enabled),
    setGateway: (key, enabled) => invoke(IPC_INVOKE.providerSetGateway, key, enabled),
    testConnection: (input) => invoke(IPC_INVOKE.providerTestConnection, input),
    cancelConnectionTest: (requestId) => invoke(IPC_INVOKE.providerCancelConnectionTest, requestId),
    discoverModels: (input) => invoke(IPC_INVOKE.providerDiscoverModels, input),
    copyApiKey: (key) => invoke(IPC_INVOKE.providerCopyApiKey, key)
  },
  models: {
    list: () => invoke(IPC_INVOKE.modelList),
    create: (form, options) => invoke(IPC_INVOKE.modelCreate, form, options ?? {}),
    update: (id, form, options) => invoke(IPC_INVOKE.modelUpdate, id, form, options ?? {}),
    delete: (id, options) => invoke(IPC_INVOKE.modelDelete, id, options ?? {}),
    setActive: (input, options) => invoke(IPC_INVOKE.modelSetActive, input, options ?? {}),
    getActive: () => invoke(IPC_INVOKE.modelGetActive),
    setVisibility: (entries) => invoke(IPC_INVOKE.modelSetVisibility, entries),
    setCapabilities: (ids, patch) => invoke(IPC_INVOKE.modelSetCapabilities, { ids, patch }),
    fastMode: () => invoke(IPC_INVOKE.modelFastMode),
    setFastMode: (enabled) => invoke(IPC_INVOKE.modelSetFastMode, enabled),
    invokeImage: (input) => invoke(IPC_INVOKE.modelInvokeImage, input),
    cancelImage: (requestId) => invoke(IPC_INVOKE.modelCancelImage, requestId),
    saveImage: (input) => invoke(IPC_INVOKE.mediaSaveImage, input)
  },
  media: {
    listProjects: () => invoke(IPC_INVOKE.mediaListProjects),
    addProject: (root) => invoke(IPC_INVOKE.mediaAddProject, { root }),
    removeProject: (root) => invoke(IPC_INVOKE.mediaRemoveProject, { root })
  },
  video: {
    generate: (input) => invoke(IPC_INVOKE.videoGenerate, input),
    query: (operationId) => invoke(IPC_INVOKE.videoQuery, { operationId }),
    list: (limit) => invoke(IPC_INVOKE.videoList, limit === undefined ? {} : { limit }),
    cancel: (requestId) => invoke(IPC_INVOKE.videoCancel, requestId),
    saveTurnImage: (input) => invoke(IPC_INVOKE.videoSaveTurnImage, input)
  },
  promptStudio: {
    generate: (input) => invoke(IPC_INVOKE.promptStudioGenerate, input),
    adjust: (input) => invoke(IPC_INVOKE.promptStudioAdjust, input)
  },
  config: {
    read: () => invoke(IPC_INVOKE.configRead),
    readRaw: (file) => invoke(IPC_INVOKE.configReadRaw, file),
    writeRaw: (file, content, options) =>
      invoke(IPC_INVOKE.configWriteRaw, file, content, options ?? {}),
    readSettings: () => invoke(IPC_INVOKE.configReadSettings),
    reload: () => invoke(IPC_INVOKE.configReload),
    getStatus: () => invoke(IPC_INVOKE.configGetStatus),
    conflictSnapshot: (file) => invoke(IPC_INVOKE.configConflictSnapshot, file)
  },
  skills: {
    list: (projectRoot) => invoke(IPC_INVOKE.skillsList, projectRoot),
    packages: (projectRoot) => invoke(IPC_INVOKE.skillsPackages, projectRoot),
    market: (projectRoot) => invoke(IPC_INVOKE.skillsMarket, projectRoot),
    installBuiltinSkills: (target) => invoke(IPC_INVOKE.skillsInstallBuiltin, target),
    updateBuiltinSkills: (target) => invoke(IPC_INVOKE.skillsUpdateBuiltin, target),
    uninstallBuiltinSkills: (target) => invoke(IPC_INVOKE.skillsUninstallBuiltin, target),
    installPackages: (targets) => invoke(IPC_INVOKE.skillsInstallPackages, targets),
    searchRegistry: (input) => invoke(IPC_INVOKE.packagesRegistrySearch, input),
    getRegistryPackageDetail: (name, refresh) =>
      invoke(IPC_INVOKE.packagesRegistryDetail, { name, refresh: refresh ?? false }),
    checkPackageUpdates: (projectRoot) => invoke(IPC_INVOKE.packagesCheckUpdates, projectRoot),
    updatePackage: (target) => invoke(IPC_INVOKE.packagesUpdate, target),
    updateAllPackages: (projectRoot) => invoke(IPC_INVOKE.packagesUpdateAll, projectRoot),
    repairPackage: (target) => invoke(IPC_INVOKE.skillsRepairPackage, target),
    registerPackage: (target) => invoke(IPC_INVOKE.skillsRegisterPackage, target),
    removePackages: (targets) => invoke(IPC_INVOKE.skillsRemovePackages, targets),
    removePackage: (target) => invoke(IPC_INVOKE.skillsRemovePackage, target),
    deleteOrphanPackage: (target) => invoke(IPC_INVOKE.skillsDeleteOrphanPackage, target),
    cleanupPlan: (projectRoot) => invoke(IPC_INVOKE.skillsCleanupPlan, projectRoot),
    cleanupThirdParty: (projectRoot) => invoke(IPC_INVOKE.skillsCleanupThirdParty, projectRoot),
    repairPermissions: (projectRoot) => invoke(IPC_INVOKE.skillsRepairPermissions, projectRoot),
    read: (path) => invoke(IPC_INVOKE.skillRead, path),
    create: (form) => invoke(IPC_INVOKE.skillCreate, form),
    update: (form) => invoke(IPC_INVOKE.skillUpdate, form),
    import: (input) => invoke(IPC_INVOKE.skillImport, input),
    validate: (form) => invoke(IPC_INVOKE.skillValidate, form),
    delete: (path) => invoke(IPC_INVOKE.skillDelete, path),
    refresh: () => invoke(IPC_INVOKE.skillsRefresh)
  },
  capabilities: {
    list: () => invoke(IPC_INVOKE.capabilitiesList),
    openHomepage: (skillId) => invoke(IPC_INVOKE.capabilityOpenHomepage, { skillId }),
    installSkill: (skillId) => invoke(IPC_INVOKE.capabilityInstallSkill, { skillId }),
    updateSkill: (skillId) => invoke(IPC_INVOKE.capabilityUpdateSkill, { skillId }),
    uninstallSkill: (skillId) => invoke(IPC_INVOKE.capabilityUninstallSkill, { skillId }),
    setSkillEnabled: (skillId, enabled) =>
      invoke(IPC_INVOKE.capabilitySetSkillEnabled, { skillId, enabled })
  },
  backup: {
    list: () => invoke(IPC_INVOKE.backupList),
    create: (reason) => invoke(IPC_INVOKE.backupCreate, reason),
    restore: (id) => invoke(IPC_INVOKE.backupRestore, id),
    delete: (id) => invoke(IPC_INVOKE.backupDelete, id),
    pruneToRetention: (retention) => invoke(IPC_INVOKE.backupPruneToRetention, retention),
    openFolder: () => invoke(IPC_INVOKE.backupOpenFolder)
  },
  settings: {
    get: () => invoke(IPC_INVOKE.settingsGet),
    set: (patch) => invoke(IPC_INVOKE.settingsSet, patch),
    unlockMascot: (answer) => invoke(IPC_INVOKE.settingsUnlockMascot, answer),
    getUiState: () => invoke(IPC_INVOKE.uiStateGet),
    setUiState: (state) => invoke(IPC_INVOKE.uiStateSet, state)
  },
  skins: {
    list: () => invoke(IPC_INVOKE.skinsList),
    import: () => invoke(IPC_INVOKE.skinsImport),
    createProject: () => invoke(IPC_INVOKE.skinsCreateProject)
  },
  pets: {
    list: () => invoke(IPC_INVOKE.petListPacks),
    detail: (id: string) => invoke(IPC_INVOKE.petPackDetail, id),
    import: (kind: 'zip' | 'directory') => invoke(IPC_INVOKE.petImportPack, kind),
    remove: (id: string) => invoke(IPC_INVOKE.petRemovePack, id),
    setActive: (id: string) => invoke(IPC_INVOKE.petSetActivePack, id)
  },
  market: {
    search: (query, kind, refresh) => invoke(IPC_INVOKE.marketSearch, { query, kind, refresh }),
    installed: () => invoke(IPC_INVOKE.marketInstalled),
    refresh: () => invoke(IPC_INVOKE.marketRefresh),
    install: (name, version) => invoke(IPC_INVOKE.marketInstall, { name, version }),
    uninstall: (name) => invoke(IPC_INVOKE.marketUninstall, { name }),
    cancel: (name) => invoke(IPC_INVOKE.marketCancel, { name })
  },
  diagnostics: {
    get: () => invoke(IPC_INVOKE.diagnosticsGet),
    copy: () => invoke(IPC_INVOKE.diagnosticsCopy),
    export: () => invoke(IPC_INVOKE.diagnosticsExport)
  },
  logs: {
    read: () => invoke(IPC_INVOKE.logsRead),
    openFolder: () => invoke(IPC_INVOKE.logsOpenFolder)
  },
  updater: {
    state: () => invoke(IPC_INVOKE.updaterState),
    check: () => invoke(IPC_INVOKE.updaterCheck),
    download: () => invoke(IPC_INVOKE.updaterDownload),
    install: () => invoke(IPC_INVOKE.updaterInstall),
    apply: () => invoke(IPC_INVOKE.updaterApply),
    cancel: () => invoke(IPC_INVOKE.updaterCancel),
    retry: () => invoke(IPC_INVOKE.updaterRetry),
    defer: () => invoke(IPC_INVOKE.updaterDefer),
    reveal: () => invoke(IPC_INVOKE.updaterReveal),
    preferences: (value) => invoke(IPC_INVOKE.updaterPreferences, value),
    openReleasePage: () => invoke(IPC_INVOKE.updaterOpenReleasePage)
  },
  window: {
    minimize: () => invoke(IPC_INVOKE.windowMinimize),
    maximizeToggle: () => invoke(IPC_INVOKE.windowMaximizeToggle),
    close: () => invoke(IPC_INVOKE.windowClose)
  },
  workspace: {
    listProjects: () => invoke(IPC_INVOKE.workspaceListProjects),
    pickDirectory: () => invoke(IPC_INVOKE.workspacePickDirectory),
    pickWorkspaceSources: () => invoke(IPC_INVOKE.workspacePickWorkspaceSources),
    pickWorkspaceFile: () => invoke(IPC_INVOKE.workspacePickWorkspaceFile),
    saveWorkspaceFile: () => invoke(IPC_INVOKE.workspaceSaveWorkspaceFile),
    allowRoot: (root) => invoke(IPC_INVOKE.workspaceAllowRoot, { root }),
    missingRoots: (roots) => invoke(IPC_INVOKE.workspaceMissingRoots, { roots }),
    projectContextMenu: (projectKey, projectRoot, isPinned, locale) =>
      invoke(IPC_INVOKE.workspaceProjectContextMenu, {
        projectKey,
        projectRoot,
        isPinned,
        locale
      }),
    sessionFolderContextMenu: (locale) =>
      invoke(IPC_INVOKE.workspaceSessionFolderContextMenu, { locale }),
    getPathForFile: async (file) => {
      const root = webUtils.getPathForFile(file as never)
      // A dropped workspace file is opened through workspace:open-file, which reads its folders.
      if (root && !isCodeWorkspacePath(root))
        await invoke(IPC_INVOKE.workspaceAuthorizeDroppedRoot, { root })
      return root
    },
    getActive: () => invoke(IPC_INVOKE.workspaceGetActive),
    getDefaultRoot: () => invoke(IPC_INVOKE.workspaceGetDefaultRoot),
    getDefaultRoots: () => invoke(IPC_INVOKE.workspaceGetDefaultRoots),
    ensureDefault: () => invoke(IPC_INVOKE.workspaceEnsureDefault),
    sync: (input) => invoke(IPC_INVOKE.workspaceSync, input),
    openWorkspaceFile: (path) => invoke(IPC_INVOKE.workspaceOpenFile, { path }),
    save: (input) => invoke(IPC_INVOKE.workspaceSave, input),
    search: (query, scope, folderId) =>
      invoke(IPC_INVOKE.workspaceSearch, { query, scope, folderId }),
    openInTerminal: (directory) => invoke(IPC_INVOKE.workspaceOpenTerminal, { directory }),
    relocateFolder: (folderId, path) =>
      invoke(IPC_INVOKE.workspaceRelocateFolder, { folderId, path }),
    searchMentions: (input) => invoke(IPC_INVOKE.workspaceSearchMentions, input),
    listRecent: () => invoke(IPC_INVOKE.workspaceListRecent),
    bindSession: (sessionId, workspaceId, folders, mainFolderId) =>
      invoke(IPC_INVOKE.workspaceBindSession, { sessionId, workspaceId, folders, mainFolderId }),
    getSessionBinding: (sessionId) => invoke(IPC_INVOKE.workspaceGetSessionBinding, { sessionId }),
    listSessionBindings: () => invoke(IPC_INVOKE.workspaceListSessionBindings)
  },
  sessions: {
    create: () => invoke(IPC_INVOKE.sessionCreate),
    list: (force) => invoke(IPC_INVOKE.sessionList, force),
    get: (sessionId) => invoke(IPC_INVOKE.sessionGet, sessionId),
    rename: (sessionId, name) => invoke(IPC_INVOKE.sessionRename, { sessionId, name }),
    delete: (sessionId) => invoke(IPC_INVOKE.sessionDelete, sessionId),
    context: (sessionId, leafId) => invoke(IPC_INVOKE.sessionContext, { sessionId, leafId }),
    export: (sessionId, format) => invoke(IPC_INVOKE.sessionExport, { sessionId, format }),
    exportProject: (name, sessionIds, format) =>
      invoke(IPC_INVOKE.projectExport, { name, sessionIds, format }),
    viewFullHistory: (sessionId) => invoke(IPC_INVOKE.sessionViewHistory, sessionId),
    contextMenu: (sessionId, isWorktree, isPinned, locale, canRename) =>
      invoke(IPC_INVOKE.sessionContextMenu, { sessionId, isWorktree, isPinned, locale, canRename }),
    previewCleanup: (options) => invoke(IPC_INVOKE.sessionCleanupPreview, options),
    executeCleanup: (previewToken) => invoke(IPC_INVOKE.sessionCleanupExecute, { previewToken })
  },
  agent: {
    start: (input) => invoke(IPC_INVOKE.agentStart, input),
    prompt: (input) => invoke(IPC_INVOKE.agentPrompt, input),
    abort: (sessionId) => invoke(IPC_INVOKE.agentAbort, sessionId),
    state: (sessionId) => invoke(IPC_INVOKE.agentState, sessionId),
    running: () => invoke(IPC_INVOKE.agentRunning),
    command: (sessionId, command) => invoke(IPC_INVOKE.agentCommand, { sessionId, ...command }),
    listSlashCommands: (sessionId) => invoke(IPC_INVOKE.agentListSlashCommands, sessionId),
    runSlashCommand: (sessionId, name, args) =>
      invoke(IPC_INVOKE.agentRunSlashCommand, { sessionId, name, args }),
    setPermissionMode: (sessionId, mode) =>
      invoke(IPC_INVOKE.agentSetPermissionMode, { sessionId, mode }),
    respondPermission: (requestId, approved) =>
      invoke(IPC_INVOKE.agentRespondPermission, { requestId, approved })
  },
  paste: {
    save: (input) => invoke(IPC_INVOKE.pasteSave, input)
  },
  harness: {
    state: (sessionId) => invoke(IPC_INVOKE.harnessGetState, { sessionId }),
    tools: (sessionId) => invoke(IPC_INVOKE.harnessGetTools, { sessionId }),
    setTools: setHarnessTools,
    setModel: (sessionId, provider, modelId) =>
      invoke(IPC_INVOKE.harnessSetModel, { sessionId, provider, modelId }),
    setThinkingLevel: (sessionId, level) =>
      invoke(IPC_INVOKE.harnessSetThinkingLevel, { sessionId, level }),
    compact: (sessionId, instructions) =>
      invoke(IPC_INVOKE.harnessCompact, { sessionId, ...(instructions ? { instructions } : {}) }),
    abortCompaction: (sessionId) => invoke(IPC_INVOKE.harnessAbortCompaction, { sessionId }),
    setAutoCompaction: (sessionId, enabled) =>
      invoke(IPC_INVOKE.harnessSetAutoCompaction, { sessionId, enabled }),
    steer: (sessionId, message) => invoke(IPC_INVOKE.harnessSteer, { sessionId, message }),
    followUp: (sessionId, message) => invoke(IPC_INVOKE.harnessFollowUp, { sessionId, message }),
    fork: (sessionId, entryId) => invoke(IPC_INVOKE.harnessFork, { sessionId, entryId }),
    navigateTree: (sessionId, entryId) =>
      invoke(IPC_INVOKE.harnessNavigateTree, { sessionId, entryId }),
    session: (sessionId) => invoke(IPC_INVOKE.harnessGetSession, { sessionId }),
    stats: (sessionId) => invoke(IPC_INVOKE.harnessGetStats, { sessionId }),
    timeline: (sessionId) => invoke(IPC_INVOKE.harnessGetTimeline, { sessionId }),
    // Harness Control Plane
    listRuns: (sessionId, scope) =>
      invoke(IPC_INVOKE.harnessListRuns, { sessionId, ...(scope ? { scope } : {}) }),
    getRun: (sessionId, runId) => invoke(IPC_INVOKE.harnessGetRun, { sessionId, runId }),
    getRunDetail: (sessionId, runId) =>
      invoke(IPC_INVOKE.harnessGetRunDetail, { sessionId, runId }),
    getRunTree: (sessionId) => invoke(IPC_INVOKE.harnessGetRunTree, { sessionId }),
    compareRuns: (sessionId, runIdA, runIdB) =>
      invoke(IPC_INVOKE.harnessCompareRuns, { sessionId, runIdA, runIdB }),
    forkRun: (sessionId, runId, options) =>
      invoke(IPC_INVOKE.harnessForkRun, {
        sessionId,
        runId,
        ...(options?.mode ? { mode: options.mode } : {}),
        ...(options?.fromEventId ? { fromEventId: options.fromEventId } : {}),
        ...(options?.fromCheckpointId ? { fromCheckpointId: options.fromCheckpointId } : {}),
        ...(options?.message ? { message: options.message } : {})
      }),
    getBaseline: (sessionId) => invoke(IPC_INVOKE.harnessGetBaseline, { sessionId }),
    setBaseline: (sessionId, runId) => invoke(IPC_INVOKE.harnessSetBaseline, { sessionId, runId }),
    getProjectStats: (sessionId, range) =>
      invoke(IPC_INVOKE.harnessGetProjectStats, {
        sessionId,
        ...(range ? { range } : {})
      }),
    exportRun: (sessionId, runId, format) =>
      invoke(IPC_INVOKE.harnessExportRun, { sessionId, runId, format }),
    exportDebugBundle: (sessionId, runId) =>
      invoke(IPC_INVOKE.harnessExportDebugBundle, {
        sessionId,
        ...(runId ? { runId } : {})
      }),
    fileUndoStatus: (sessionId, runId) =>
      invoke(IPC_INVOKE.harnessFileUndoStatus, { sessionId, runId }),
    undoRunFiles: (sessionId, runId) =>
      invoke(IPC_INVOKE.harnessUndoRunFiles, { sessionId, runId }),
    listArtifacts: (sessionId, runId) =>
      invoke(IPC_INVOKE.harnessListArtifacts, {
        sessionId,
        ...(runId ? { runId } : {})
      }),
    getStoreSettings: () => invoke(IPC_INVOKE.harnessGetStoreSettings, undefined),
    updateStoreSettings: (settings) => invoke(IPC_INVOKE.harnessUpdateStoreSettings, settings),
    getPolicy: () => invoke(IPC_INVOKE.harnessGetPolicy, undefined),
    setPolicy: (config) => invoke(IPC_INVOKE.harnessSetPolicy, { config }),
    listCheckpoints: (sessionId) => invoke(IPC_INVOKE.harnessListCheckpoints, { sessionId }),
    createCheckpoint: (sessionId, includeGit) =>
      invoke(IPC_INVOKE.harnessCreateCheckpoint, { sessionId, includeGit }),
    resumeCheckpoint: (checkpointId, message) =>
      invoke(IPC_INVOKE.harnessResumeCheckpoint, { checkpointId, ...(message ? { message } : {}) }),
    forkCheckpoint: (checkpointId) => invoke(IPC_INVOKE.harnessForkCheckpoint, { checkpointId }),
    retryLastRun: (sessionId) => invoke(IPC_INVOKE.harnessRetryLastRun, { sessionId }),
    evaluateRun: (sessionId, runId) => invoke(IPC_INVOKE.harnessEvaluateRun, { sessionId, runId }),
    listEvaluations: (sessionId) => invoke(IPC_INVOKE.harnessListEvaluations, { sessionId })
  },
  orchestration: {
    list: () => invoke(IPC_INVOKE.orchestrationList, undefined),
    get: (orchestrationId) => invoke(IPC_INVOKE.orchestrationGet, { orchestrationId }),
    create: (input) => invoke(IPC_INVOKE.orchestrationCreate, input),
    delete: (orchestrationId) => invoke(IPC_INVOKE.orchestrationDelete, { orchestrationId }),
    start: (orchestrationId) => invoke(IPC_INVOKE.orchestrationStart, { orchestrationId }),
    pause: (orchestrationId, reason) =>
      invoke(IPC_INVOKE.orchestrationPause, {
        orchestrationId,
        ...(reason ? { reason } : {})
      }),
    resume: (orchestrationId) => invoke(IPC_INVOKE.orchestrationResume, { orchestrationId }),
    abort: (orchestrationId) => invoke(IPC_INVOKE.orchestrationAbort, { orchestrationId }),
    snapshot: (orchestrationId) => invoke(IPC_INVOKE.orchestrationSnapshot, { orchestrationId }),
    listTemplates: () => invoke(IPC_INVOKE.orchestrationListTemplates, undefined),
    saveTemplate: (template) => invoke(IPC_INVOKE.orchestrationSaveTemplate, template),
    deleteTemplate: (templateId) => invoke(IPC_INVOKE.orchestrationDeleteTemplate, { templateId }),
    listTeams: () => invoke(IPC_INVOKE.orchestrationListTeams, undefined),
    saveTeam: (team) => invoke(IPC_INVOKE.orchestrationSaveTeam, team),
    deleteTeam: (teamId) => invoke(IPC_INVOKE.orchestrationDeleteTeam, { teamId }),
    listAgents: (orchestrationId) =>
      invoke(IPC_INVOKE.orchestrationListAgents, orchestrationId ? { orchestrationId } : undefined),
    addAgent: (input) => invoke(IPC_INVOKE.orchestrationAddAgent, input),
    updateAgent: (input) => invoke(IPC_INVOKE.orchestrationUpdateAgent, input),
    deleteAgent: (agentId) => invoke(IPC_INVOKE.orchestrationDeleteAgent, { agentId }),
    setAgentBudget: (agentId, budget) =>
      invoke(IPC_INVOKE.orchestrationSetAgentBudget, { agentId, budget }),
    listTasks: (orchestrationId) =>
      invoke(IPC_INVOKE.orchestrationListTasks, orchestrationId ? { orchestrationId } : undefined),
    createTask: (input) => invoke(IPC_INVOKE.orchestrationCreateTask, input),
    updateTask: (input) => invoke(IPC_INVOKE.orchestrationUpdateTask, input),
    deleteTask: (taskId) => invoke(IPC_INVOKE.orchestrationDeleteTask, { taskId }),
    retryTask: (taskId, agentId) =>
      invoke(IPC_INVOKE.orchestrationRetryTask, {
        taskId,
        ...(agentId ? { agentId } : {})
      }),
    skipTask: (taskId) => invoke(IPC_INVOKE.orchestrationSkipTask, { taskId }),
    reassignTask: (taskId, agentId) =>
      invoke(IPC_INVOKE.orchestrationReassignTask, { taskId, agentId }),
    listHandoffs: (orchestrationId) =>
      invoke(
        IPC_INVOKE.orchestrationListHandoffs,
        orchestrationId ? { orchestrationId } : undefined
      )
  },
  files: {
    list: (directory) => invoke(IPC_INVOKE.filesList, directory),
    resolve: (path) => invoke(IPC_INVOKE.filesResolve, path),
    read: (path) => invoke(IPC_INVOKE.filesRead, path),
    write: (path, text, expectedRevision, overwrite) =>
      invoke(IPC_INVOKE.filesWrite, { path, text, expectedRevision, overwrite }),
    upload: (directory, fileName, dataBase64, overwrite) =>
      invoke(IPC_INVOKE.filesUpload, { directory, fileName, dataBase64, overwrite })
  },
  git: {
    status: (cwd) => invoke(IPC_INVOKE.gitStatus, cwd),
    statusMany: (cwds) => invoke(IPC_INVOKE.gitStatusMany, { cwds }),
    diff: (cwd, filePath) => invoke(IPC_INVOKE.gitDiff, { cwd, filePath }),
    stage: (cwd, filePaths) => invoke(IPC_INVOKE.gitStage, { cwd, filePaths }),
    unstage: (cwd, filePaths) => invoke(IPC_INVOKE.gitUnstage, { cwd, filePaths }),
    generateCommitMessage: (cwd, draft, model) =>
      invoke(IPC_INVOKE.gitGenerateCommitMessage, { cwd, draft, model }),
    commit: (cwd, message) => invoke(IPC_INVOKE.gitCommit, { cwd, message }),
    history: (cwd, limit) => invoke(IPC_INVOKE.gitHistory, { cwd, limit }),
    overview: (cwd) => invoke(IPC_INVOKE.gitOverview, { cwd }),
    commitDetails: (cwd, hash) => invoke(IPC_INVOKE.gitCommitDetails, { cwd, hash }),
    commitDiff: (cwd, hash, filePath) => invoke(IPC_INVOKE.gitCommitDiff, { cwd, hash, filePath }),
    action: (input) => invoke(IPC_INVOKE.gitAction, input),
    fileHistory: (cwd, filePath, limit) =>
      invoke(IPC_INVOKE.gitFileHistory, { cwd, filePath, limit }),
    branchContextMenu: (input) => invoke(IPC_INVOKE.gitBranchContextMenu, input)
  },
  worktrees: {
    list: (cwd) => invoke(IPC_INVOKE.worktreeList, cwd),
    create: (cwd, branch) => invoke(IPC_INVOKE.worktreeCreate, { cwd, branch }),
    remove: (cwd, worktreePath, force) =>
      invoke(IPC_INVOKE.worktreeRemove, { cwd, worktreePath, force })
  },
  agentAura: {
    setActive: (input) => invoke(IPC_INVOKE.agentAuraSetActive, input)
  },
  on(event, listener) {
    const ipcListener = listener as IpcEventListener
    if (event === 'config-changed') return onEvent(IPC_EVENT.configChanged, ipcListener)
    if (event === 'ui-command') return onEvent(IPC_EVENT.uiCommand, listener as IpcEventListener)
    if (event === 'pi-environment-changed')
      return onEvent(IPC_EVENT.piEnvironmentChanged, ipcListener)
    if (event === 'environment-install-task')
      return onEvent(IPC_EVENT.environmentInstallTask, ipcListener)
    if (event === 'notification') return onEvent(IPC_EVENT.notification, ipcListener)
    if (event === 'agent-event') return onEvent(IPC_EVENT.agentEvent, ipcListener)
    if (event === 'agent-permission') return onEvent(IPC_EVENT.agentPermission, ipcListener)
    if (event === 'agent-running') return onEvent(IPC_EVENT.agentRunning, ipcListener)
    if (event === 'sessions-changed') return onEvent(IPC_EVENT.sessionsChanged, ipcListener)
    if (event === 'harness-event') return onEvent(IPC_EVENT.harnessEvent, ipcListener)
    if (event === 'updater-state') return onEvent(IPC_EVENT.updaterState, ipcListener)
    if (event === 'capability-progress') return onEvent(IPC_EVENT.capabilityProgress, ipcListener)
    if (event === 'market-progress') return onEvent(IPC_EVENT.marketProgress, ipcListener)
    if (event === 'workspace-changed') return onEvent(IPC_EVENT.workspaceChanged, ipcListener)
    if (event === 'architecture-selected')
      return onEvent(IPC_EVENT.architectureSelected, ipcListener)
    if (event === 'architecture-control') return onEvent(IPC_EVENT.architectureControl, ipcListener)
    return () => {}
  }
}

contextBridge.exposeInMainWorld(API_NAMESPACE, api)
