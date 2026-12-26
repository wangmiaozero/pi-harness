import {
  createToolSelection,
  listTools,
  type ToolSelection
} from '../../../resources/desktop-extension/tool-selection.mjs'
import { FREE_PROVIDER_KEY } from '@shared/providers/free-models'
import type { FreeModelService } from '../services/free-models/free-model-service'
import { loadManagedProviderKeys } from '../pi/managed-provider-keys'
/**
 * AgentSession registry + runtime. Runs exclusively in Electron Main.
 *
 * Native AgentSessionRuntime owns session replacement and its extension hooks.
 * Host observers detach before Pi disposes the outgoing session.
 */

import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import type {
  AgentSessionServices,
  SessionStartEvent,
  ToolDefinition
} from '@earendil-works/pi-coding-agent'
import type { ThinkingLevel } from '@earendil-works/pi-agent-core'
import { CHATGPT_PROVIDER_PREFIX } from '@shared/providers/account-management'
import type { ChatGptAccounts } from '../services/chatgpt-accounts'
import { BrowserWindow } from 'electron'
import { log } from '../services/logger'
import { AgentError } from '../services/errors'
import { IPC_EVENT } from '@shared/ipc/channels'
import type {
  AgentEvent,
  AgentImageAttachment,
  AgentRuntimeStatus,
  AgentStateSnapshot,
  StartAgentSessionInput,
  ToolEntry
} from '@shared/types/workspace'
import {
  hasAssistantSnapshot,
  isIdleResetEvent,
  isRunningStateEvent,
  toIpcAgentEvent
} from '@shared/workspace/agent-event-wire'
import { getToolNamesForPreset } from '@shared/workspace/tool-presets'
import {
  isPermissionMode,
  normalizePermissionMode,
  type PermissionMode
} from '@shared/workspace/permission-mode'
import { validateAgentImages } from '@shared/workspace/image-attachments'
import { IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'
import { resolveModelInput } from '@shared/constants/provider-presets'
import {
  loadPiCodingAgent,
  peekPiCodingAgent,
  type AgentSessionLike,
  type PiModelLike,
  type PiSessionManagerLike
} from './pi-sdk'
import { AgentEventBatcher, type AgentEventBatch } from './agent-event-batcher'
import { inspectRuntimeError, runtimeEventError } from '@shared/workspace/runtime-error'
import { applyWorkspacePrompt } from '@shared/workspace/workspace-context'
import { isKnownHarnessThinkingLevel, resolveThinkingLevel } from '@shared/thinking/levels'
import { createDesktopExtension, type DesktopSessionContext } from './desktop-extension'
import { getIsDev } from '../services/app-paths'
import type { SessionService } from '../sessions/session-service'
import type { AgentRuntime, AgentPromptOptions } from './runtime'
import { queuePreview, SESSION_REFERENCE_TOOL, SessionReferenceAccess } from './session-reference-tool'
import { getRuntimeProvider } from '../runtime/active'
import { assertMcpNodeExecution } from '../runtime/node-execution-guard'
import { resolveExecutable } from '../environment/command-resolver'
import { validateExecutable } from '../runtime/validator'
import { smartCompactionGate } from './smart-compaction-gate'
import { stopUserLocalModel } from './ollama-runner'
import { smartCompactionThreshold } from '@shared/workspace/smart-compaction'
import {
  isChatSlashCommandName,
  normalizeNativeSlashCommands
} from '@shared/workspace/slash-command'

const IDLE_MS = 10 * 60 * 1000
const DEFAULT_RESERVE_TOKENS = 16_384

/** Raise Pi's in-memory reserve so mid-turn native compaction fires at the smart threshold. */
function applySmartReserve(session: AgentSessionLike): void {
  const settings = smartCompactionGate.getSettings()
  const model = session.model
  const applyOverrides = session.settingsManager?.applyOverrides?.bind(session.settingsManager)
  if (!model || !settings.enabled || !applyOverrides) return
  const window = model.contextWindow ?? 0
  const threshold = smartCompactionThreshold({
    contextWindow: window,
    reserveTokens: DEFAULT_RESERVE_TOKENS,
    settings
  })
  if (threshold === null) return
  applyOverrides({
    compaction: { reserveTokens: Math.max(DEFAULT_RESERVE_TOKENS, window - threshold) }
  })
}

function readReserveTokens(session: AgentSessionLike): number {
  const model = session.model
  const read = session.settingsManager?.getCompactionReserveTokens?.bind(session.settingsManager)
  if (!model || !read) return DEFAULT_RESERVE_TOKENS
  try {
    return read(model)
  } catch {
    return DEFAULT_RESERVE_TOKENS
  }
}
function toolRegistry(session: AgentSessionLike) {
  return {
    getAllTools: () => session.getAllTools(),
    getActiveTools: () => session.getActiveToolNames(),
    setActiveTools: (names: string[]) => session.setActiveToolsByName(names)
  }
}
/** Minimum spacing between accumulated-message snapshots relayed on message_update. */
const SNAPSHOT_WIRE_MIN_INTERVAL_MS = 200
const FILE_TOOL_ENFORCEMENT_REQUEST_LIMIT = 4

const EXPLICIT_FILE_MUTATION_REQUESTS = [
  /(?:当前|本|这个|指定).{0,8}目录.{0,48}(?:写|生成|创建|新建|保存|修改|编辑)/s,
  /(?:写入|生成|创建|新建|保存|修改|编辑).{0,80}(?:文件|页面|代码|\.(?:html?|css|js|jsx|ts|tsx|vue|json|md|py|go|java)\b)/is,
  /\b(?:create|write|save|modify|update|edit)\b.{0,80}\b(?:file|page|code|html|css|javascript|typescript|vue|json|markdown|python|golang|java)\b/is
]

type EventListener = (event: AgentEvent) => void
type SessionEventListener = (event: AgentEvent) => void

function readSessionStats(session: AgentSessionLike): Record<string, unknown> {
  try {
    return { ...session.getSessionStats() }
  } catch (error) {
    // Pi totals every assistant message's usage, including entries saved without one.
    if (error instanceof TypeError && error.message.includes("reading 'input'")) {
      return { sessionId: session.sessionId }
    }
    throw error
  }
}

export class AgentSessionWrapper {
  private slashCommandRunning = false
  private listeners: EventListener[] = []
  private unsubscribe: (() => void) | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private onDestroyCallback: (() => void) | null = null
  private shutdownPromise: Promise<void> | null = null
  private pendingPromptCount = 0
  private promptAdmissionTail: Promise<void> = Promise.resolve()
  private promptErrorMessage: string | null = null
  private lastSnapshotWireAt = 0
  private workspacePrompt = ''
  private abortRevision = 0
  private fileToolEnforcement: { remainingRequests: number } | null = null
  private readonly toolSelection: ToolSelection
  private _alive = true

  constructor(
    public inner: AgentSessionLike,
    private readonly systemPromptController?: DesktopSessionContext,
    private readonly forkSession?: (
      entryId: string
    ) => Promise<{ cancelled: boolean; newSessionId?: string; newSessionFile?: string }>,
    private readonly syncChatGpt?: () => Promise<void>,
    private readonly syncFreeModels?: (modelId?: string) => Promise<void>,
    private readonly references?: SessionReferenceAccess
  ) {
    this.toolSelection = createToolSelection(toolRegistry(inner))
    if (systemPromptController) systemPromptController.toolSelection = this.toolSelection
    if (inner.autoCompactionEnabled === false) inner.setAutoCompactionEnabled(true)
    applySmartReserve(inner)
    this.installFileToolEnforcement()
  }

  get sessionId(): string {
    return this.inner.sessionId
  }

  isAlive(): boolean {
    return this._alive
  }

  isRunning(): boolean {
    return (
      this._alive &&
      (this.slashCommandRunning ||
        this.pendingPromptCount > 0 ||
        this.inner.isStreaming ||
        this.inner.isCompacting ||
        smartCompactionGate.isRunning(this.sessionId) ||
        this.inner.isBashRunning)
    )
  }

  status(): AgentRuntimeStatus {
    if (!this._alive) return 'idle'
    if (this.inner.isCompacting || smartCompactionGate.isRunning(this.sessionId))
      return 'compacting'
    if (this.isRunning()) return 'running'
    return 'idle'
  }

  start(): void {
    this.unsubscribe = this.inner.subscribe((event) => {
      try {
        if (event.type === 'message_start') this.references?.delivered(event.message)
        if (event.type === 'agent_start') this.promptErrorMessage = null
        const eventError = runtimeEventError(event)
        if (eventError !== undefined) this.promptErrorMessage = eventError
        smartCompactionGate.observe(this.sessionId, event)
        if (event.type === 'tool_execution_end') {
          const completed = event as { toolName?: string; isError?: boolean }
          if (
            (completed.toolName === 'write' || completed.toolName === 'edit') &&
            completed.isError !== true
          ) {
            this.fileToolEnforcement = null
          }
        }
        if (event.type === 'agent_settled') {
          this.references?.clear()
          this.fileToolEnforcement = null
          // Settlement precedes prompt() resolution. Report a final provider
          // error first so Harness cannot mark the run successful on idle.
          if (!event.aborted && this.promptErrorMessage) {
            this.emit({ type: 'prompt_error', errorMessage: this.promptErrorMessage })
          }
        }
        if (isIdleResetEvent(event.type)) this.resetIdleTimer()
        if (event.type === 'queue_update') {
          this.emit({ ...event, steering: queuePreview(event.steering), followUp: queuePreview(event.followUp) })
        } else this.emit(this.throttleWireSnapshot(event as AgentEvent))
      } catch (error) {
        log.agent.error('failed to handle Pi session event:', error)
      }
    })
    this.resetIdleTimer()
  }

  /**
   * The SDK attaches the full accumulated message to every streaming delta,
   * so relaying it verbatim makes per-delta serialization cost grow with the
   * message length. The renderer only consults that snapshot to recover the
   * partial message after a mid-stream reload (its reducer ignores deltas for
   * blocks it has not seen, so a later snapshot still seeds the full state),
   * and `message_start` / `message_end` always carry authoritative copies.
   * Sending one snapshot per interval is therefore indistinguishable in
   * normal streaming while keeping message_update payloads O(delta).
   */
  private throttleWireSnapshot(event: AgentEvent): AgentEvent {
    if (!hasAssistantSnapshot(event)) return event
    const now = Date.now()
    if (now - this.lastSnapshotWireAt < SNAPSHOT_WIRE_MIN_INTERVAL_MS) {
      return { ...event, message: undefined }
    }
    this.lastSnapshotWireAt = now
    return event
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.push(listener)
    return () => {
      const i = this.listeners.indexOf(listener)
      if (i !== -1) this.listeners.splice(i, 1)
    }
  }

  onDestroy(cb: () => void): void {
    this.onDestroyCallback = cb
  }

  setForceEmptySystemPrompt(force: boolean): void {
    if (this.systemPromptController) this.systemPromptController.forceEmpty = force
  }

  setPermissionMode(mode: PermissionMode): void {
    if (this.systemPromptController) this.systemPromptController.permissionMode = mode
  }

  setWorkspacePrompt(prompt: string | null): void {
    this.workspacePrompt = prompt ?? ''
    if (this.systemPromptController) {
      this.systemPromptController.workspacePromptProvider = () => this.workspacePrompt || null
    }
  }

  setWorkspacePromptProvider(provider: (() => string | null) | null): void {
    if (this.systemPromptController) this.systemPromptController.workspacePromptProvider = provider
  }

  async send(command: Record<string, unknown>, referenceIds?: readonly string[]): Promise<unknown> {
    this.resetIdleTimer()
    const type = command.type as string
    if ((type === 'steer' || type === 'follow_up') && !this.isRunning())
      return this.send({ ...command, type: 'prompt', streamingBehavior: undefined }, referenceIds)
    switch (type) {
      case 'list_slash_commands':
        return normalizeNativeSlashCommands([
          ...this.inner.extensionRunner.getRegisteredCommands().map((entry) => ({
            name: entry.invocationName,
            description: entry.description,
            source: 'extension'
          })),
          ...this.inner.promptTemplates.map(({ name, description }) => ({
            name,
            description,
            source: 'prompt'
          })),
          ...this.inner.resourceLoader.getSkills().skills.map(({ name, description }) => ({
            name: `skill:${name}`,
            description,
            source: 'skill'
          }))
        ])
      case 'run_slash_command': {
        const name = String(command.name)
        if (!this.inner.isIdle || this.isRunning())
          throw new AgentError('Wait for the current run to finish')
        const runner = this.inner.extensionRunner
        const registered = isChatSlashCommandName(name) ? runner.getCommand(name) : undefined
        if (!registered) throw new AgentError('This Pi extension command is no longer available')
        this.slashCommandRunning = true
        try {
          await registered.handler(String(command.args), runner.createCommandContext())
        } finally {
          this.slashCommandRunning = false
        }
        return null
      }
      case 'prompt': {
        const revision = this.abortRevision
        const imageError = validateAgentImages(command.images)
        if (imageError) throw new AgentError(imageError.message, imageError.details)
        const release = await this.acquirePromptAdmission()
        try {
          if (this.slashCommandRunning) throw new AgentError('Wait for the command to finish')
          this.assertPromptActive(revision)
          if (this.inner.isBashRunning) {
            throw new AgentError('Cannot send a prompt while a shell command is running')
          }
          if (referenceIds?.length && this.isRunning())
            throw new AgentError('Finish the current request before referencing sessions')
          if (referenceIds?.length && !this.references)
            throw new AgentError('Selected work session is unavailable')
          // Compact against this model's window first; then continue the user's turn.
          await this.ensureSmartCompaction(revision)
          this.assertPromptActive(revision)
          const images = await this.prepareImages(command.images)
          this.assertPromptActive(revision)
          const wasBusy = this.isRunning()
          let grant: Awaited<ReturnType<SessionReferenceAccess['prepare']>> = undefined
          let preflightAccepted = false
          let preflightSettled = false
          let promptSettled = false
          let acceptPreflight!: () => void
          let rejectPreflight!: (error: unknown) => void
          const preflight = new Promise<void>((resolve, reject) => {
            acceptPreflight = () => {
              preflightAccepted = true
              if (preflightSettled) return
              preflightSettled = true
              resolve()
            }
            rejectPreflight = (error) => {
              if (preflightSettled) return
              preflightSettled = true
              reject(error)
            }
          })
          const finishPrompt = () => {
            if (promptSettled) return
            promptSettled = true
            grant?.release()
            this.pendingPromptCount = Math.max(0, this.pendingPromptCount - 1)
            this.resetIdleTimer()
          }
          this.pendingPromptCount += 1
          const streamingBehavior = command.streamingBehavior as 'steer' | 'followUp' | undefined
          let prompt: Promise<void>
          try {
            grant = await this.references?.prepare(referenceIds, wasBusy, streamingBehavior, String(command.message ?? ''))
            this.assertPromptActive(revision)
            this.promptErrorMessage = null
            this.prepareFileToolEnforcement(
              typeof command.toolEnforcementText === 'string'
                ? command.toolEnforcementText
                : String(command.message ?? '')
            )
            prompt = this.inner.prompt(grant?.message ?? String(command.message ?? ''), {
              ...(images?.length ? { images } : {}),
              ...(streamingBehavior ? { streamingBehavior } : {}),
              source: 'rpc',
              preflightResult: () => acceptPreflight()
            })
          } catch (error) {
            finishPrompt()
            throw error
          }
          void prompt.then(
            () => {
              acceptPreflight()
              finishPrompt()
              if (!streamingBehavior) {
                const errorMessage = this.promptErrorMessage
                this.emit({
                  type: 'prompt_done',
                  success: errorMessage === null,
                  ...(errorMessage ? { errorMessage } : {})
                })
              }
            },
            (error) => {
              rejectPreflight(error)
              finishPrompt()
              if (preflightAccepted) {
                const errorMessage = inspectRuntimeError(error).userMessage
                this.emit({
                  type: 'prompt_error',
                  errorMessage
                })
                if (!streamingBehavior) {
                  this.emit({ type: 'prompt_done', success: false, errorMessage })
                }
              }
            }
          )
          await preflight
          return null
        } finally {
          release()
        }
      }
      case 'abort': {
        this.references?.clear()
        this.abortRevision++
        const baseUrl = this.inner.model?.baseUrl
        const aborted = Promise.resolve().then(() => this.inner.abort())
        if (baseUrl) await stopUserLocalModel(baseUrl).catch(() => undefined)
        await aborted
        return null
      }
      case 'get_state':
        return this.snapshot()
      case 'set_model': {
        const provider = String(command.provider ?? '')
        const modelId = String(command.modelId ?? '')
        await this.inner.modelRuntime.refresh({ allowNetwork: false })
        if (provider.startsWith(CHATGPT_PROVIDER_PREFIX)) await this.syncChatGpt?.()
        if (provider === FREE_PROVIDER_KEY) await this.syncFreeModels?.(modelId)
        const model = this.inner.modelRuntime.getModel(provider, modelId)
        if (!model) throw new AgentError(`Model not found: ${provider}/${modelId}`)
        const resolvedInput = resolveModelInput({
          providerKey: model.provider,
          modelId: model.id,
          configuredInput: model.input
        })
        await this.inner.setModel({ ...model, input: [...resolvedInput] })
        applySmartReserve(this.inner)
        return {
          id: (model as { id: string }).id,
          provider: (model as { provider: string }).provider
        }
      }
      case 'fork': {
        if (this.inner.isBashRunning) {
          throw new AgentError('Cannot fork while a shell command is running')
        }
        if (!this.inner.sessionManager.isPersisted()) return { cancelled: true }
        if (!this.forkSession) throw new AgentError('Native session lifecycle is not bound')
        const result = await this.forkSession(String(command.entryId ?? ''))
        if (!result.cancelled) this.references?.clear()
        return result
      }
      case 'navigate_tree': {
        if (this.inner.isBashRunning) {
          throw new AgentError('Cannot navigate while a shell command is running')
        }
        const result = await this.inner.navigateTree(String(command.targetId ?? ''), {})
        return { cancelled: result.cancelled }
      }
      case 'set_thinking_level': {
        const requested = String(command.level ?? 'off')
        const level = resolveSessionThinkingLevel(this.inner, requested)
        if (!supportsThinkingLevel(this.inner, level)) return null
        this.inner.setThinkingLevel(level)
        return null
      }
      case 'compact':
        try {
          return await this.inner.compact(command.customInstructions as string | undefined)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (message === 'Nothing to compact (session too small)') {
            return { cancelled: true, reason: 'session-too-small' }
          }
          if (message === 'Already compacted') {
            return { cancelled: true, reason: 'already-compacted' }
          }
          const runtime = inspectRuntimeError(error)
          throw new AgentError(runtime.userMessage, { kind: runtime.kind }, { recoverable: true })
        }
      case 'abort_compaction':
        this.inner.abortCompaction()
        return null
      case 'set_session_name': {
        const name = String(command.name ?? '').trim()
        if (!name) throw new AgentError('Session name cannot be empty')
        this.inner.setSessionName(name)
        return null
      }
      case 'get_tools':
        if (!this.isRunning()) this.toolSelection.refresh()
        return listTools(toolRegistry(this.inner))
      case 'set_tools': {
        if (!this.isAlive() || this.shutdownPromise)
          throw new AgentError('Pi session is unavailable')
        if (this.isRunning())
          throw new AgentError('Wait for the current run to finish before changing tools')
        const toolNames = (command.toolNames as string[]) ?? []
        this.toolSelection.apply(toolNames, {
          preserveExtensionTools: command.preserveExtensionTools !== false,
          custom: command.custom === true,
          restore: command.restore === true,
          initial: command.initial === true
        })
        this.setForceEmptySystemPrompt(toolNames.length === 0)
        return command.custom ? listTools(toolRegistry(this.inner)) : null
      }
      case 'append_external_image_result':
        return this.appendExternalImageResult(command)
      case 'steer':
        {
          const imageError = validateAgentImages(command.images)
          if (imageError) throw new AgentError(imageError.message, imageError.details)
        }
        await this.queueInput(command, 'steer', referenceIds)
        return null
      case 'follow_up':
        {
          const imageError = validateAgentImages(command.images)
          if (imageError) throw new AgentError(imageError.message, imageError.details)
        }
        await this.queueInput(command, 'followUp', referenceIds)
        return null
      case 'get_session_stats':
        return {
          ...readSessionStats(this.inner),
          sessionName: this.inner.sessionManager.getSessionName()
        }
      case 'set_auto_compaction':
        this.inner.setAutoCompactionEnabled(Boolean(command.enabled))
        return null
      default:
        throw new AgentError(`Unsupported command: ${type}`)
    }
  }

  snapshot(): AgentStateSnapshot {
    const model = this.inner.model
    const contextUsage = this.inner.getContextUsage() ?? null
    const steeringMessages = this.inner.getSteeringMessages()
    const followUpMessages = this.inner.getFollowUpMessages()
    const usage = contextUsage
      ? {
          percent: contextUsage.percent,
          contextWindow: contextUsage.contextWindow,
          tokens: contextUsage.tokens
        }
      : null
    const reserveTokens = readReserveTokens(this.inner)
    return {
      sessionId: this.inner.sessionId,
      sessionFile: this.inner.sessionFile ?? '',
      status: this.status(),
      isStreaming: this.inner.isStreaming,
      isPromptRunning: this.pendingPromptCount > 0,
      isBashRunning: this.inner.isBashRunning,
      isCompacting: this.inner.isCompacting || smartCompactionGate.isRunning(this.sessionId),
      autoCompactionEnabled: this.inner.autoCompactionEnabled === true,
      model: model ? { id: model.id, provider: model.provider } : undefined,
      thinkingLevel: this.inner.thinkingLevel,
      contextUsage: usage,
      compaction: smartCompactionGate.status(this.sessionId, {
        usage: usage
          ? { tokens: usage.tokens, contextWindow: usage.contextWindow }
          : model?.contextWindow
            ? { tokens: null, contextWindow: model.contextWindow }
            : null,
        autoEnabled: this.inner.autoCompactionEnabled === true,
        reserveTokens
      }),
      pendingMessageCount: this.inner.pendingMessageCount ?? 0,
      queuedMessages: {
        steering: queuePreview(steeringMessages),
        followUp: queuePreview(followUpMessages)
      }
    }
  }

  destroy(): void {
    if (!this._alive) return
    this.detach()
    this.inner.dispose()
  }

  /** Native Pi owns disposal during session replacement; only detach host observers here. */
  detach(): void {
    if (!this._alive) return
    this._alive = false
    this.abortRevision++
    this.references?.clear()
    smartCompactionGate.forget(this.sessionId)
    if (this.idleTimer) clearTimeout(this.idleTimer)
    if (this.inner.isBashRunning) this.inner.abortBash()
    this.unsubscribe?.()
    this.onDestroyCallback?.()
  }

  /**
   * Uses the active model's context window. Shows compacting, summarizes with that
   * model, then the caller continues the user's prompt.
   */
  private async ensureSmartCompaction(revision: number): Promise<void> {
    applySmartReserve(this.inner)
    await smartCompactionGate.beforePrompt(this.sessionId, {
      read: async () => {
        const usage = this.inner.getContextUsage()
        const model = this.inner.model
        return {
          usage: usage
            ? { tokens: usage.tokens, contextWindow: usage.contextWindow }
            : model?.contextWindow
              ? { tokens: null, contextWindow: model.contextWindow }
              : null,
          autoEnabled: this.inner.autoCompactionEnabled === true,
          reserveTokens: readReserveTokens(this.inner),
          idle: this.inner.isIdle !== false && !this.inner.isCompacting
        }
      },
      compact: () => this.inner.compact(),
      emit: (event) => this.emit(event)
    })
    this.assertPromptActive(revision)
  }

  async shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise
    if (!this._alive) return
    this.shutdownPromise = (async () => {
      this.abortRevision++
      this.references?.clear()
      try {
        await this.inner.abort()
        await this.inner.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' })
      } finally {
        this.destroy()
      }
    })()
    return this.shutdownPromise
  }

  private emit(event: AgentEvent): void {
    const client = toIpcAgentEvent(event)
    if (!client) return
    for (const listener of this.listeners) {
      try {
        listener(client as AgentEvent)
      } catch (error) {
        log.agent.error('failed to deliver agent event:', error)
      }
    }
  }

  private async acquirePromptAdmission(): Promise<() => void> {
    const previous = this.promptAdmissionTail
    let release!: () => void
    this.promptAdmissionTail = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    return release
  }

  private assertPromptActive(revision: number): void {
    if (!this._alive || revision !== this.abortRevision) {
      throw new AgentError(
        'Prompt cancelled before execution',
        { kind: 'aborted' },
        { recoverable: true }
      )
    }
  }

  private async queueInput(command: Record<string, unknown>, method: 'steer' | 'followUp', ids?: readonly string[]) {
    const message = String(command.message ?? '')
    const revision = this.abortRevision
    const release = await this.acquirePromptAdmission()
    try {
      this.assertPromptActive(revision)
      const images = await this.prepareImages(command.images)
      this.assertPromptActive(revision)
      if (!this.isRunning()) throw new AgentError('Agent stopped before delivery')
      if (ids?.length && !this.references) throw new AgentError('Selected work session is unavailable')
      const submit = (text: string) => {
        this.assertPromptActive(revision)
        if (!this.isRunning()) throw new AgentError('Agent stopped before delivery')
        return this.inner[method](text, images)
      }
      await (this.references?.queue(message, submit, ids) ?? submit(message))
    } finally {
      release()
    }
  }

  private async prepareImages(value: unknown): Promise<AgentImageAttachment[] | undefined> {
    const images = value as AgentImageAttachment[] | undefined
    if (!images?.length) return undefined
    if (this.inner.settingsManager.getBlockImages()) {
      throw new AgentError('Image input is disabled in Pi settings')
    }

    const currentModel = this.inner.model
    let model = currentModel
    if (!this.inner.isStreaming && model) {
      await this.inner.modelRuntime.refresh({ allowNetwork: false })
      const refreshed = this.inner.modelRuntime.getModel(model.provider, model.id)
      if (!refreshed) throw new AgentError(`Model not found: ${model.provider}/${model.id}`)
      model = refreshed
    }
    if (!model) throw new AgentError('No model selected')

    const effectiveInput = resolveModelInput({
      providerKey: model.provider,
      modelId: model.id,
      configuredInput: model.input
    })
    if (!effectiveInput.includes('image')) {
      throw new AgentError(`Model does not support image input: ${model.provider}/${model.id}`, {
        imageError: IMAGE_ERROR_CODES.modelUnsupported,
        modelId: `${model.provider}/${model.id}`
      })
    }
    if (!sameInputCapabilities(currentModel?.input, effectiveInput)) {
      await this.inner.setModel({ ...model, input: [...effectiveInput] })
    }
    return images
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      if (this.isRunning()) {
        this.resetIdleTimer()
        return
      }
      void this.shutdown().catch((error) => {
        log.agent.warn('idle shutdown failed:', error)
      })
    }, IDLE_MS)
  }

  private installFileToolEnforcement(): void {
    const previous = this.inner.agent.onPayload
    this.inner.agent.onPayload = async (payload, model) => {
      const transformed = (await previous?.(payload, model)) ?? payload
      const activeModel = model ?? this.inner.model
      if (thinkingRejectsForcedToolChoice(transformed, activeModel)) {
        const record = transformed as Record<string, unknown>
        if (
          record.tool_choice === 'required' ||
          (record.tool_choice && typeof record.tool_choice === 'object')
        ) {
          const compatible = { ...record }
          delete compatible.tool_choice
          return compatible
        }
        return transformed
      }
      const enforcement = this.fileToolEnforcement
      if (!enforcement || enforcement.remainingRequests <= 0) return transformed
      const required = requireToolChoice(transformed, model?.api ?? this.inner.model?.api)
      if (required === transformed) return transformed
      enforcement.remainingRequests -= 1
      return required
    }
  }

  private prepareFileToolEnforcement(message: string): void {
    const activeTools = new Set(this.inner.getActiveToolNames())
    this.fileToolEnforcement =
      activeTools.has('write') &&
      activeTools.has('edit') &&
      EXPLICIT_FILE_MUTATION_REQUESTS.some((pattern) => pattern.test(message))
        ? { remainingRequests: FILE_TOOL_ENFORCEMENT_REQUEST_LIMIT }
        : null
  }

  private appendExternalImageResult(command: Record<string, unknown>): {
    userEntryId: string
    assistantEntryId: string
  } {
    const result = persistExternalImageResult(this.inner.sessionManager, command)
    this.inner.refreshContext()
    return result
  }
}

export function persistExternalImageResult(
  manager: PiSessionManagerLike,
  command: Record<string, unknown>
): { userEntryId: string; assistantEntryId: string } {
  if (typeof manager.appendMessage !== 'function') {
    throw new AgentError('Installed Pi version cannot persist generated images')
  }
  const prompt = typeof command.prompt === 'string' ? command.prompt.trim() : ''
  const provider = typeof command.provider === 'string' ? command.provider.trim() : ''
  const modelId = typeof command.modelId === 'string' ? command.modelId.trim() : ''
  const sourceImages = Array.isArray(command.sourceImages) ? command.sourceImages : []
  const resultImage = command.resultImage as AgentImageAttachment | undefined
  const imageError = validateAgentImages([...sourceImages, ...(resultImage ? [resultImage] : [])])
  if (!prompt || prompt.length > 8_000) throw new AgentError('Invalid image prompt')
  if (!provider || provider.length > 128 || !modelId || modelId.length > 256) {
    throw new AgentError('Invalid image model')
  }
  if (sourceImages.length > 1 || imageError || !resultImage) {
    throw imageError
      ? new AgentError(imageError.message, imageError.details)
      : new AgentError('Invalid image result')
  }

  const timestamp = Date.now()
  const userEntryId = manager.appendMessage({
    role: 'user',
    content: [
      { type: 'text', text: prompt },
      ...sourceImages.map((image) => ({
        type: 'image' as const,
        data: image.data,
        mimeType: image.mimeType
      }))
    ],
    timestamp
  })
  const assistantEntryId = manager.appendMessage({
    role: 'custom',
    customType: 'pi-harness-image-result',
    content: [{ type: 'image', data: resultImage.data, mimeType: resultImage.mimeType }],
    display: true,
    details: { provider, model: modelId },
    timestamp: Date.now()
  })
  return { userEntryId, assistantEntryId }
}

function sameInputCapabilities(
  left: readonly ('text' | 'image')[] | undefined,
  right: readonly ('text' | 'image')[]
): boolean {
  return Boolean(
    left?.length === right.length && left.every((value) => right.includes(value) === true)
  )
}

function supportsThinkingLevel(session: AgentSessionLike, level: ThinkingLevel): boolean {
  return session.getAvailableThinkingLevels().includes(level)
}

function resolveSessionThinkingLevel(session: AgentSessionLike, requested: string): ThinkingLevel {
  const resolved = resolveThinkingLevel({
    requested,
    supportedLevels: session.getAvailableThinkingLevels()
  })
  logThinking('Thinking', requested, resolved, session)
  return resolved
}

function resolveModelThinkingLevel(requested: string, model: unknown): ThinkingLevel {
  const map =
    model && typeof model === 'object'
      ? (model as { thinkingLevelMap?: Partial<Record<string, string | null>> }).thinkingLevelMap
      : undefined
  const resolved = resolveThinkingLevel({ requested, supportedLevels: map })
  logThinking('Thinking', requested, resolved, model)
  return resolved
}

function isDevLoggingEnabled(): boolean {
  try {
    return getIsDev()
  } catch {
    return false
  }
}

function logThinking(
  label: 'Thinking' | 'Compaction',
  requested: string,
  resolved: string,
  source: AgentSessionLike | unknown,
  extra?: Record<string, string>
): void {
  if (!isDevLoggingEnabled()) return
  if (!isKnownHarnessThinkingLevel(requested)) {
    log.agent.warn(`[${label}] unknown thinking level, falling back`, { requested, resolved })
  }
  const model =
    source && typeof source === 'object' && 'model' in source
      ? (source as AgentSessionLike).model
      : source && typeof source === 'object'
        ? (source as { id?: string; provider?: string })
        : null
  log.agent.info(`[${label}]`, {
    requested,
    resolved,
    provider: model && 'provider' in model ? String(model.provider ?? '') : '',
    model: model && 'id' in model ? String(model.id ?? '') : '',
    ...extra
  })
}

/** Pi Coding Agent-backed implementation of the Pi-Harness runtime boundary. */
export class AgentRuntimeService implements AgentRuntime {
  private registry = new Map<string, AgentSessionWrapper>()
  private sessionListeners = new Map<string, Set<SessionEventListener>>()
  private globalAgentEventListeners = new Set<SessionEventListener>()
  private startLocks = new Map<
    string,
    Promise<{ session: AgentSessionWrapper; realSessionId: string }>
  >()
  private getWindow: () => BrowserWindow | null = () => null
  private closing = false
  private shutdownPromise: Promise<void> | null = null

  constructor(
    private readonly sessions: SessionService,
    private readonly workspace?: {
      getPrompt?: (sessionId: string) => string | null
      assertWritable?: (
        target: string,
        sessionId: string,
        permissionMode?: PermissionMode,
        signal?: AbortSignal
      ) => Promise<string>
      /** Policy guard runs after workspace authorization in the public tool pipeline. */
      assertToolAllowed?: (
        toolName: string,
        input: unknown,
        sessionId: string,
        signal?: AbortSignal,
        permissionMode?: PermissionMode
      ) => Promise<void>
      customTools?: (cwd: string, sessionId: string) => Promise<ToolDefinition[]>
      architectureHint?: (cwd: string) => Promise<string | null>
      prepareSession?: (sessionId: string, cwd: string) => Promise<void>
      providerSettings?: DesktopSessionContext['providerSettings']
      providerNetwork?: DesktopSessionContext['providerNetwork']
    },
    private readonly chatGpt?: ChatGptAccounts,
    private readonly freeModels?: FreeModelService
  ) {}

  diagnostics(): { implementation: 'pi'; sdkLoaded: boolean } {
    return { implementation: 'pi', sdkLoaded: peekPiCodingAgent() !== null }
  }

  attachWindow(getWindow: () => BrowserWindow | null): void {
    this.getWindow = getWindow
  }

  listRunning(): string[] {
    return [...this.registry.values()].filter((w) => w.isRunning()).map((w) => w.sessionId)
  }

  get(sessionId: string): AgentSessionWrapper | undefined {
    return this.registry.get(sessionId)
  }

  subscribe(sessionId: string, listener: SessionEventListener): () => void {
    const listeners = this.sessionListeners.get(sessionId) ?? new Set<SessionEventListener>()
    listeners.add(listener)
    this.sessionListeners.set(sessionId, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) this.sessionListeners.delete(sessionId)
    }
  }

  /** Observe every agent event across all sessions (e.g. desktop pet reactions). */
  onEvent(listener: SessionEventListener): () => void {
    this.globalAgentEventListeners.add(listener)
    return () => {
      this.globalAgentEventListeners.delete(listener)
    }
  }

  async getState(sessionId: string): Promise<AgentStateSnapshot | null> {
    const wrapper = this.registry.get(sessionId)
    if (!wrapper?.isAlive()) return null
    return wrapper.snapshot()
  }

  async setPermissionMode(sessionId: string, mode: PermissionMode): Promise<void> {
    const wrapper = await this.require(sessionId)
    wrapper.setPermissionMode(mode)
  }

  async start(input: StartAgentSessionInput): Promise<{ sessionId: string; cwd: string }> {
    this.assertOpen()
    const sdk = await loadPiCodingAgent()
    this.assertOpen()
    let sessionManager: PiSessionManagerLike
    let lockKey: string

    if (input.sessionId) {
      const existing = this.registry.get(input.sessionId)
      if (existing?.isAlive()) {
        if (input.permissionMode)
          existing.setPermissionMode(normalizePermissionMode(input.permissionMode))
        await this.applyStartupTools(existing, input)
        return { sessionId: existing.sessionId, cwd: existing.inner.sessionManager.getCwd() }
      }
      const inflight = this.startLocks.get(input.sessionId)
      if (inflight) {
        const started = await inflight
        await this.applyStartupTools(started.session, input)
        return {
          sessionId: started.realSessionId,
          cwd: started.session.inner.sessionManager.getCwd()
        }
      }
      const filePath = await this.sessions.resolvePath(input.sessionId)
      if (!filePath) throw new AgentError(`Session not found: ${input.sessionId}`)
      sessionManager = sdk.SessionManager.open(filePath, dirname(filePath))
      lockKey = input.sessionId
    } else {
      if (!input.cwd) throw new AgentError('cwd is required for a new session')
      sessionManager = sdk.SessionManager.create(input.cwd)
      lockKey = `new:${randomUUID()}`
    }

    const inflight = this.startLocks.get(lockKey)
    if (inflight) {
      const started = await inflight
      await this.applyStartupTools(started.session, input)
      return {
        sessionId: started.realSessionId,
        cwd: started.session.inner.sessionManager.getCwd()
      }
    }

    this.assertOpen()
    const starting = this.construct(sdk, sessionManager, input, lockKey)
    this.startLocks.set(lockKey, starting)
    try {
      const started = await starting
      if (this.closing) {
        await started.session.shutdown()
        this.assertOpen()
      }
      if (input.message?.trim()) {
        try {
          await started.session.send({ type: 'prompt', message: input.message })
        } catch (error) {
          await started.session.shutdown()
          throw error
        }
      }
      return {
        sessionId: started.realSessionId,
        cwd: started.session.inner.sessionManager.getCwd()
      }
    } finally {
      this.startLocks.delete(lockKey)
    }
  }

  async prompt(
    sessionId: string,
    message: string,
    extras: AgentPromptOptions = {}
  ): Promise<unknown> {
    const wrapper = await this.require(sessionId)
    if (extras.sessionReferenceIds?.length && wrapper.sessionId !== sessionId)
      throw new AgentError('Selected work session is unavailable')
    const command = {
      type:
        extras.streamingBehavior === 'steer'
          ? 'steer'
          : extras.streamingBehavior === 'followUp'
            ? 'follow_up'
            : 'prompt',
      message,
      images: extras.images,
      streamingBehavior: extras.streamingBehavior,
      toolEnforcementText: extras.toolEnforcementText
    }
    return wrapper.send(command, extras.sessionReferenceIds)
  }

  async abort(sessionId: string): Promise<void> {
    const wrapper = this.registry.get(sessionId)
    if (!wrapper) return
    await wrapper.send({ type: 'abort' })
  }

  async stop(sessionId: string): Promise<void> {
    await this.registry.get(sessionId)?.shutdown()
  }

  async command(sessionId: string, command: Record<string, unknown>): Promise<unknown> {
    if (command.type === 'list_slash_commands' || command.type === 'run_slash_command') {
      const current = this.registry.get(sessionId)
      if (current?.isAlive()) return current.send(command)
      if (command.type === 'list_slash_commands') return []
      throw new AgentError('This Pi session is no longer running')
    }
    if (command.type === 'set_model' && !this.registry.get(sessionId)?.isAlive())
      await this.start({
        sessionId,
        provider: String(command.provider),
        modelId: String(command.modelId)
      })
    const wrapper =
      command.type === 'set_tools' && command.custom
        ? this.registry.get(sessionId)
        : await this.require(sessionId)
    if (!wrapper?.isAlive()) throw new AgentError('Pi session is unavailable')
    const result = await wrapper.send(command)
    if (
      command.type === 'fork' &&
      result &&
      typeof result === 'object' &&
      'newSessionId' in result
    ) {
      const payload = result as { newSessionId?: string; newSessionFile?: string }
      if (payload.newSessionId && payload.newSessionFile) {
        this.sessions.cachePath(payload.newSessionId, payload.newSessionFile)
      }
      this.sessions.invalidate()
    }
    if (
      command.type === 'set_session_name' ||
      command.type === 'compact' ||
      command.type === 'append_external_image_result'
    ) {
      this.sessions.invalidate()
    }
    return result
  }

  async getTools(sessionId: string): Promise<ToolEntry[]> {
    const wrapper = await this.require(sessionId)
    return (await wrapper.send({ type: 'get_tools' })) as ToolEntry[]
  }

  defaultToolNames(): string[] {
    return getToolNamesForPreset('default')
  }

  async shutdownAll(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise
    this.closing = true
    this.shutdownPromise = (async () => {
      const stopping = Promise.allSettled(
        [...this.registry.values()].map((wrapper) => wrapper.shutdown())
      )
      const starting = await Promise.allSettled([...this.startLocks.values()])
      const shutdowns: Promise<void>[] = []
      for (const result of starting) {
        if (result.status === 'fulfilled') shutdowns.push(result.value.session.shutdown())
      }
      const results = [...(await stopping), ...(await Promise.allSettled(shutdowns))]
      const failed = results.find((result) => result.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason
    })()
    return this.shutdownPromise
  }

  private assertOpen(): void {
    if (this.closing) throw new AgentError('Agent runtime is shutting down')
  }

  private async require(sessionId: string): Promise<AgentSessionWrapper> {
    const existing = this.registry.get(sessionId)
    if (existing?.isAlive()) return existing
    await this.start({ sessionId })
    const wrapper = this.registry.get(sessionId)
    if (!wrapper) throw new AgentError(`Failed to start session ${sessionId}`)
    return wrapper
  }

  private async applyStartupTools(
    wrapper: AgentSessionWrapper,
    input: StartAgentSessionInput,
    initial = false
  ) {
    if (input.customToolNames !== undefined) {
      await wrapper.send({
        type: 'set_tools',
        toolNames: input.customToolNames,
        preserveExtensionTools: false,
        custom: true,
        restore: true
      })
    } else if (input.toolNames !== undefined) {
      await wrapper.send({
        type: 'set_tools',
        toolNames: input.toolNames,
        initial: initial && input.toolNames.length === 0
      })
    }
  }

  private async construct(
    sdk: Awaited<ReturnType<typeof loadPiCodingAgent>>,
    sessionManager: PiSessionManagerLike,
    input: StartAgentSessionInput,
    lockKey: string,
    sessionStartEvent?: SessionStartEvent
  ): Promise<{
    session: AgentSessionWrapper
    realSessionId: string
    services: AgentSessionServices
  }> {
    this.assertOpen()
    sdk.initTheme()
    const sessionCwd = sessionManager.getCwd()
    await this.workspace?.prepareSession?.(sessionManager.getSessionId(), sessionCwd)
    const agentDir = sdk.getAgentDir()
    const settingsManager = sdk.SettingsManager.create(sessionCwd, agentDir)
    const runtimeProvider = getRuntimeProvider()
    if (runtimeProvider)
      await assertMcpNodeExecution(
        runtimeProvider,
        agentDir,
        sessionCwd,
        settingsManager.isProjectTrusted(),
        async () => {
          // Native SDK transports inherit Main's PATH; validating the selected Node alone
          // cannot establish the identity of the Node they would actually execute.
          const inherited = await resolveExecutable('node', { env: process.env, loginShell: false })
          return validateExecutable('node', 'system', inherited.path)
        }
      )
    const architectureHint = (await this.workspace?.architectureHint?.(sessionCwd)) ?? null
    // An unspecified mode keeps the legacy fail-closed containment: only an
    // explicitly selected mode (e.g. 全自动) relaxes the workspace guards.
    const sessionPermissionMode: PermissionMode | undefined = isPermissionMode(input.permissionMode)
      ? input.permissionMode
      : undefined
    const systemPromptController: DesktopSessionContext = {
      forceEmpty: (input.customToolNames ?? input.toolNames)?.length === 0,
      permissionMode: sessionPermissionMode,
      providerSettings: this.workspace?.providerSettings,
      providerNetwork: this.workspace?.providerNetwork,
      workspacePromptProvider: () =>
        this.workspace?.getPrompt?.(sessionManager.getSessionId()) ?? null
    }
    const services = await sdk.createAgentSessionServices({
      cwd: sessionCwd,
      agentDir,
      ...(settingsManager ? { settingsManager } : {}),
      resourceLoaderOptions: {
        extensionFactories: [
          {
            name: 'codemode',
            factory: sdk.createCodemodeExtension(),
            builtin: true,
            replaceable: true
          },
          {
            name: 'tool-search',
            factory: sdk.createToolSearchExtension(),
            builtin: true,
            replaceable: true
          },
          { name: 'mcp', factory: sdk.createMcpExtension(), builtin: true, replaceable: true },
          {
            name: 'pi-harness-desktop',
            factory: createDesktopExtension(systemPromptController, {
              assertWritable: this.workspace?.assertWritable
                ? (target, signal) =>
                    this.workspace!.assertWritable!(
                      target,
                      sessionManager.getSessionId(),
                      systemPromptController.permissionMode,
                      signal
                    )
                : undefined,
              assertToolAllowed: this.workspace?.assertToolAllowed
                ? (name, args, signal) =>
                    this.workspace!.assertToolAllowed!(
                      name,
                      args,
                      sessionManager.getSessionId(),
                      signal,
                      systemPromptController.permissionMode
                    )
                : undefined
            })
          }
        ],
        appendSystemPromptOverride: (base: string[]) => {
          if (systemPromptController.forceEmpty) return []
          const merged = applyWorkspacePrompt(
            base.join('\n\n'),
            systemPromptController.workspacePromptProvider?.() ?? null
          )
          return [merged, architectureHint].filter((text): text is string => Boolean(text))
        }
      }
    })

    const unavailableKeys = await loadManagedProviderKeys(services.modelRuntime, agentDir)
    const chatGpt = this.chatGpt
    let syncRegistered: (() => Promise<void>) | undefined
    const syncChatGpt = chatGpt
      ? async () => {
          if (!syncRegistered) {
            const accounts = await chatGpt.list()
            if (
              !accounts.some((account) =>
                account.models.some((model) => !model.disabled && !model.unsupported)
              )
            )
              return
            const { chatGptProviderSync } =
              await import('../../../resources/desktop-extension/chatgpt-provider.mjs')
            syncRegistered ??= chatGptProviderSync(
              (provider) => services.modelRuntime.registerNativeProvider(provider),
              (id) => services.modelRuntime.unregisterProvider(id),
              () => chatGpt.list(),
              (id, modelId, init) => chatGpt.fetchResponses(id, modelId, init)
            )
          }
          await syncRegistered()
        }
      : undefined
    await syncChatGpt?.()
    const freeModels = this.freeModels
    let registeredFreeModels = ''
    const syncFreeModels = freeModels
      ? async (id?: string, restore = false) => {
          if (id && !restore) await freeModels.assertSelectable(id)
          const registration = await freeModels.registration(restore ? id : undefined)
          const stamp = JSON.stringify(registration)
          if (registration && stamp !== registeredFreeModels) {
            services.modelRuntime.registerProvider(FREE_PROVIDER_KEY, registration)
            registeredFreeModels = stamp
          }
        }
      : undefined
    let model: PiModelLike | undefined
    if (input.provider && input.modelId) {
      model = services.modelRuntime.getModel(input.provider, input.modelId)
    }

    const intended = input.provider
      ? { provider: input.provider, modelId: input.modelId }
      : (sessionManager.buildSessionContext().model ?? {
          provider: settingsManager.getDefaultProvider(),
          modelId: settingsManager.getDefaultModel()
        })
    if (intended.provider && unavailableKeys.has(intended.provider))
      throw new AgentError('The saved API key is unavailable for the selected provider')
    if (intended.provider === FREE_PROVIDER_KEY) {
      await syncFreeModels?.(intended.modelId, Boolean(input.sessionId))
      model = services.modelRuntime.getModel(FREE_PROVIDER_KEY, intended.modelId ?? '')
      if (!model) throw new AgentError('Pi could not restore the free model.')
    }
    if (intended.provider?.startsWith(CHATGPT_PROVIDER_PREFIX)) {
      model = services.modelRuntime.getModel(intended.provider, intended.modelId ?? '')
      if (!model || !(await chatGpt?.hasSelectableModel(intended.provider, model.id)))
        throw new AgentError('ChatGPT model is unavailable. Select another model to continue.')
    }
    const createdId = !input.sessionId && !sessionStartEvent ? sessionManager.getSessionId() : undefined
    const references = new SessionReferenceAccess(
      this.sessions,
      () => sessionManager.getSessionId(),
      sessionCwd,
      () => inner.getActiveToolNames().includes(SESSION_REFERENCE_TOOL),
      async (id) => this.registry.get(id)?.inner.sessionManager.getLeafId(),
      createdId ? { id: createdId, file: sessionManager.getSessionFile() } : undefined
    )
    const { session: inner } = await sdk.createAgentSessionFromServices({
      services,
      sessionManager,
      ...(sessionStartEvent ? { sessionStartEvent } : {}),
      customTools: [
        ...((await this.workspace?.customTools?.(sessionCwd, sessionManager.getSessionId())) ?? []),
        references.tool()
      ],
      ...(model ? { model } : {}),
      ...(input.thinkingLevel
        ? { thinkingLevel: resolveModelThinkingLevel(input.thinkingLevel, model) }
        : {})
    })

    const nativeRuntime = new sdk.AgentSessionRuntime(inner, services, async (target) => {
      const next = await this.construct(
        sdk,
        target.sessionManager,
        {
          ...input,
          cwd: target.cwd,
          sessionId: undefined,
          message: undefined,
          provider: inner.model?.provider,
          modelId: inner.model?.id,
          thinkingLevel: inner.thinkingLevel,
          customToolNames: undefined,
          toolNames: inner.getActiveToolNames()
        },
        lockKey,
        target.sessionStartEvent
      )
      return {
        session: next.session.inner,
        services: next.services,
        diagnostics: next.services.diagnostics,
        extensionsResult: next.session.inner.resourceLoader.getExtensions()
      }
    })
    const realSessionId = inner.sessionId
    const wrapper = new AgentSessionWrapper(
      inner,
      systemPromptController,
      async (entryId) => {
        const result = await nativeRuntime.fork(entryId)
        return {
          cancelled: result.cancelled,
          ...(result.cancelled
            ? {}
            : {
                newSessionId: nativeRuntime.session.sessionId,
                newSessionFile: nativeRuntime.session.sessionFile
              })
        }
      },
      syncChatGpt,
      syncFreeModels,
      references
    )
    nativeRuntime.setBeforeSessionInvalidate(() => wrapper.detach())
    wrapper.setWorkspacePromptProvider(() => this.workspace?.getPrompt?.(realSessionId) ?? null)
    wrapper.start()

    const realSessionFile = inner.sessionFile
    if (realSessionFile && input.sessionId) this.sessions.cachePath(realSessionId, realSessionFile)

    wrapper.onDestroy(() => {
      this.registry.delete(realSessionId)
      this.broadcastRunning()
    })
    wrapper.onEvent((event) => {
      if (event.type === 'agent_end') this.sessions.invalidate()
      for (const listener of this.globalAgentEventListeners) {
        try {
          listener(event)
        } catch (error) {
          log.agent.error('failed to deliver runtime agent event:', error)
        }
      }
      for (const listener of this.sessionListeners.get(realSessionId) ?? []) {
        try {
          listener(event)
        } catch (error) {
          log.agent.error('failed to deliver runtime session event:', error)
        }
      }
      this.broadcastEvent(realSessionId, event)
      if (isRunningStateEvent(event.type)) this.broadcastRunning()
    })
    this.registry.set(realSessionId, wrapper)
    try {
      this.assertOpen()
      await inner.bindExtensions({
        mode: 'rpc',
        onError: (error) => log.agent.error('Pi extension error:', error),
        commandContextActions: {
          waitForIdle: () => inner.waitForIdle(),
          newSession: (options) => nativeRuntime.newSession(options),
          fork: (entryId, options) => nativeRuntime.fork(entryId, options),
          switchSession: (file, options) => nativeRuntime.switchSession(file, options),
          navigateTree: (targetId, options) => inner.navigateTree(targetId, options),
          reload: () => inner.reload()
        }
      })
      await this.applyStartupTools(wrapper, input, true)
    } catch (error) {
      await wrapper.shutdown()
      throw error
    }
    this.broadcastRunning()
    void lockKey
    return { session: wrapper, realSessionId, services }
  }

  private broadcastEvent(sessionId: string, event: AgentEvent): void {
    this.eventBatcher.push({ sessionId, event })
  }

  private readonly eventBatcher = new AgentEventBatcher((batch: AgentEventBatch) => {
    const win = this.getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    try {
      win.webContents.send(IPC_EVENT.agentEvent, batch)
    } catch (error) {
      log.agent.error('failed to send agent event:', error)
    }
  })

  private broadcastRunning(): void {
    const win = this.getWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
    try {
      win.webContents.send(IPC_EVENT.agentRunning, { ids: this.listRunning() })
    } catch (error) {
      log.agent.error('failed to send running ids:', error)
    }
  }
}

function thinkingRejectsForcedToolChoice(
  payload: unknown,
  model: PiModelLike | null | undefined
): boolean {
  if (model?.api !== 'openai-completions' || !payload || typeof payload !== 'object') return false
  let deepseekFormat =
    model.compat && 'thinkingFormat' in model.compat && model.compat.thinkingFormat === 'deepseek'
  if (!deepseekFormat && model.baseUrl) {
    try {
      deepseekFormat = new URL(model.baseUrl).hostname.toLowerCase() === 'api.deepseek.com'
    } catch {
      /* Non-URL endpoints retain their declared compatibility. */
    }
  }
  if (!deepseekFormat) return false
  const record = payload as Record<string, unknown>
  const thinking = record.thinking as { type?: unknown } | null | undefined
  // DeepSeek defaults to enabled even when an older custom model omits the thinking field.
  return thinking?.type !== 'disabled' && record.reasoning_effort !== 'none'
}

function requireToolChoice(payload: unknown, api: string | undefined): unknown {
  if (!payload || typeof payload !== 'object') return payload
  const record = payload as Record<string, unknown>
  if (
    api === 'openai-completions' ||
    api === 'openai-responses' ||
    api === 'azure-openai-responses' ||
    api === 'openai-codex-responses'
  ) {
    return Array.isArray(record.tools) && record.tools.length
      ? { ...record, tool_choice: 'required' }
      : payload
  }
  if (api === 'anthropic-messages') {
    return Array.isArray(record.tools) && record.tools.length
      ? { ...record, tool_choice: { type: 'any' } }
      : payload
  }
  if (api === 'google-generative-ai' || api === 'google-vertex') {
    const config = record.config
    if (!config || typeof config !== 'object') return payload
    const configRecord = config as Record<string, unknown>
    if (!Array.isArray(configRecord.tools) || !configRecord.tools.length) return payload
    return {
      ...record,
      config: {
        ...configRecord,
        toolConfig: { functionCallingConfig: { mode: 'ANY' } }
      }
    }
  }
  return payload
}
