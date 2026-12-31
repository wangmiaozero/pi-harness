import type { ToolSelectionOptions } from '../../../resources/desktop-extension/tool-selection.mjs'
import { FREE_PROVIDER_KEY } from '@shared/providers/free-models'
import type { FreeModelService } from '../services/free-models/free-model-service'
import { CHATGPT_PROVIDER_PREFIX } from '@shared/providers/account-management'
import type { ChatGptAccounts } from '../services/chatgpt-accounts'
import { ChatGptResponsesBridge } from './chatgpt-responses-bridge'
import { readManagedProviderKeys } from '../pi/managed-provider-keys'
import { compactionDefaults } from './compaction-defaults'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import type {
  AgentEvent,
  AgentStateSnapshot,
  StartAgentSessionInput
} from '@shared/types/workspace'
import type {
  HarnessForkResult,
  HarnessCapabilities,
  HarnessEvent,
  HarnessSessionInfo,
  HarnessStats,
  HarnessTool
} from '@shared/types/harness'
import { IPC_EVENT } from '@shared/ipc/channels'
import { getToolNamesForPreset } from '@shared/workspace/tool-presets'
import {
  isPermissionMode,
  normalizePermissionMode,
  type PermissionMode
} from '@shared/workspace/permission-mode'
import {
  toIpcAgentEvent,
  isRunningStateEvent,
  hasAssistantSnapshot
} from '@shared/workspace/agent-event-wire'
import { validateAgentImages } from '@shared/workspace/image-attachments'
import { DEFAULT_NO_PROGRESS_TIMEOUT_MS } from '@shared/workspace/no-progress-timeout'
import { runtimeEventError } from '@shared/workspace/runtime-error'
import {
  isChatSlashCommandName,
  normalizeNativeSlashCommands
} from '@shared/workspace/slash-command'
import type { HarnessAdapter, HarnessPromptOptions } from '../harness/harness-types'
import { mapHarnessState } from '../harness/harness-state'
import { mapAgentEvent } from '../harness/harness-events'
import type { SessionService } from '../sessions/session-service'
import { queuePreview, SESSION_REFERENCE_TOOL, SessionReferenceAccess } from './session-reference-tool'
import type { RuntimeManager } from '../runtime/runtime-manager'
import { AgentError } from '../services/errors'
import { extractToolPath } from '../workspace/workspace-tool-guard'
import { PiRpcClient } from './pi-rpc-client'
import { DesktopBridge } from './desktop-bridge'
import { ASK_USER } from '@shared/schemas/ask-user'
import { AgentEventBatcher } from './agent-event-batcher'
import { persistExternalImageResult, type AgentRuntimeService } from './agent-runtime-service'
import { loadPiCodingAgent } from './pi-sdk'
import { assertMcpNodeExecution } from '../runtime/node-execution-guard'
import { smartCompactionGate } from './smart-compaction-gate'
import { stopUserLocalModel, userLocalModelBaseUrl } from './ollama-runner'

interface DesktopSnapshot {
  tools: HarnessTool[]
  contextUsage: AgentStateSnapshot['contextUsage']
  reserveTokens?: number
  contextWindow?: number | null
  idle: boolean
  entries: Array<{
    id: string
    parentId: string | null
    type: string
    timestamp?: string
    message?: { role?: string }
  }>
  branch: Array<{ id: string }>
  leafId: string | null
  sessionFile?: string
  sessionId: string
  sessionName?: string
}

const DEFAULT_RESERVE_TOKENS = 16_384
/** Progress is what Pi itself produces while working; queue churn is not progress. */
const PI_PROGRESS_EVENTS = new Set([
  'message_update',
  'tool_execution_start',
  'tool_execution_update',
  'tool_execution_end'
])
const NO_PROGRESS_ERROR = 'Pi stopped making progress; resume this session to continue'
interface LiveSession {
  id: string
  cwd: string
  client: PiRpcClient
  bridge: DesktopBridge
  toolSelection?: { toolNames: string[]; options: ToolSelectionOptions }
  busy: boolean
  error: string | null
  stopping: boolean
  revision: number
  admission: Promise<void>
  controller: AbortController
  references: SessionReferenceAccess
  lastSnapshotAt: number
  idleTimer: ReturnType<typeof setTimeout> | null
  noProgressTimer: ReturnType<typeof setTimeout> | null
  queue: { steering: string[]; followUp: string[] }
  slashCommand?: { name: string; error?: string }
  commandName: string
  /** Loopback model server for this session, excluding the in-app gateway proxy. */
  localModelBaseUrl: string | null
  /** Undefined keeps the legacy fail-closed containment for unspecified modes. */
  permissionMode: PermissionMode | undefined
  pendingPermissions: Map<string, (approved: boolean) => void>
  questions: Map<string, AbortController>
}

/** Pi's own standalone process is the agent runtime; this adapter only translates desktop operations. */
export class PiRpcRuntime implements HarnessAdapter {
  private readonly live = new Map<string, LiveSession>()
  private readonly starts = new Map<string, Promise<{ sessionId: string; cwd: string }>>()
  private readonly listeners = new Map<string, Set<(event: HarnessEvent) => void>>()
  private readonly permissionListeners = new Set<(toolName: string) => void>()
  private readonly agentEventListeners = new Set<(event: AgentEvent) => void>()
  private window: () => BrowserWindow | null = () => null
  private closing = false
  private maintenance = false
  private readonly chatGptBridge?: ChatGptResponsesBridge
  private readonly commands = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >()
  private readonly batcher = new AgentEventBatcher((batch) => {
    const win = this.window()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send(IPC_EVENT.agentEvent, batch)
  })
  constructor(
    private readonly sessions: SessionService,
    private readonly runtimes: RuntimeManager,
    private readonly options: {
      extensionPath: string
      configDir: () => string
      /** Lazy so a changed setting applies to the next timer without a restart. */
      noProgressTimeoutMs?: () => number
      chatGpt?: Pick<ChatGptAccounts, 'list' | 'hasSelectableModel' | 'fetchResponses'>
      freeModels?: FreeModelService
      workspace?: ConstructorParameters<typeof AgentRuntimeService>[1]
    }
  ) {
    if (options.chatGpt || options.workspace?.providerNetwork)
      this.chatGptBridge = new ChatGptResponsesBridge(
        options.chatGpt,
        options.workspace?.providerNetwork?.fetch
      )
  }
  attachWindow(getWindow: () => BrowserWindow | null): void {
    this.window = getWindow
  }

  /** Observe permission requests (e.g. desktop pet "waiting for user" state). */
  onPermissionRequest(listener: (toolName: string) => void): () => void {
    this.permissionListeners.add(listener)
    return () => {
      this.permissionListeners.delete(listener)
    }
  }

  /** Observe wire-format agent events (e.g. desktop pet state reactions). */
  onAgentEvent(listener: (event: AgentEvent) => void): () => void {
    this.agentEventListeners.add(listener)
    return () => {
      this.agentEventListeners.delete(listener)
    }
  }
  diagnostics(): { implementation: 'pi'; sdkLoaded: boolean } {
    return { implementation: 'pi', sdkLoaded: false }
  }
  listRunning(): string[] {
    return [...this.live.values()].filter((s) => s.busy).map((s) => s.id)
  }
  isBusy(): boolean {
    return this.starts.size > 0 || this.listRunning().length > 0
  }
  async stopIdle(): Promise<void> {
    this.maintenance = true
    try {
      if (this.isBusy()) throw new AgentError('Pi sessions are busy')
      await Promise.all([...this.live.keys()].map((id) => this.stopSession(id)))
    } finally {
      this.maintenance = false
    }
  }
  subscribe(id: string, listener: (event: HarnessEvent) => void): () => void {
    const set = this.listeners.get(id) ?? new Set()
    set.add(listener)
    this.listeners.set(id, set)
    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(id)
    }
  }
  async startSession(input: StartAgentSessionInput): Promise<{ sessionId: string; cwd: string }> {
    if (this.closing || this.maintenance || this.runtimes.isChanging())
      throw new AgentError('Pi runtime is unavailable during shutdown or maintenance')
    if (input.sessionId) {
      const existing = this.live.get(input.sessionId)
      if (existing) {
        if (input.permissionMode)
          await this.setPermissionMode(existing.id, normalizePermissionMode(input.permissionMode))
        await this.applyStartupTools(existing, input)
        return { sessionId: existing.id, cwd: existing.cwd }
      }
      const pending = this.starts.get(input.sessionId)
      if (pending) {
        const started = await pending
        const live = this.live.get(started.sessionId)
        if (live) await this.applyStartupTools(live, input)
        return started
      }
    }
    const key = input.sessionId ?? randomUUID()
    const promise = this.construct(input, key)
    this.starts.set(key, promise)
    try {
      return await promise
    } finally {
      this.starts.delete(key)
    }
  }
  private async construct(
    input: StartAgentSessionInput,
    id: string
  ): Promise<{ sessionId: string; cwd: string }> {
    const agentDir = this.options.configDir()
    const pi = await this.runtimes.resolve('pi')
    if (!pi.valid || !pi.executablePath) throw new AgentError(pi.diagnosticMessages.join('; '))
    let cwd = input.cwd
    let file: string | null = null
    let intended = input.provider ? { provider: input.provider, modelId: input.modelId } : null
    if (input.sessionId) {
      file = await this.sessions.resolvePath(input.sessionId)
      if (!file) throw new AgentError('Session not found')
      const detail = await this.sessions.get(input.sessionId)
      cwd = detail.info?.cwd ?? cwd
      intended ??= detail.context?.model ?? null
      if (!cwd) {
        const handle = await fs.open(file, 'r')
        try {
          const buffer = Buffer.alloc(16_384)
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
          cwd = JSON.parse(buffer.toString('utf8', 0, bytesRead).split('\n')[0]).cwd
        } finally {
          await handle.close()
        }
      }
    }
    if (!intended) {
      try {
        const settings = JSON.parse(await fs.readFile(path.join(agentDir, 'settings.json'), 'utf8'))
        intended = { provider: settings.defaultProvider, modelId: settings.defaultModel }
      } catch {
        /* Pi handles missing or malformed native settings. */
      }
    }
    const chatGptSelected =
      typeof intended?.provider === 'string' &&
      intended.provider.startsWith(CHATGPT_PROVIDER_PREFIX)
    if (
      chatGptSelected &&
      (!intended?.modelId ||
        !(await this.options.chatGpt?.hasSelectableModel(intended.provider, intended.modelId)))
    )
      throw new AgentError('ChatGPT model is unavailable. Select another model to continue.')
    const freeSelected = intended?.provider === FREE_PROVIDER_KEY
    if (freeSelected && !file) await this.options.freeModels?.assertSelectable(intended?.modelId)
    if (!cwd) throw new AgentError('A workspace is required')
    await this.options.workspace?.prepareSession?.(id, cwd)
    await assertMcpNodeExecution(this.runtimes, agentDir, cwd)
    const managedKeys = await readManagedProviderKeys(agentDir)
    if (managedKeys.some(({ provider, apiKey }) => provider === intended?.provider && !apiKey))
      throw new AgentError('The saved API key is unavailable for the selected provider')
    const fresh: { id: string; file?: string } | undefined = !input.sessionId && file === null ? { id } : undefined
    const references = new SessionReferenceAccess(
      this.sessions,
      () => live?.id ?? id,
      cwd,
      async () =>
        ((await live.bridge.request('tools')) as HarnessTool[]).some(
          (tool) => tool.name === SESSION_REFERENCE_TOOL && tool.active
        ),
      (id) => this.getSessionLeaf(id),
      fresh
    )
    const tools = [
      ...((await this.options.workspace?.customTools?.(cwd, id)) ?? []),
      references.tool()
    ]
    const toolMap = new Map<string, ToolDefinition>(tools.map((tool) => [tool.name, tool]))
    let ready!: () => void
    const bridgeReady = new Promise<void>((resolve) => {
      ready = resolve
    })
    const client = new PiRpcClient()
    let live!: LiveSession
    type ProviderSlot = { controller: AbortController; release?: () => void | Promise<void> }
    const providerSlots = new Map<string, ProviderSlot>()
    const releaseProviderSlots = () => {
      for (const slot of providerSlots.values()) {
        slot.controller.abort()
        void slot.release?.()
      }
      providerSlots.clear()
    }
    const bridge = new DesktopBridge(async (method, params) => {
      if (method === 'user_delivery') {
        references.delivered({ role: 'user', content: params.suffix })
        return null
      }
      if (method === 'summary_defaults') return compactionDefaults(params)
      if (
        method === 'provider_settings' &&
        typeof params.provider === 'string' &&
        typeof params.baseUrl === 'string'
      )
        return this.options.workspace?.providerSettings?.(params.provider, params.baseUrl)
      if (method === 'provider_list') return this.options.workspace?.providerNetwork?.list() ?? []
      if (
        method === 'provider_acquire' &&
        typeof params.id === 'string' &&
        typeof params.provider === 'string' &&
        typeof params.baseUrl === 'string'
      ) {
        const { id, provider, baseUrl } = params
        if (providerSlots.has(id)) throw new AgentError('Provider slot already requested')
        const slot: ProviderSlot = { controller: new AbortController() }
        providerSlots.set(id, slot)
        try {
          slot.release = await this.options.workspace?.providerNetwork?.acquire(
            provider,
            baseUrl,
            slot.controller.signal
          )
          if (slot.controller.signal.aborted) await slot.release?.()
          return null
        } catch (error) {
          providerSlots.delete(id)
          throw error
        }
      }
      if (method === 'provider_release' && typeof params.id === 'string') {
        const slot = providerSlots.get(params.id)
        providerSlots.delete(params.id)
        slot?.controller.abort()
        await slot?.release?.()
        return null
      }
      if (method === 'free_models')
        return (
          this.options.freeModels?.registration(
            freeSelected && file ? intended?.modelId : undefined
          ) ?? null
        )
      if (method === 'chatgpt_accounts') return this.options.chatGpt?.list() ?? []
      if (method === 'managed_provider_keys') return managedKeys
      if (method === 'chatgpt_transport') return this.chatGptBridge?.start() ?? null
      if (
        method === 'provider_google_base' &&
        typeof params.provider === 'string' &&
        typeof params.baseUrl === 'string'
      ) {
        const settings = await this.options.workspace?.providerSettings?.(
          params.provider,
          params.baseUrl
        )
        if (!settings || !this.chatGptBridge) throw new AgentError('Provider proxy is unavailable')
        return this.chatGptBridge.googleBaseUrl(params.provider, params.baseUrl)
      }
      if (method === 'ready') {
        if (live && typeof params.sessionId === 'string' && params.sessionId !== live.id) {
          const oldId = live.id
          live.revision++
          references.clear()
          live.id = params.sessionId
          live.toolSelection = undefined
          this.live.delete(oldId)
          this.live.set(live.id, live)
          await this.options.workspace?.prepareSession?.(live.id, live.cwd)
        }
        ready()
        return live?.toolSelection
      }
      if (method === 'tools')
        return tools.map(
          ({ name, description, label, parameters, promptSnippet, promptGuidelines }) => ({
            name,
            description,
            label,
            parameters,
            promptSnippet,
            promptGuidelines
          })
        )
      if (method === 'context')
        return {
          prompt: this.options.workspace?.getPrompt?.(live?.id ?? id),
          architectureHint: await this.options.workspace?.architectureHint?.(cwd!)
        }
      if (method === 'guard') {
        const name = String(params.name ?? '')
        if (name === 'write' || name === 'edit') {
          const target = extractToolPath(params.input)
          if (target)
            await this.options.workspace?.assertWritable?.(
              target,
              live?.id ?? id,
              live?.permissionMode,
              live?.controller.signal
            )
        }
        await this.options.workspace?.assertToolAllowed?.(
          name,
          params.input,
          live?.id ?? id,
          live?.controller.signal,
          live?.permissionMode
        )
        return null
      }
      if (method === 'cancel_question') {
        live.questions.get(String(params.id))?.abort()
        return null
      }
      if (method === 'execute') {
        const currentTools =
          live && live.id !== id
            ? await this.options.workspace?.customTools?.(live.cwd, live.id)
            : undefined
        const tool =
          currentTools?.find((tool) => tool.name === String(params.name)) ??
          toolMap.get(String(params.name))
        if (!tool) throw new AgentError('Unknown desktop tool')
        live.controller.signal.throwIfAborted()
        if (tool.name === ASK_USER) {
          const callId = params.id
          if (!live.busy || typeof callId !== 'string' || live.questions.has(callId))
            throw new AgentError('Invalid question call')
          const controller = new AbortController()
          live.questions.set(callId, controller)
          this.clearNoProgress(live)
          try {
            const signal = AbortSignal.any([controller.signal, live.controller.signal])
            return await tool.execute(callId, params.input as never, signal, undefined, undefined as never)
          } finally {
            live.questions.delete(callId)
            if (!live.stopping && this.live.get(live.id) === live) this.armNoProgress(live)
          }
        }
        return tool.execute(
          String(params.id),
          params.input as never,
          live.controller.signal,
          undefined,
          undefined as never
        )
      }
      if (method === 'command_result') {
        const pending = this.commands.get(String(params.id))
        if (pending) {
          this.commands.delete(String(params.id))
          if (params.error) pending.reject(new AgentError(String(params.error)))
          else pending.resolve(params.data)
        }
        return null
      }
      if (method === 'permission_request') {
        if (!live) return false
        const toolName = String(params.name ?? 'unknown')
        const requestId = randomUUID()
        for (const listener of this.permissionListeners) {
          try {
            listener(toolName)
          } catch {
            // Listener failures must never break the permission flow.
          }
        }
        this.window()?.webContents.send(IPC_EVENT.agentPermission, {
          requestId,
          sessionId: live.id,
          toolName,
          summary: summarizeToolInput(toolName, params.input)
        })
        return new Promise<boolean>((resolve) => {
          live.pendingPermissions.set(requestId, resolve)
          // Waiting on the user is not a hang; pause the no-progress watchdog.
          this.clearNoProgress(live)
        })
      }
      throw new AgentError('Unsupported desktop bridge request')
    }, () => {
      for (const question of live?.questions.values() ?? []) question.abort('interrupted')
    })
    let env: NodeJS.ProcessEnv = {
      ...(await this.runtimes.environment('pi')),
      PI_CODING_AGENT_DIR: agentDir
    }
    let executable = pi.executablePath
    const args = ['--mode', 'rpc', '--extension', this.options.extensionPath]
    if (file) args.push('--session', file, '--session-dir', path.dirname(file))
    else args.push('--session-id', id)
    if (chatGptSelected || freeSelected)
      args.push('--provider', intended!.provider, '--model', intended!.modelId!)
    else if (input.provider) args.push('--provider', input.provider)
    if (input.modelId && !chatGptSelected && !freeSelected) args.push('--model', input.modelId)
    if (input.thinkingLevel && input.thinkingLevel !== 'auto')
      args.push('--thinking', input.thinkingLevel)
    if (/\.[cm]?js$/i.test(executable)) {
      const node = await this.runtimes.resolve('node')
      if (!node.valid || !node.executablePath)
        throw new AgentError('The npm Pi entry requires the selected Node runtime')
      args.unshift(executable)
      executable = node.executablePath
    }
    try {
      env = { ...env, ...(await bridge.start(os.tmpdir())) }
      const localModelBaseUrl = await userLocalModelBaseUrl(agentDir, intended?.provider)
      live = {
        id,
        cwd,
        client,
        localModelBaseUrl,
        // An unspecified mode must not relax the workspace guards (fail-closed).
        permissionMode: isPermissionMode(input.permissionMode) ? input.permissionMode : undefined,
        pendingPermissions: new Map(),
        bridge,
        busy: false,
        error: null,
        stopping: false,
        revision: 0,
        admission: Promise.resolve(),
        controller: new AbortController(),
        references,
        questions: new Map(),
        lastSnapshotAt: 0,
        idleTimer: null,
        noProgressTimer: null,
        queue: { steering: [], followUp: [] },
        commandName: `desktop-${env.PI_HARNESS_DESKTOP_TOKEN!.slice(0, 12)}`
      }
      client.onEvent((event) => this.event(live, event))
      client.onExit(() => {
        releaseProviderSlots()
        if (this.live.get(live.id) === live) this.live.delete(live.id)
        if (!live.stopping)
          this.emit(live.id, {
            type: 'prompt_error',
            errorMessage: 'Pi process disconnected; resume this session to continue'
          })
        live.controller.abort('interrupted')
        live.revision++
        live.references.clear()
        if (live.idleTimer) clearTimeout(live.idleTimer)
        this.clearNoProgress(live)
        void bridge.close()
        this.broadcastRunning()
      })
      client.start(executable, args, cwd, env)
      const state = (await client.request({ type: 'get_state' })) as {
        sessionId: string
        sessionFile?: string
        model?: { provider: string; id: string }
      }
      if (
        (chatGptSelected || freeSelected) &&
        (state.model?.provider !== intended?.provider || state.model?.id !== intended?.modelId)
      )
        throw new AgentError(
          freeSelected
            ? 'Pi could not restore the free model.'
            : 'Pi could not select the ChatGPT model. Select another model to continue.'
        )
      let readyTimer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          bridgeReady,
          new Promise<never>((_, reject) => {
            readyTimer = setTimeout(
              () => reject(new AgentError('Desktop extension did not initialize')),
              15_000
            )
          })
        ])
      } finally {
        clearTimeout(readyTimer)
      }
      // Desktop conversations always retain Pi's automatic context management.
      await client.request({ type: 'set_auto_compaction', enabled: true })
      live.id = state.sessionId
      if (fresh) {
        fresh.id = state.sessionId
        fresh.file = state.sessionFile
      }
      if (state.sessionFile) this.sessions.cachePath(state.sessionId, state.sessionFile)
      if (this.closing) throw new AgentError('Pi runtime is shutting down')
      this.live.set(live.id, live)
      this.armIdle(live)
      await this.applyStartupTools(live, input, true)
      if (live.permissionMode && live.permissionMode !== 'auto')
        await bridge.request('set_permission_mode', { mode: live.permissionMode })
      if (input.message?.trim()) await this.prompt(live.id, input.message)
      return { sessionId: live.id, cwd }
    } catch (error) {
      releaseProviderSlots()
      if (live) {
        live.stopping = true
        this.live.delete(live.id)
      }
      await client.stop()
      await bridge.close()
      throw error
    }
  }
  private async require(id: string): Promise<LiveSession> {
    if (!this.live.has(id)) await this.startSession({ sessionId: id })
    const live = this.live.get(id)
    if (!live) throw new AgentError('Pi session is unavailable')
    return live
  }
  async prompt(id: string, message: string, options: HarnessPromptOptions = {}): Promise<unknown> {
    if (this.closing || this.maintenance || this.runtimes.isChanging())
      throw new AgentError('Wait for runtime maintenance to finish')
    const error = validateAgentImages(options.images)
    if (error) throw new AgentError(error.message, error.details)
    const live = this.live.get(id) ?? await this.require(id)
    const revision = live.revision
    const admitted = live.admission.then(() => {
      if (revision !== live.revision || live.stopping || this.live.get(id) !== live)
        throw new AgentError('Prompt cancelled before execution', { kind: 'aborted' })
      return this.admit(live, message, options)
    })
    live.admission = admitted.then(() => undefined, () => undefined)
    return admitted
  }

  private async admit(live: LiveSession, message: string, options: HarnessPromptOptions) {
    if (live.slashCommand) throw new AgentError('Wait for the command to finish')
    const wasBusy = live.busy
    if (wasBusy && options.streamingBehavior) {
      const revision = live.revision
      return live.references.queue(message, (text) => {
        if (!live.busy || live.revision !== revision || live.stopping || this.live.get(live.id) !== live)
          throw new AgentError('Agent stopped before delivery')
        return live.client.request({
          type: options.streamingBehavior === 'steer' ? 'steer' : 'follow_up',
          message: text,
          images: options.images
        })
      }, options.sessionReferenceIds)
    }
    if (options.sessionReferenceIds?.length && wasBusy)
      throw new AgentError('Finish the current request before referencing sessions')
    this.armIdle(live)
    live.busy = true
    if (!wasBusy) {
      live.error = null
      live.controller = new AbortController()
      this.armNoProgress(live)
    }
    this.broadcastRunning()
    let grant: Awaited<ReturnType<SessionReferenceAccess['prepare']>> = undefined
    try {
      const { signal } = live.controller
      const revision = live.revision
      const check = () => {
        if (signal.aborted || live.stopping || this.live.get(live.id) !== live || revision !== live.revision)
          throw new AgentError('Prompt cancelled before execution', { kind: 'aborted' })
      }
      await this.ensureSmartCompaction(live)
      check()
      grant = await live.references.prepare(
        options.sessionReferenceIds,
        wasBusy,
        undefined,
        message
      )
      check()
      const result = await live.client.request({
        type: 'prompt',
        message: grant?.message ?? message,
        images: options.images
      })
      if ((result as { disposition?: string })?.disposition === 'handled') {
        const snapshot = (await live.bridge.request('snapshot')) as DesktopSnapshot
        live.busy = !snapshot.idle
        if (!live.busy) {
          grant?.release()
          this.clearNoProgress(live)
          this.emit(live.id, { type: 'prompt_done', success: true })
        }
        this.broadcastRunning()
      }
      return result
    } catch (error) {
      grant?.release()
      if (!live.controller.signal.aborted || !wasBusy) live.busy = wasBusy
      if (live.busy) this.armNoProgress(live)
      else this.clearNoProgress(live)
      this.broadcastRunning()
      throw error
    }
  }
  async abort(id: string): Promise<void> {
    const live = this.live.get(id)
    if (!live) return
    const localModelBaseUrl = live.localModelBaseUrl
    live.revision++
    live.references.clear()
    live.controller.abort()
    const aborted = live.client.request({ type: 'abort' })
    if (localModelBaseUrl) await stopUserLocalModel(localModelBaseUrl).catch(() => undefined)
    await aborted
  }
  async stopSession(id: string): Promise<void> {
    const live = this.live.get(id)
    if (!live) return
    live.stopping = true
    if (live.idleTimer) clearTimeout(live.idleTimer)
    this.clearNoProgress(live)
    live.revision++
    live.references.clear()
    live.controller.abort()
    try {
      await live.client.request({ type: 'abort' }, 5000).catch(() => undefined)
      await live.client.stop()
    } finally {
      smartCompactionGate.forget(id)
      this.live.delete(id)
      await live.bridge.close()
      this.broadcastRunning()
    }
  }
  async shutdownAll(): Promise<void> {
    this.closing = true
    await Promise.allSettled([...this.starts.values()])
    await Promise.all([...this.live.keys()].map((id) => this.stopSession(id)))
    await this.chatGptBridge?.close()
    this.batcher.flush()
    this.batcher.dispose()
  }
  async steer(id: string, message: string, images?: unknown): Promise<void> {
    await this.executeAgentCommand(id, { type: 'steer', message, images })
  }
  async followUp(id: string, message: string, images?: unknown): Promise<void> {
    await this.executeAgentCommand(id, { type: 'follow_up', message, images })
  }
  async getAgentState(id: string): Promise<AgentStateSnapshot | null> {
    const live = this.live.get(id)
    if (!live) return null
    const [raw, desktop] = await Promise.all([
      live.client.request({ type: 'get_state' }),
      live.bridge.request('snapshot')
    ])
    const state = raw as {
      sessionId: string
      sessionFile?: string
      isStreaming: boolean
      isCompacting: boolean
      model?: { id: string; provider: string }
      thinkingLevel: string
      autoCompactionEnabled: boolean
      pendingMessageCount: number
    }
    const extra = desktop as DesktopSnapshot
    const compacting = state.isCompacting || smartCompactionGate.isRunning(id)
    const usage =
      extra.contextUsage ??
      (typeof extra.contextWindow === 'number'
        ? { tokens: null, contextWindow: extra.contextWindow, percent: null }
        : null)
    return {
      sessionId: state.sessionId,
      sessionFile: state.sessionFile ?? '',
      status: compacting ? 'compacting' : live.busy || !extra.idle ? 'running' : 'idle',
      isStreaming: state.isStreaming,
      isPromptRunning: live.busy,
      isBashRunning: false,
      isCompacting: compacting,
      model: state.model ? { id: state.model.id, provider: state.model.provider } : undefined,
      thinkingLevel: state.thinkingLevel,
      autoCompactionEnabled: state.autoCompactionEnabled,
      contextUsage: usage,
      compaction: smartCompactionGate.status(id, {
        usage: usage ? { tokens: usage.tokens, contextWindow: usage.contextWindow } : null,
        autoEnabled: state.autoCompactionEnabled,
        reserveTokens: extra.reserveTokens ?? DEFAULT_RESERVE_TOKENS
      }),
      pendingMessageCount: state.pendingMessageCount,
      queuedMessages: { steering: [...live.queue.steering], followUp: [...live.queue.followUp] }
    }
  }

  /** Compact using the live model's context window, then continue the user's prompt. */
  private async ensureSmartCompaction(live: LiveSession): Promise<void> {
    await smartCompactionGate.beforePrompt(live.id, {
      read: async () => {
        const [state, desktop] = await Promise.all([
          live.client.request({ type: 'get_state' }) as Promise<{
            autoCompactionEnabled?: boolean
            isCompacting?: boolean
          }>,
          live.bridge.request('snapshot') as Promise<DesktopSnapshot>
        ])
        const usage =
          desktop.contextUsage ??
          (typeof desktop.contextWindow === 'number'
            ? { tokens: null, contextWindow: desktop.contextWindow, percent: null }
            : null)
        return {
          usage: usage ? { tokens: usage.tokens, contextWindow: usage.contextWindow } : null,
          autoEnabled: state.autoCompactionEnabled !== false,
          reserveTokens: desktop.reserveTokens ?? DEFAULT_RESERVE_TOKENS,
          idle: desktop.idle && !state.isCompacting
        }
      },
      compact: () =>
        live.client.request({ type: 'compact' }, 300_000).catch((error) => {
          throw error instanceof Error ? error : new Error(String(error))
        }),
      emit: (event) => this.emit(live.id, event)
    })
  }
  async getState(id: string) {
    const snapshot = await this.getAgentState(id)
    if (!snapshot) return null
    const live = await this.require(id)
    const [tools, thinking, stats] = await Promise.all([
      this.getTools(id),
      live.client.request({ type: 'get_available_thinking_levels' }),
      this.getStats(id)
    ])
    return mapHarnessState(
      snapshot,
      await this.getCapabilities(id),
      tools,
      (thinking as { levels: string[] }).levels,
      stats
    )
  }
  async getCapabilities(id: string): Promise<HarnessCapabilities> {
    await this.require(id)
    return {
      prompt: true,
      abort: true,
      steering: true,
      followUp: true,
      compaction: true,
      abortCompaction: true,
      autoCompaction: true,
      autoRetry: true,
      thinkingLevel: true,
      tools: true,
      skills: true,
      extensions: true,
      sessionFork: true,
      sessionTree: true,
      modelSwitch: true,
      contextUsage: true,
      stats: true
    }
  }
  async getTools(id: string): Promise<HarnessTool[]> {
    return (await (await this.require(id)).bridge.request('tools')) as HarnessTool[]
  }

  private async applyStartupTools(
    live: LiveSession,
    input: StartAgentSessionInput,
    initial = false
  ) {
    if (input.customToolNames !== undefined) {
      await this.applyTools(live, input.customToolNames, { custom: true, restore: true })
    } else if (input.toolNames !== undefined) {
      await this.applyTools(live, input.toolNames, { preserveExtensionTools: true, initial: initial && input.toolNames.length === 0 })
    }
  }

  async setTools(
    id: string,
    toolNames: string[],
    options: ToolSelectionOptions = {}
  ): Promise<HarnessTool[] | void> {
    const live = options.custom ? this.live.get(id) : await this.require(id)
    if (!live) throw new AgentError('Pi session is unavailable')
    return this.applyTools(live, toolNames, options)
  }

  private async applyTools(
    live: LiveSession,
    toolNames: string[],
    options: ToolSelectionOptions
  ): Promise<HarnessTool[] | void> {
    if (live.stopping || this.live.get(live.id) !== live)
      throw new AgentError('Pi session is unavailable')
    if (live.busy) throw new AgentError('Wait for the current run to finish before changing tools')
    const applied = (await live.bridge.request('set_tools', { toolNames, ...options })) as {
      tools?: HarnessTool[]
      suspension: string[] | null
    }
    if (live.stopping || this.live.get(live.id) !== live)
      throw new AgentError('Pi session is unavailable')
    live.toolSelection = { toolNames, options: { ...options, suspension: applied.suspension } }
    return applied.tools
  }

  async setPermissionMode(id: string, mode: PermissionMode): Promise<void> {
    const live = await this.require(id)
    live.permissionMode = mode
    await live.bridge.request('set_permission_mode', { mode })
  }
  respondPermission(requestId: string, approved: boolean): boolean {
    for (const live of this.live.values()) {
      const resolve = live.pendingPermissions.get(requestId)
      if (!resolve) continue
      live.pendingPermissions.delete(requestId)
      resolve(approved)
      if (!live.pendingPermissions.size) this.armNoProgress(live)
      return true
    }
    return false
  }
  async setModel(id: string, provider: string, modelId: string): Promise<void> {
    await this.executeAgentCommand(id, { type: 'set_model', provider, modelId })
  }
  async setThinkingLevel(id: string, level: string): Promise<void> {
    const client = (await this.require(id)).client
    const { levels } = (await client.request({ type: 'get_available_thinking_levels' })) as {
      levels: string[]
    }
    if (levels.includes(level)) await client.request({ type: 'set_thinking_level', level })
  }
  async compact(id: string, instructions?: string): Promise<unknown> {
    const live = await this.require(id)
    const wasBusy = live.busy
    live.busy = true
    this.broadcastRunning()
    try {
      return await (
        await this.require(id)
      ).client.request({ type: 'compact', customInstructions: instructions }, 300_000)
    } catch (error) {
      const message = (error as Error).message
      if (message.includes('session too small'))
        return { cancelled: true, reason: 'session-too-small' }
      if (message.includes('Already compacted'))
        return { cancelled: true, reason: 'already-compacted' }
      throw error
    } finally {
      live.busy = wasBusy
      this.broadcastRunning()
    }
  }
  async abortCompaction(id: string): Promise<void> {
    await (await this.require(id)).bridge.request('abort_compaction')
  }
  async setAutoCompaction(id: string, enabled: boolean): Promise<void> {
    await this.executeAgentCommand(id, { type: 'set_auto_compaction', enabled })
  }
  async fork(id: string, entryId: string): Promise<HarnessForkResult> {
    const live = await this.require(id)
    const result = (await live.client.request({ type: 'fork', entryId })) as { cancelled: boolean }
    if (result.cancelled) return result
    const state = (await live.client.request({ type: 'get_state' })) as {
      sessionId: string
      sessionFile?: string
    }
    this.live.delete(id)
    live.revision++
    live.references.clear()
    live.id = state.sessionId
    this.live.set(live.id, live)
    this.sessions.invalidate()
    if (state.sessionFile) this.sessions.cachePath(live.id, state.sessionFile)
    return { cancelled: false, newSessionId: live.id }
  }
  async navigateTree(id: string, targetId: string): Promise<unknown> {
    const live = await this.require(id)
    const requestId = randomUUID()
    let timer: ReturnType<typeof setTimeout> | undefined
    const result = new Promise((resolve, reject) => {
      this.commands.set(requestId, { resolve, reject })
      timer = setTimeout(() => {
        this.commands.delete(requestId)
        reject(new AgentError('Session navigation timed out'))
      }, 30_000)
    })
    // Observe rejection even when the RPC command itself fails first.
    void result.catch(() => undefined)
    try {
      await live.client.request({
        type: 'prompt',
        message: `/${live.commandName} ${JSON.stringify({ method: 'navigate_tree', targetId, id: requestId })}`
      })
      return await result
    } finally {
      clearTimeout(timer)
      this.commands.delete(requestId)
    }
  }
  async getStats(id: string): Promise<HarnessStats> {
    const live = await this.require(id)
    const [raw, tools] = await Promise.all([
      live.client.request({ type: 'get_session_stats' }),
      this.getTools(id)
    ])
    return {
      ...(raw as HarnessStats),
      activeTools: tools.filter((tool) => tool.active).length,
      pendingMessages: 0
    }
  }
  async getSession(id: string): Promise<HarnessSessionInfo> {
    const raw = (await (await this.require(id)).bridge.request('snapshot')) as DesktopSnapshot
    const active = new Set(raw.branch.map((entry) => entry.id))
    return {
      sessionId: raw.sessionId,
      name: raw.sessionName,
      persisted: Boolean(raw.sessionFile),
      leafId: raw.leafId,
      entries: raw.entries.map((entry) => ({
        id: entry.id,
        type: entry.type,
        parentId: entry.parentId,
        role: entry.message?.role,
        timestamp: entry.timestamp,
        active: active.has(entry.id)
      }))
    }
  }
  getSessionCwd(id: string): string | undefined {
    return this.live.get(id)?.cwd
  }

  async getSessionLeaf(id: string): Promise<string | null | undefined> {
    const live = this.live.get(id)
    if (!live || live.stopping) return undefined
    const leaf = await live.bridge.request('session_leaf')
    return typeof leaf === 'string' || leaf === null ? leaf : undefined
  }
  async executeAgentCommand(id: string, command: Record<string, unknown>): Promise<unknown> {
    if (command.type === 'list_slash_commands') {
      const live = this.live.get(id)
      if (!live || live.stopping) return []
      const result = (await live.client.request({ type: 'get_commands' })) as { commands?: unknown }
      return normalizeNativeSlashCommands(result.commands)
    }
    if (command.type === 'run_slash_command')
      return this.runSlashCommand(id, String(command.name), String(command.args ?? ''))
    if (command.type === 'set_model' && !this.live.has(id))
      await this.startSession({
        sessionId: id,
        provider: String(command.provider),
        modelId: String(command.modelId)
      })
    const live = await this.require(id)
    switch (command.type) {
      case 'get_state':
        return this.getAgentState(id)
      case 'get_tools':
        return this.getTools(id)
      case 'set_tools':
        return this.setTools(id, command.toolNames as string[], {
          preserveExtensionTools: command.preserveExtensionTools !== false
        })
      case 'navigate_tree':
        return this.navigateTree(id, String(command.targetId))
      case 'abort_compaction':
        return this.abortCompaction(id)
      case 'fork':
        return this.fork(id, String(command.entryId))
      case 'set_thinking_level':
        return this.setThinkingLevel(id, String(command.level))
      case 'compact':
        return this.compact(id, command.customInstructions as string | undefined)
      case 'append_external_image_result': {
        if (live.busy)
          throw new AgentError('Finish the running task before saving generated images')
        // Pi's public read-only extension context cannot append a user message without
        // starting an agent turn. Use the existing native persistence helper while stopped.
        const file = (
          (await live.client.request({ type: 'get_state' })) as { sessionFile?: string }
        ).sessionFile
        await this.stopSession(id)
        const sdk = await loadPiCodingAgent()
        const manager =
          file && (await fs.stat(file).catch(() => null))
            ? sdk.SessionManager.open(file)
            : sdk.SessionManager.create(live.cwd, file ? path.dirname(file) : undefined, { id })
        const result = persistExternalImageResult(manager, command)
        this.sessions.invalidate()
        const saved = manager.getSessionFile()
        if (saved) this.sessions.cachePath(id, saved)
        await this.startSession({ sessionId: id, cwd: live.cwd })
        return result
      }
      case 'prompt':
        return this.prompt(id, String(command.message ?? ''), { images: command.images })
      case 'abort':
        return this.abort(id)
      case 'steer':
      case 'follow_up': {
        return this.prompt(id, String(command.message ?? ''), {
          images: command.images,
          streamingBehavior: command.type === 'steer' ? 'steer' : 'followUp'
        })
      }
      case 'set_model': {
        if (command.provider === FREE_PROVIDER_KEY) {
          await this.options.freeModels?.assertSelectable(String(command.modelId ?? ''))
          await live.bridge.request('free_models_sync')
        }
        if (String(command.provider ?? '').startsWith(CHATGPT_PROVIDER_PREFIX))
          await live.bridge.request('chatgpt_sync')
        const provider = String(command.provider ?? '')
        const result = await live.client.request({
          type: 'set_model',
          provider,
          modelId: String(command.modelId ?? '')
        })
        live.localModelBaseUrl = await userLocalModelBaseUrl(this.options.configDir(), provider)
        return result
      }
      case 'set_auto_compaction':
        return live.client.request({
          type: 'set_auto_compaction',
          enabled: command.enabled === true
        })
      case 'get_session_stats':
        return this.getStats(id)
      case 'set_session_name': {
        const name = String(command.name ?? '').trim()
        if (!name || name.length > 256) throw new AgentError('Invalid session name')
        const result = await live.client.request({ type: 'set_session_name', name })
        this.sessions.invalidate()
        return result
      }
      default:
        throw new AgentError(`Unsupported command: ${String(command.type)}`)
    }
  }
  defaultToolNames(): string[] {
    return getToolNamesForPreset('default')
  }

  private async runSlashCommand(id: string, name: string, args: string): Promise<void> {
    const live = this.live.get(id)
    if (!live || live.stopping || this.closing || this.maintenance || this.runtimes.isChanging())
      throw new AgentError('This Pi session is no longer available')
    if (!isChatSlashCommandName(name)) throw new AgentError('Invalid Pi extension command')
    if (live.busy || live.slashCommand) throw new AgentError('Wait for the current run to finish')
    const running: NonNullable<LiveSession['slashCommand']> = { name }
    live.slashCommand = running
    this.armIdle(live)
    let guardFinished = false
    try {
      const available = await live.bridge.request('begin_slash_command', { name })
      if (available !== true || live.busy || live.stopping || this.live.get(id) !== live)
        throw new AgentError('This Pi extension command is no longer available')
      const response = (await live.client.request({
        type: 'prompt',
        message: args ? `/${name} ${args}` : `/${name}`
      })) as { disposition?: string }
      const blocked = await live.bridge.request('finish_slash_command')
      guardFinished = true
      if (blocked || response.disposition !== 'handled')
        throw new AgentError('This Pi extension command is no longer available')
      if (running.error) throw new AgentError(running.error)
    } finally {
      if (!guardFinished) await live.bridge.request('finish_slash_command').catch(() => undefined)
      live.slashCommand = undefined
    }
  }

  private event(live: LiveSession, event: Record<string, unknown>): void {
    if (
      event.type === 'extension_error' &&
      event.event === 'command' &&
      live.slashCommand &&
      event.extensionPath === `command:${live.slashCommand.name}`
    ) {
      live.slashCommand.error =
        typeof event.error === 'string' ? event.error : 'Pi extension command failed'
    }
    if (hasAssistantSnapshot(event as AgentEvent)) {
      const now = Date.now()
      if (now - live.lastSnapshotAt < 200) event = { ...event, message: undefined }
      else live.lastSnapshotAt = now
    }
    smartCompactionGate.observe(live.id, event as { type: string; [key: string]: unknown })
    if (event.type === 'extension_ui_request') {
      if (['select', 'confirm', 'input', 'editor'].includes(String(event.method)))
        live.client.write({ type: 'extension_ui_response', id: event.id, cancelled: true })
      return
    }
    if (event.type === 'queue_update') {
      live.queue = {
        steering: Array.isArray(event.steering)
          ? queuePreview(event.steering.filter((value): value is string => typeof value === 'string'))
          : [],
        followUp: Array.isArray(event.followUp)
          ? queuePreview(event.followUp.filter((value): value is string => typeof value === 'string'))
          : []
      }
      event = { ...event, ...live.queue }
    }
    if (event.type === 'agent_start') {
      live.busy = true
      live.error = null
      this.armNoProgress(live)
    }
    if (PI_PROGRESS_EVENTS.has(String(event.type))) this.armNoProgress(live)
    const eventError = runtimeEventError(event as AgentEvent)
    if (eventError !== undefined) live.error = eventError
    if (event.type === 'agent_settled') {
      live.references.clear()
      live.busy = false
      this.clearNoProgress(live)
      this.armIdle(live)
      if (live.error && !event.aborted)
        this.emit(live.id, { type: 'prompt_error', errorMessage: live.error })
      this.emit(live.id, event as AgentEvent)
      this.emit(live.id, {
        type: 'prompt_done',
        success: live.error === null,
        ...(live.error ? { errorMessage: live.error } : {})
      })
      this.sessions.invalidate()
    } else this.emit(live.id, event as AgentEvent)
    if (isRunningStateEvent(String(event.type))) this.broadcastRunning()
  }
  private emit(id: string, event: AgentEvent): void {
    const wire = toIpcAgentEvent(event)
    if (!wire) return
    this.batcher.push({ sessionId: id, event: wire })
    for (const listener of this.agentEventListeners) listener(wire as AgentEvent)
    for (const mapped of mapAgentEvent(wire as AgentEvent))
      for (const listener of this.listeners.get(id) ?? []) listener(mapped)
  }
  private armIdle(live: LiveSession): void {
    if (live.idleTimer) clearTimeout(live.idleTimer)
    live.idleTimer = setTimeout(
      () => {
        if (live.busy || live.slashCommand) this.armIdle(live)
        else void this.stopSession(live.id)
      },
      10 * 60 * 1000
    )
    live.idleTimer.unref()
  }
  /**
   * Watch a busy run for silent transport death (e.g. a half-open provider
   * socket): Pi never settles on its own, so converge it exactly like the
   * process-exit path instead of leaving the session busy forever.
   */
  private armNoProgress(live: LiveSession): void {
    this.clearNoProgress(live)
    if (!live.busy || live.pendingPermissions.size > 0 || live.questions.size > 0) return
    const limitMs = this.options.noProgressTimeoutMs?.() ?? DEFAULT_NO_PROGRESS_TIMEOUT_MS
    live.noProgressTimer = setTimeout(() => {
      live.noProgressTimer = null
      if (live.busy && !live.pendingPermissions.size && !live.questions.size && this.live.get(live.id) === live)
        void this.settleNoProgress(live)
    }, limitMs)
    live.noProgressTimer.unref()
  }
  private clearNoProgress(live: LiveSession): void {
    if (live.noProgressTimer) clearTimeout(live.noProgressTimer)
    live.noProgressTimer = null
  }
  private async settleNoProgress(live: LiveSession): Promise<void> {
    if (this.live.get(live.id) !== live) return
    this.clearNoProgress(live)
    try {
      await this.stopSession(live.id)
    } finally {
      this.emit(live.id, { type: 'prompt_error', errorMessage: NO_PROGRESS_ERROR })
    }
  }
  private broadcastRunning(): void {
    const win = this.window()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send(IPC_EVENT.agentRunning, { ids: this.listRunning() })
  }
}

/** Short human-readable summary of a tool call for the approval card. */
function summarizeToolInput(toolName: string, input: unknown): string {
  const record = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  for (const key of ['command', 'file_path', 'path', 'filePath', 'url', 'query', 'pattern']) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) {
      return `${toolName}: ${value.trim().slice(0, 200)}`
    }
  }
  try {
    return `${toolName}: ${JSON.stringify(record).slice(0, 200)}`
  } catch {
    return toolName
  }
}
