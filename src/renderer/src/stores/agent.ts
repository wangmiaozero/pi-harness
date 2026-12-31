import { FREE_PROVIDER_KEY } from '@shared/providers/free-models'
import { useCompactionStore } from './compaction'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { indexBranchSiblings } from '@shared/workspace/session-tree'
import type {
  AgentEvent,
  AgentImageAttachment,
  PromptAgentInput,
  AgentMessage,
  AgentStateSnapshot,
  ImageContent,
  SessionDetail,
  SessionStats,
  TextContent,
  ToolEntry
} from '@shared/types/workspace'
import type { ImageModelRequest } from '@shared/ipc/api-types'
import {
  INITIAL_STREAMING_STATE,
  assistantHasRenderableContent,
  streamReducer,
  type StreamingState
} from '@shared/workspace/streaming-message'
import { normalizeToolCalls } from '@shared/workspace/normalize'
import type { ClientAssistantMessageEvent } from '@shared/workspace/agent-event-wire'
import { normalizeAgentEventEnvelopes } from '@shared/workspace/agent-event-wire'
import { callApi, getApi, getErrorMessage } from '@renderer/composables/useApi'
import { toComposerThinkingLevel } from '@shared/constants/index'
import { resolveThinkingLevel } from '@shared/thinking/levels'
import { inspectRuntimeError, runtimeEventError } from '@shared/workspace/runtime-error'
import {
  DEFAULT_TOOL_PRESET,
  getPresetFromTools,
  getToolNamesForPreset,
  type ToolPreset
} from '@shared/workspace/tool-presets'
import type { PermissionMode } from '@shared/workspace/permission-mode'
import { useModelsStore } from './models'
import { useChatGptAccounts } from './chatgpt-accounts'
import { useSessionStore } from './sessions'
import { useWorkspaceStore } from './workspace'
import { useSettingsStore } from './settings'
import {
  forgetComposerCache,
  hydrateComposerSelections,
  rememberComposerCache,
  type ComposerSelection
} from './composer-cache'
import { rasterizeSvgImageResult } from '@renderer/utils/svg-rasterize'
import { imageErrorMessage } from '@renderer/features/image-studio/image-errors'
import { useImageStudio } from '@renderer/features/image-studio/store'
import { userInputText as userText } from '@shared/workspace/session-input'
import { parseSkillInvocation } from '@shared/skills/skill-invocation'
import { formatProjectReferencePrompt, promptReference } from '@shared/workspace/project-reference'
import { agentModeDirective } from '@shared/workspace/agent-mode'

/** One composer send, spelled by field name so callers never count positions. */
export interface SendAgentRequest {
  sessionId: string | null
  cwd: string | null
  message: string
  preset: ToolPreset
  images?: AgentImageAttachment[]
  displayMessage?: string
  permissionMode?: PermissionMode
  busyBehavior?: 'steer' | 'followUp'
  projectReferences?: PromptAgentInput['projectReferences']
}

export const useAgentStore = defineStore('agent', () => {
  const messages = shallowRef<AgentMessage[]>([])
  const entryIds = shallowRef<string[]>([])
  const entryParents = shallowRef<Record<string, string | null>>({})
  const branchSiblings = computed(() => indexBranchSiblings(entryParents.value))
  const streaming = shallowRef<StreamingState>(INITIAL_STREAMING_STATE)
  const state = shallowRef<AgentStateSnapshot | null>(null)
  const runningIds = ref<string[]>([])
  const tools = shallowRef<ToolEntry[]>([])
  const customToolNames = shallowRef<string[]>([])
  const toolsError = ref<string | null>(null)
  const toolsLoading = ref(false)
  const toolsKnown = ref(false)
  const toolUpdates = shallowRef(new Set<string>())
  let toolsRequest = 0
  const isApplyingTools = (sessionId: string | null) => toolUpdates.value.has(sessionId ?? '')
  const sessionStats = shallowRef<SessionStats | null>(null)
  const completionCount = ref(0)
  const error = ref<string | null>(null)
  const sending = ref(false)
  // True while the selected session's history is being read.
  const loadingSession = ref(false)
  const sendingSessionId = ref<string | null>(null)
  let loadedDetail: SessionDetail | null = null

  /**
   * Prompt with a safety net for the busy-start race: the state snapshot taken
   * right before can claim the session is idle while the runtime has already
   * begun a run (e.g. during `before_agent_start`), which makes a plain
   * `prompt()` reject with "Agent is already processing". Retry once with
   * `streamingBehavior: 'followUp'` so the message is queued instead of lost.
   */
  async function promptQueuedOrRetry(
    sessionId: string,
    message: string,
    images: AgentImageAttachment[],
    busyBehavior: 'steer' | 'followUp' = 'followUp',
    projectReferences?: PromptAgentInput['projectReferences']
  ): Promise<unknown> {
    try {
      return await callApi(() =>
        getApi().agent.prompt({
          sessionId,
          message,
          ...(images.length ? { images } : {}),
          ...(projectReferences ? { projectReferences } : {})
        })
      )
    } catch (e) {
      if (projectReferences?.items.some((item) => item.kind === 'session')) throw e
      if (!/already processing|streamingBehavior/i.test(getErrorMessage(e))) throw e
      return callApi(() =>
        getApi().agent.prompt({
          sessionId,
          message,
          streamingBehavior: busyBehavior,
          ...(images.length ? { images } : {}),
          ...(projectReferences ? { projectReferences } : {})
        })
      )
    }
  }
  let loadedStatsOverride: Partial<SessionStats> | null = null
  let loadedSessionId: string | null = null
  let loadGeneration = 0
  const viewGeneration = ref(0)
  const pendingSends = ref(new Map<symbol, string | null>())
  const temporaryOwners = new Map<string, symbol>()

  function updateSending() {
    sending.value = [...pendingSends.value.values()].includes(loadedSessionId)
    sendingSessionId.value = sending.value ? loadedSessionId : null
  }

  function beginSend(sessionId: string | null) {
    const workspace = useWorkspaceStore()
    const view = viewGeneration.value
    const workspaceView = workspace.viewGeneration
    const revision = workspace.draftRevision
    const binding = sessionId ? undefined : workspace.captureSessionBinding()
    const thinking = thinkingLevel.value
    const token = Symbol()
    if (sessionId) temporaryOwners.delete(sessionId)
    pendingSends.value.set(token, sessionId)
    updateSending()
    const current = () =>
      view === viewGeneration.value &&
      workspaceView === workspace.viewGeneration &&
      (sessionId !== null || revision === workspace.draftRevision) &&
      (loadedSessionId === null || loadedSessionId === pendingSends.value.get(token))
    // Drafts share a null ID. Stop showing this send on a replacement draft.
    const stopWatching = sessionId
      ? undefined
      : watch(
          [viewGeneration, () => workspace.viewGeneration],
          () => {
            if (pendingSends.value.get(token) !== null) return
            pendingSends.value.delete(token)
            updateSending()
          },
          { flush: 'sync', once: true }
        )
    if (current()) error.value = null
    return {
      current,
      binding,
      thinking,
      created(id: string) {
        if (current() && loadedSessionId === null) loadedSessionId = id
        pendingSends.value.set(token, id)
        temporaryOwners.set(id, token)
        updateSending()
      },
      rollback(id: string, deleteEmptySession = false) {
        if (temporaryOwners.get(id) !== token) return
        if (deleteEmptySession && transientSessionIds.has(id)) {
          void getApi().sessions.delete(id).catch(() => undefined)
        }
        if (loadedSessionId === id) loadedSessionId = null
        transientSessionIds.delete(id)
        composerSelections.delete(id)
        useSessionStore().removeTransientSession(id)
      },
      finish() {
        stopWatching?.()
        const id = pendingSends.value.get(token)
        if (id && temporaryOwners.get(id) === token) temporaryOwners.delete(id)
        pendingSends.value.delete(token)
        updateSending()
      }
    }
  }

  let activityRevision = 0
  const composerSelections = new Map<string, ComposerSelection>()
  const configuredToolPreset = () =>
    useSettingsStore().settings?.defaultToolPreset ?? DEFAULT_TOOL_PRESET
  const lastComposer = hydrateComposerSelections(composerSelections, configuredToolPreset())
  const thinkingLevel = ref(lastComposer.thinkingLevel)
  const toolPreset = ref<ToolPreset>(lastComposer.toolPreset)
  const transientSessionIds = new Set<string>()
  const optimisticUserMessages = new Set<AgentMessage>()
  const pendingReferencePrompts = new WeakMap<AgentMessage, string>()
  function matchesPendingPrompt(optimistic: AgentMessage, persisted: AgentMessage): boolean {
    const expected = pendingReferencePrompts.get(optimistic)
    return expected === undefined
      ? sameUserPrompt(optimistic, persisted)
      : persisted.role === 'user' &&
          composerHistoryText(userText(persisted)) === expected &&
          userImageCount(optimistic) === userImageCount(persisted)
  }
  let unsubEvent: (() => void) | null = null
  let unsubRunning: (() => void) | null = null

  function setupListeners() {
    unsubEvent?.()
    unsubRunning?.()
    unsubEvent = getApi().on('agent-event', (payload) => {
      for (const body of normalizeAgentEventEnvelopes(payload)) {
        if (!body.sessionId || !body.event) continue
        activityRevision += 1
        if (body.event.type === 'agent_start') {
          runningIds.value = [...new Set([...runningIds.value, body.sessionId])]
        } else if (['agent_settled', 'prompt_done', 'prompt_error'].includes(body.event.type)) {
          runningIds.value = runningIds.value.filter((id) => id !== body.sessionId)
        }
        if (body.event.type === 'agent_end') void syncPersistedSession(body.sessionId)
        if (isCompactionSettleEvent(body.event.type)) {
          void flushQueuedCompaction(body.sessionId)
        }
        if (body.sessionId !== loadedSessionId) continue
        if (['agent_settled', 'prompt_done', 'prompt_error'].includes(body.event.type)) {
          if (state.value)
            state.value = { ...state.value, isPromptRunning: false, isStreaming: false }
          streaming.value = { ...streaming.value, isStreaming: false }
        }
        if (body.event.type === 'prompt_done') {
          const completionError =
            body.event.success === false
              ? inspectRuntimeError(body.event.errorMessage ?? 'Agent error').userMessage
              : undefined
          if (body.event.success === false) {
            error.value =
              inspectRuntimeError(body.event.errorMessage ?? 'Agent error').kind === 'aborted'
                ? null
                : (completionError ?? 'Agent error')
            streaming.value = streamReducer(streaming.value, { type: 'end' })
          } else {
            completionCount.value += 1
          }
          void syncPersistedSession(body.sessionId, completionError)
        }
        applyEvent(body.event)
      }
    })
    unsubRunning = getApi().on('agent-running', (payload) => {
      const body = payload as { ids?: string[] }
      activityRevision += 1
      const previous = runningIds.value
      runningIds.value = body.ids ?? []
      for (const sessionId of previous) {
        if (!runningIds.value.includes(sessionId)) {
          void flushQueuedCompaction(sessionId)
        }
      }
    })
    return () => {
      unsubEvent?.()
      unsubRunning?.()
    }
  }

  function applyEvent(event: AgentEvent) {
    switch (event.type) {
      case 'agent_start':
        streaming.value = streamReducer(streaming.value, { type: 'start' })
        break
      case 'message_start': {
        const msg = event.message as AgentMessage | undefined
        if (msg?.role === 'assistant') {
          streaming.value = streamReducer(streaming.value, { type: 'snapshot', message: msg })
        }
        break
      }
      case 'message_update': {
        const previous = streaming.value
        const delta = event.assistantMessageEvent as ClientAssistantMessageEvent | undefined
        if (delta) streaming.value = streamReducer(streaming.value, { type: 'delta', event: delta })
        // A text_start snapshot may already contain the next delta. Recover from
        // a snapshot only if the reducer couldn't apply the event (e.g. after reload).
        if (streaming.value !== previous) break
        const snapshot = event.message as AgentMessage | undefined
        if (
          snapshot?.role === 'assistant' &&
          assistantHasRenderableContent(snapshot) &&
          !assistantHasRenderableContent(streaming.value.streamingMessage)
        ) {
          streaming.value = streamReducer(streaming.value, { type: 'snapshot', message: snapshot })
        }
        break
      }
      case 'message_end': {
        const completed = event.message as AgentMessage | undefined
        if (completed && completed.role !== 'user') {
          const live = streaming.value.streamingMessage
          const stored =
            completed.role === 'assistant' &&
            !assistantHasRenderableContent(completed) &&
            live &&
            assistantHasRenderableContent(live)
              ? live
              : completed
          messages.value = [...messages.value, normalizeToolCalls(stored)]
          if (stored.role === 'assistant' && stored.errorMessage) {
            const info = inspectRuntimeError(stored.errorMessage)
            error.value = info.kind === 'aborted' ? null : info.userMessage
          }
        } else if (completed?.role === 'user') {
          // Native system/tool messages can arrive after the optimistic user
          // message, so reconcile the pending message rather than the list tail.
          const pendingIndex = messages.value.findIndex(
            (message) =>
              optimisticUserMessages.has(message) && matchesPendingPrompt(message, completed)
          )
          if (pendingIndex >= 0) {
            optimisticUserMessages.delete(messages.value[pendingIndex])
            messages.value = messages.value.map((message, index) =>
              index === pendingIndex ? completed : message
            )
          } else {
            const existingIndex = messages.value.findIndex(
              (message) =>
                !optimisticUserMessages.has(message) &&
                completed.timestamp !== undefined &&
                message.timestamp === completed.timestamp &&
                sameUserPrompt(message, completed)
            )
            messages.value =
              existingIndex < 0
                ? [...messages.value, completed]
                : messages.value.map((message, index) =>
                    index === existingIndex ? completed : message
                  )
          }
        }
        loadedStatsOverride = null
        refreshLocalStats()
        streaming.value = streamReducer(streaming.value, { type: 'end' })
        break
      }
      case 'prompt_error': {
        const info = inspectRuntimeError(event.errorMessage ?? 'Agent error')
        error.value = info.kind === 'aborted' ? null : info.userMessage
        streaming.value = streamReducer(streaming.value, { type: 'end' })
        break
      }
      case 'compaction_start':
      case 'auto_compaction_start':
      case 'smart_compaction_start':
      case 'compaction_end':
      case 'auto_compaction_end':
      case 'smart_compaction_end':
      case 'agent_end':
      case 'agent_settled':
        void reconcile(loadedSessionId)
        break
      default:
        break
    }
  }

  function load(sessionId: string | null) {
    viewGeneration.value += 1
    return refreshSession(sessionId)
  }

  async function refreshSession(sessionId: string | null) {
    loadingSession.value = sessionId !== null
    const pending = loadSession(sessionId)
    const generation = loadGeneration
    try {
      await pending
    } finally {
      // A load that a newer one superseded must not clear that newer load's state.
      if (loadGeneration === generation) loadingSession.value = false
    }
  }

  async function loadSession(sessionId: string | null) {
    const sameSession = sessionId === loadedSessionId
    const previousPersisted = new Set(
      sameSession
        ? messages.value
            .filter((message) => message.role === 'user' && !optimisticUserMessages.has(message))
            .map(userEventKey)
        : []
    )
    if (!sameSession) optimisticUserMessages.clear()
    const preserveStream =
      sessionId !== null && sessionId === loadedSessionId && streaming.value.isStreaming
    const generation = ++loadGeneration
    loadedSessionId = sessionId
    updateSending()
    error.value = null
    if (!sameSession) {
      // Per-session snapshots belong to the previously loaded conversation;
      // dropping them keeps busy/streaming UI from leaking across switches.
      messages.value = []
      entryIds.value = []
      entryParents.value = {}
      state.value = null
      tools.value = []
      customToolNames.value = []
      toolsError.value = null
      toolsLoading.value = false
      toolsKnown.value = false
      sessionStats.value = null
    }
    if (!preserveStream) streaming.value = INITIAL_STREAMING_STATE
    if (!sessionId) {
      optimisticUserMessages.clear()
      messages.value = []
      entryIds.value = []
      entryParents.value = {}
      state.value = null
      tools.value = []
      sessionStats.value = null
      loadedDetail = null
      loadedStatsOverride = null
      applyComposerSelection(readLastComposerPrefs())
      return
    }
    const savedSelection = composerSelections.get(sessionId)
    if (savedSelection) applyComposerSelection(savedSelection)
    else {
      thinkingLevel.value = 'auto'
      toolPreset.value = configuredToolPreset()
    }
    // A renderer reload can restore a live question before its first JSONL index refresh.
    const selectedSession = useSessionStore().current
    if (
      transientSessionIds.has(sessionId) ||
      (selectedSession?.id === sessionId && selectedSession.transient)
    ) {
      await reconcile(sessionId, !savedSelection, generation, !sameSession)
      if (isCurrentLoad(sessionId, generation) && !composerSelections.has(sessionId)) {
        rememberComposerSelection(sessionId)
      }
      return
    }
    const before = new Set(sameSession ? messages.value : [])
    const detail = await callApi(() => getApi().sessions.get(sessionId))
    if (!isCurrentLoad(sessionId, generation)) return
    loadedDetail = detail
    loadedStatsOverride = null
    // Native events can land while the snapshot is read; keep those the snapshot missed.
    const arrived = sameSession
      ? messages.value.filter(
          (message) =>
            !before.has(message) &&
            !optimisticUserMessages.has(message) &&
            !detail.context.messages.some((persisted) => sameMessage(persisted, message))
        )
      : []
    const pending = messages.value.filter((message) => optimisticUserMessages.has(message))
    optimisticUserMessages.clear()
    // A history refresh can race a queued prompt or its native message_end.
    // Consume matching pending submissions once, retaining those not persisted yet.
    for (const persisted of detail.context.messages) {
      if (previousPersisted.has(userEventKey(persisted))) continue
      const index = pending.findIndex((message) => matchesPendingPrompt(message, persisted))
      if (index >= 0) pending.splice(index, 1)
    }
    for (const message of pending) optimisticUserMessages.add(message)
    messages.value = [...detail.context.messages, ...arrived, ...pending]
    entryIds.value = detail.context.entryIds
    entryParents.value = detail.context.entryParents ?? {}
    if (!savedSelection) {
      thinkingLevel.value = toComposerThinkingLevel(detail.context.thinkingLevel)
    }
    refreshLocalStats()
    await reconcile(sessionId, !savedSelection, generation, !sameSession)
    if (
      isCurrentLoad(sessionId, generation) &&
      !streaming.value.isStreaming &&
      !runningIds.value.includes(sessionId) &&
      !state.value?.isPromptRunning &&
      !state.value?.isStreaming &&
      !state.value?.isCompacting
    ) {
      const persistedError = runtimeEventError({
        type: 'message_end',
        message: messages.value.at(-1)
      })
      if (persistedError && !error.value) error.value = persistedError
    }
    if (isCurrentLoad(sessionId, generation) && !composerSelections.has(sessionId)) {
      rememberComposerSelection(sessionId)
    }
  }
  function adoptRunningSession(sessionId: string, cwd: string, instruction: string) {
    transientSessionIds.add(sessionId)
    viewGeneration.value += 1
    useSessionStore().addTransientSession(sessionId, cwd, instruction)
    loadedSessionId = sessionId
    updateSending()
    messages.value = [{ role: 'user', content: instruction, timestamp: Date.now() }]
    optimisticUserMessages.clear()
    optimisticUserMessages.add(messages.value[0])
    entryIds.value = []
    entryParents.value = {}
    loadedDetail = null
    loadedStatsOverride = null
  }

  async function reconcile(
    sessionId: string | null,
    initializeComposer = false,
    generation = loadGeneration,
    enteringSession = false
  ) {
    if (!sessionId) return
    const streamAtRequest = streaming.value
    const revision = activityRevision
    try {
      const [stateSnap, running] = await Promise.all([
        callApi(() => getApi().agent.state(sessionId)),
        callApi(() => getApi().agent.running())
      ])
      let snap = stateSnap
      if (!isCurrentLoad(sessionId, generation)) return
      if (revision === activityRevision) runningIds.value = running
      let listed: ToolEntry[] | null = null
      try {
        const saved = composerSelections.get(sessionId)
        if (
          saved?.toolPreset === 'custom' &&
          saved.customToolNames &&
          (enteringSession || !snap) &&
          !isBusy(sessionId) &&
          !toolUpdates.value.has(sessionId)
        ) {
          await callApi(() =>
            getApi().agent.start({ sessionId, customToolNames: saved.customToolNames })
          )
        }
        if (
          saved?.toolPreset &&
          saved.toolPreset !== 'custom' &&
          !snap &&
          enteringSession &&
          loadedDetail?.context.messages.length === 0 &&
          !toolUpdates.value.has(sessionId)
        ) {
          const toolNames = getToolNamesForPreset(saved.toolPreset)
          await callApi(() => getApi().agent.start({ sessionId, toolNames }))
        }
        if (!isCurrentLoad(sessionId, generation)) return
        listed = await refreshTools(sessionId)
        if (!isCurrentLoad(sessionId, generation)) return
        const stats = (await callApi(() =>
          getApi().agent.command(sessionId, { type: 'get_session_stats' })
        )) as Partial<SessionStats>
        if (!isCurrentLoad(sessionId, generation)) return
        loadedStatsOverride = stats
        sessionStats.value = deriveSessionStats(
          sessionId,
          messages.value,
          loadedDetail,
          loadedStatsOverride
        )
        if (!snap) snap = await callApi(() => getApi().agent.state(sessionId))
      } catch (cause) {
        if (isCurrentLoad(sessionId, generation) && !listed)
          toolsError.value = getErrorMessage(cause)
      }
      if (!isCurrentLoad(sessionId, generation)) return
      if (revision === activityRevision) state.value = snap
      // Runtime/tool discovery may finish after newer stream events have arrived.
      if (revision === activityRevision && streaming.value === streamAtRequest) {
        if (snap?.isStreaming) {
          streaming.value = { ...streaming.value, isStreaming: true }
        } else if (!snap?.isPromptRunning) {
          streaming.value = INITIAL_STREAMING_STATE
        }
      }
      const saved = composerSelections.get(sessionId)
      if (initializeComposer && !saved && snap?.thinkingLevel)
        thinkingLevel.value = toComposerThinkingLevel(snap.thinkingLevel)
      if (
        listed &&
        ((initializeComposer && !saved) ||
          (saved?.toolPreset === 'custom' && !saved.customToolNames))
      )
        toolPreset.value = getPresetFromTools(listed)
    } catch {
      if (isCurrentLoad(sessionId, generation)) state.value = null
    }
  }

  async function send(request: SendAgentRequest) {
    const {
      sessionId,
      cwd,
      message,
      preset,
      images = [],
      displayMessage = message,
      permissionMode,
      busyBehavior = 'followUp',
      projectReferences
    } = request
    // Queue entries are reactive. Send plain data across the Electron bridge.
    const references = projectReferences && {
      cwd: projectReferences.cwd,
      items: projectReferences.items.map(promptReference)
    }
    if ((!message.trim() && !images.length) || toolUpdates.value.has(sessionId ?? '')) return
    const submission = beginSend(sessionId)
    const imageBlocks: ImageContent[] = images.map((image) => ({
      type: 'image',
      data: image.data,
      mimeType: image.mimeType
    }))
    const optimisticText = projectReferences ? displayMessage : message
    const textBlocks: TextContent[] = optimisticText.trim()
      ? [{ type: 'text', text: optimisticText }]
      : []
    const optimistic: AgentMessage = {
      role: 'user',
      content: imageBlocks.length ? [...textBlocks, ...imageBlocks] : optimisticText,
      timestamp: Date.now()
    }
    // A session opened while the composer was unlocking must not take this message.
    const shownHere = submission.current()
    if (shownHere) {
      if (projectReferences) {
        pendingReferencePrompts.set(
          optimistic,
          composerHistoryText(formatProjectReferencePrompt(message, projectReferences.items).trim())
        )
      }
      optimisticUserMessages.add(optimistic)
      messages.value = [...messages.value, optimistic]
    }
    let createdSessionId: string | null = null
    try {
      if (!sessionId) {
        if (!cwd) throw new Error('No project cwd')
        const accountSelection = useChatGptAccounts()
        const freeModel = useModelsStore().draftFreeModel
        if (
          !freeModel &&
          accountSelection.useAccountDefault &&
          !accountSelection.draftModel &&
          getApi().accounts
        )
          await accountSelection.load()
        const accountDefault =
          freeModel || accountSelection.draftModel ? null : accountSelection.defaultDraftModel
        const accountModel = accountDefault ? null : accountSelection.effectiveDraftModel
        const started = await callApi(() =>
          getApi().agent.start({
            cwd,
            ...(freeModel ? { provider: FREE_PROVIDER_KEY, modelId: freeModel } : accountModel),
            ...(accountDefault
              ? { chatGptDefault: { id: accountDefault.provider, modelId: accountDefault.modelId } }
              : {}),
            toolNames: getToolNamesForPreset(preset === 'custom' ? configuredToolPreset() : preset),
            ...(submission.thinking !== 'auto'
              ? { thinkingLevel: resolveActivePiThinking(submission.thinking, Boolean(freeModel)) }
              : {}),
            ...(permissionMode ? { permissionMode } : {})
          })
        )
        submission.created(started.sessionId)
        if (submission.current()) toolPreset.value = preset
        transientSessionIds.add(started.sessionId)
        composerSelections.set(started.sessionId, {
          thinkingLevel: submission.thinking,
          toolPreset: preset
        })
        createdSessionId = started.sessionId
        useSessionStore().addTransientSession(
          started.sessionId,
          started.cwd,
          displayMessage.trim() || '[image]'
        )
        await promptQueuedOrRetry(started.sessionId, message, images, busyBehavior, references)
        void useWorkspaceStore().bindCurrentSession(started.sessionId, submission.binding)
        return started.sessionId
      }
      const snap = await callApi(() => getApi().agent.state(sessionId))
      // `status` also covers the run-start window where `isStreaming` and
      // `isPromptRunning` are both still false but the runtime refuses new runs.
      const isBusy =
        snap?.isStreaming ||
        snap?.isPromptRunning ||
        snap?.status === 'running' ||
        snap?.status === 'compacting'
      if (permissionMode && isBusy) {
        await callApi(() => getApi().agent.setPermissionMode(sessionId, permissionMode))
      }
      if (isBusy) {
        await callApi(() =>
          getApi().agent.prompt({
            sessionId,
            message,
            streamingBehavior: busyBehavior,
            ...(images.length ? { images } : {}),
            ...(references ? { projectReferences: references } : {})
          })
        )
      } else {
        const chosenTools = composerSelections.get(sessionId)?.customToolNames
        await callApi(() =>
          getApi().agent.start({
            sessionId,
            ...(permissionMode ? { permissionMode } : {}),
            ...(preset === 'custom'
              ? chosenTools
                ? { customToolNames: chosenTools }
                : {}
              : { toolNames: getToolNamesForPreset(preset) }),
            ...(submission.thinking !== 'auto'
              ? {
                  thinkingLevel: resolveActivePiThinking(
                    submission.thinking,
                    snap?.model?.provider === FREE_PROVIDER_KEY
                  )
                }
              : {})
          })
        )
        await promptQueuedOrRetry(sessionId, message, images, busyBehavior, references)
      }
      return sessionId
    } catch (e) {
      if (submission.current()) {
        error.value = imageErrorMessage(e, state.value?.model?.id ?? '')
        optimisticUserMessages.delete(optimistic)
        messages.value = messages.value.filter((message) => message !== optimistic)
      }
      if (createdSessionId) submission.rollback(createdSessionId, true)
      // Signal this send's own failure through a falsy return value so callers
      // such as the composer queue do not have to read the shared `error` slot,
      // which unrelated events of the same session also write.
      return null
    } finally {
      submission.finish()
    }
  }

  async function sendImage(
    sessionId: string | null,
    cwd: string | null,
    prompt: string,
    preset: ToolPreset,
    target: { providerKey: string; modelId: string },
    sourceImages: AgentImageAttachment[] = []
  ) {
    const text = prompt.trim()
    if (!text || sourceImages.length > 1) return null
    const submission = beginSend(sessionId)
    let committedSessionId: string | null = null
    const optimistic: AgentMessage = {
      role: 'user',
      content: [
        { type: 'text', text },
        ...sourceImages.map((image) => ({
          type: 'image' as const,
          data: image.data,
          mimeType: image.mimeType
        }))
      ],
      timestamp: Date.now()
    }
    // A session opened while the composer was unlocking must not take this message.
    if (submission.current()) messages.value = [...messages.value, optimistic]
    let createdSessionId: string | null = null
    try {
      const source = sourceImages[0]
      const sourceImage: ImageModelRequest['sourceImage'] = source
        ? {
            mimeType: source.mimeType as NonNullable<ImageModelRequest['sourceImage']>['mimeType'],
            base64: source.data,
            fileName: `source.${imageExtension(source.mimeType)}`
          }
        : undefined
      const invoked = await callApi(() =>
        getApi().models.invokeImage({
          providerKey: target.providerKey,
          modelId: target.modelId,
          prompt: text,
          size: '1024x1024',
          ...(sourceImage ? { sourceImage } : {})
        })
      )
      const result = await rasterizeSvgImageResult(invoked, '1024x1024')
      await useImageStudio().keep({
        prompt: text,
        modelId: result.fallbackModelId ?? target.modelId,
        base64: result.base64,
        mimeType: result.mimeType,
        origin: 'chat'
      })

      let activeSessionId = sessionId
      if (!activeSessionId) {
        if (!cwd) throw new Error('No project cwd')
        const started = await callApi(() =>
          getApi().agent.start({
            cwd,
            toolNames: getToolNamesForPreset(preset === 'custom' ? configuredToolPreset() : preset),
            ...(submission.thinking !== 'auto'
              ? { thinkingLevel: resolveActivePiThinking(submission.thinking) }
              : {})
          })
        )
        activeSessionId = started.sessionId
        submission.created(activeSessionId)
        createdSessionId = activeSessionId
        transientSessionIds.add(activeSessionId)
        composerSelections.set(activeSessionId, {
          thinkingLevel: submission.thinking,
          toolPreset: preset
        })
        useSessionStore().addTransientSession(activeSessionId, started.cwd, text)
      }

      const persisted = (await callApi(() =>
        getApi().agent.command(activeSessionId!, {
          type: 'append_external_image_result',
          prompt: text,
          provider: target.providerKey,
          modelId: result.fallbackModelId ?? target.modelId,
          sourceImages,
          resultImage: { type: 'image', data: result.base64, mimeType: result.mimeType }
        })
      )) as { userEntryId: string; assistantEntryId: string }
      committedSessionId = activeSessionId
      completionCount.value += 1
      if (createdSessionId) {
        void useWorkspaceStore().bindCurrentSession(createdSessionId, submission.binding)
      }
      const assistant: AgentMessage = {
        role: 'assistant',
        content: [{ type: 'image', data: result.base64, mimeType: result.mimeType }],
        provider: target.providerKey,
        model: result.fallbackModelId ?? target.modelId,
        stopReason: 'stop',
        timestamp: Date.now()
      }
      // Only the conversation the image was requested in, or its own new one, shows it.
      if (submission.current()) {
        messages.value = [...messages.value, assistant]
        entryIds.value = [...entryIds.value, persisted.userEntryId, persisted.assistantEntryId]
        loadedStatsOverride = null
        refreshLocalStats()
      }
      await syncPersistedSession(activeSessionId, undefined, submission.current)
      return activeSessionId
    } catch (cause) {
      // Once history is committed, a refresh failure must not invite a duplicate generation.
      if (committedSessionId) return committedSessionId
      if (submission.current()) {
        error.value = imageErrorMessage(cause, target.modelId)
        messages.value = messages.value.filter((message) => message !== optimistic)
      }
      if (createdSessionId) submission.rollback(createdSessionId)
      return null
    } finally {
      submission.finish()
    }
  }

  async function abort(sessionId: string | null) {
    const target = sessionId ?? loadedSessionId
    if (target) await callApi(() => getApi().agent.abort(target))
  }

  function isBusy(sessionId: string | null): boolean {
    if ([...pendingSends.value.values()].includes(sessionId)) return true
    if (!sessionId) return false
    if (runningIds.value.includes(sessionId)) return true
    if (loadedSessionId !== sessionId) return false
    return streaming.value.isStreaming || state.value?.isPromptRunning === true
  }

  async function compact(sessionId: string, instructions?: string) {
    error.value = null
    try {
      return (await callApi(() =>
        getApi().agent.command(sessionId, {
          type: 'compact',
          ...(instructions ? { customInstructions: instructions } : {})
        })
      )) as {
        cancelled?: boolean
        reason?: 'session-too-small' | 'already-compacted'
      } | null
    } catch (e) {
      error.value = getErrorMessage(e)
      return null
    }
  }

  async function setAutoCompaction(sessionId: string, enabled: boolean) {
    await callApi(() => getApi().agent.command(sessionId, { type: 'set_auto_compaction', enabled }))
    if (loadedSessionId === sessionId) await reconcile(sessionId)
  }

  function isSessionLoaded(sessionId: string) {
    return loadedSessionId === sessionId
  }

  function historyInputsFor(sessionId: string | null): string[] {
    if (!sessionId || loadedSessionId !== sessionId) return []
    const context = loadedDetail?.sessionId === sessionId ? loadedDetail.context : undefined
    const summaryIds = new Set(context?.branchSummaryIds)
    const summaries = new Set<AgentMessage>()
    if (context && summaryIds.size) {
      context.entryIds.forEach((id, index) => {
        if (summaryIds.has(id)) summaries.add(context.messages[index])
      })
    }
    const inputs = [...(context?.compactedUserInputs ?? [])]
    for (const message of messages.value) {
      if (message.role !== 'user' || optimisticUserMessages.has(message) || summaries.has(message))
        continue
      inputs.push(userText(message))
    }
    return inputs.map(composerHistoryText).filter(Boolean)
  }

  async function syncPersistedSession(
    sessionId: string,
    terminalError?: string,
    current = () => true
  ) {
    const sessions = useSessionStore()
    await sessions.refresh(true)
    if (!sessions.items.some((session) => session.id === sessionId && !session.transient)) return
    transientSessionIds.delete(sessionId)
    if (current() && loadedSessionId === sessionId) await refreshSession(sessionId)
    if (terminalError && loadedSessionId === sessionId) error.value = terminalError
  }

  async function setThinking(sessionId: string, level: string) {
    const previous = composerSelections.get(sessionId) ?? {
      thinkingLevel: thinkingLevel.value,
      toolPreset: toolPreset.value
    }
    thinkingLevel.value = level
    rememberComposerSelection(sessionId)
    if (level === 'auto') return
    try {
      await callApi(() =>
        getApi().agent.command(sessionId, {
          type: 'set_thinking_level',
          level: resolveActivePiThinking(level)
        })
      )
    } catch (cause) {
      composerSelections.set(sessionId, previous)
      if (loadedSessionId === sessionId) applyComposerSelection(previous)
      throw cause
    }
  }

  async function refreshTools(sessionId: string, reconnect = false): Promise<ToolEntry[] | null> {
    const generation = loadGeneration
    const request = isCurrentLoad(sessionId, generation) ? ++toolsRequest : -1
    const current = () => toolsRequest === request && isCurrentLoad(sessionId, generation)
    if (current()) toolsLoading.value = true
    try {
      if (reconnect) await restoreCustomRuntime(sessionId)
      const listed = (await callApi(() =>
        getApi().agent.command(sessionId, { type: 'get_tools' })
      )) as ToolEntry[]
      if (current()) {
        tools.value = listed
        toolsKnown.value = true
        toolsError.value = null
      }
      return listed
    } catch (cause) {
      if (current()) {
        toolsKnown.value = false
        toolsError.value = getErrorMessage(cause)
      }
      return null
    } finally {
      if (current()) toolsLoading.value = false
    }
  }

  async function setTools(sessionId: string, preset: ToolPreset, names?: string[]) {
    if (toolUpdates.value.has(sessionId)) return
    toolUpdates.value = new Set(toolUpdates.value).add(sessionId)
    try {
      const previous = composerSelections.get(sessionId)
      let savedCustom = previous?.customToolNames
      let applied: ToolEntry[] | void = undefined
      if (preset === 'custom') {
        const listed = await refreshTools(sessionId)
        if (!listed) return
        if (loadedSessionId !== sessionId) return
        if (names) {
          savedCustom = [...new Set(names)]
        } else {
          savedCustom ??= listed.filter((tool) => tool.active).map((tool) => tool.name)
        }
        const available = new Set(
          listed.filter((tool) => tool.available !== false).map((tool) => tool.name)
        )
        const selected = savedCustom.filter(
          (name) => available.has(name) || !previous?.customToolNames?.includes(name)
        )
        applied = await callApi(() =>
          getApi().harness.setTools(sessionId, selected, { custom: true })
        )
      } else {
        await callApi(() =>
          getApi().agent.command(sessionId, {
            type: 'set_tools',
            toolNames: getToolNamesForPreset(preset)
          })
        )
      }

      const next = {
        thinkingLevel: composerSelections.get(sessionId)?.thinkingLevel ?? thinkingLevel.value,
        toolPreset: preset,
        ...(savedCustom ? { customToolNames: savedCustom } : {})
      }
      composerSelections.set(sessionId, next)
      rememberComposerCache(sessionId, next)
      if (loadedSessionId === sessionId) {
        applyComposerSelection(next)
        if (applied) {
          ++toolsRequest
          tools.value = applied
          toolsKnown.value = true
          toolsLoading.value = false
          toolsError.value = null
        } else await refreshTools(sessionId)
      }
    } catch (cause) {
      if (loadedSessionId === sessionId) {
        await refreshTools(sessionId)
        if (loadedSessionId === sessionId) toolsError.value = getErrorMessage(cause)
      }
    } finally {
      const pending = new Set(toolUpdates.value)
      pending.delete(sessionId)
      toolUpdates.value = pending
    }
  }

  async function restoreCustomRuntime(sessionId: string) {
    const saved = composerSelections.get(sessionId)
    if (saved?.toolPreset !== 'custom' || !saved.customToolNames) return
    const runtime = await callApi(() => getApi().agent.state(sessionId))
    if (!runtime)
      await callApi(() =>
        getApi().agent.start({ sessionId, customToolNames: saved.customToolNames })
      )
  }

  async function setModel(sessionId: string, provider: string, modelId: string) {
    await restoreCustomRuntime(sessionId)
    await callApi(() => getApi().agent.command(sessionId, { type: 'set_model', provider, modelId }))
    const snapshot = await callApi(() => getApi().agent.state(sessionId))
    if (loadedSessionId === sessionId) state.value = snapshot
  }

  async function navigate(sessionId: string, targetId: string) {
    await callApi(() => getApi().agent.command(sessionId, { type: 'navigate_tree', targetId }))
    await load(sessionId)
  }

  async function fork(sessionId: string, entryId: string) {
    const result = (await callApi(() =>
      getApi().agent.command(sessionId, { type: 'fork', entryId })
    )) as { cancelled?: boolean; newSessionId?: string }
    return result
  }

  const activePreset = () => toolPreset.value

  function rememberComposerSelection(sessionId: string | null) {
    const selection = {
      thinkingLevel: thinkingLevel.value,
      toolPreset: toolPreset.value,
      customToolNames: sessionId ? composerSelections.get(sessionId)?.customToolNames : undefined
    }
    if (sessionId) composerSelections.set(sessionId, selection)
    rememberComposerCache(sessionId, selection)
  }

  function initializeNewSession(sessionId: string) {
    const selection = { thinkingLevel: thinkingLevel.value, toolPreset: configuredToolPreset() }
    composerSelections.set(sessionId, selection)
    rememberComposerCache(sessionId, selection)
  }

  function applyComposerSelection(selection: ComposerSelection) {
    thinkingLevel.value = selection.thinkingLevel
    toolPreset.value = selection.toolPreset
    customToolNames.value = selection.customToolNames ?? []
  }

  function readLastComposerPrefs(): ComposerSelection {
    return hydrateComposerSelections(composerSelections, configuredToolPreset())
  }

  function forgetComposerSelection(sessionId: string) {
    composerSelections.delete(sessionId)
    forgetComposerCache(sessionId)
  }

  function isCurrentLoad(sessionId: string, generation: number) {
    return loadedSessionId === sessionId && loadGeneration === generation
  }

  function refreshLocalStats() {
    if (!loadedSessionId) {
      sessionStats.value = null
      return
    }
    sessionStats.value = deriveSessionStats(
      loadedSessionId,
      messages.value,
      loadedDetail,
      loadedStatsOverride ?? undefined
    )
  }

  return {
    messages,
    entryIds,
    entryParents,
    branchSiblings,
    streaming,
    state,
    runningIds,
    tools,
    customToolNames,
    toolsError,
    isApplyingTools,
    toolsLoading,
    toolsKnown,
    refreshTools,
    thinkingLevel,
    toolPreset,
    sessionStats,
    completionCount,
    error,
    viewGeneration,
    sending,
    sendingSessionId,
    loadingSession,
    setupListeners,
    load,
    adoptRunningSession,
    initializeNewSession,
    reconcile,
    send,
    sendImage,
    abort,
    isBusy,
    compact,
    setAutoCompaction,
    isSessionLoaded,
    historyInputsFor,
    rememberComposerSelection,
    forgetComposerSelection,
    setThinking,
    setTools,
    setModel,
    navigate,
    fork,
    activePreset
  }
})

function imageExtension(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg'
  if (mimeType === 'image/webp') return 'webp'
  return 'png'
}

function flushQueuedCompaction(sessionId: string): void {
  void useCompactionStore().flushPending(sessionId)
}

function resolveActivePiThinking(level: string, useFreeModel = false): string {
  if (useFreeModel) return resolveThinkingLevel({ requested: level })
  const models = useModelsStore()
  const model = models.items.find(
    (item) =>
      item.modelId === models.active.modelId && item.providerId === models.active.providerKey
  )
  return resolveThinkingLevel({
    requested: level,
    supportedLevels: model?.thinkingLevels
  })
}

function isCompactionSettleEvent(type: string): boolean {
  return (
    type === 'prompt_done' ||
    type === 'prompt_error' ||
    type === 'agent_end' ||
    type === 'agent_settled' ||
    type === 'compaction_end' ||
    type === 'auto_compaction_end' ||
    type === 'smart_compaction_end'
  )
}

/**
 * Pi appends image resize metadata to persisted prompts. Only ignore that
 * generated suffix for image messages; ordinary user-authored text is retained.
 */

function userImageCount(message: AgentMessage): number {
  if (message.role !== 'user') return 0
  return Array.isArray(message.content)
    ? message.content.filter((block) => block.type === 'image').length
    : 0
}

function sameUserPrompt(left: AgentMessage, right: AgentMessage): boolean {
  return (
    left.role === 'user' &&
    right.role === 'user' &&
    userText(left) === userText(right) &&
    userImageCount(left) === userImageCount(right)
  )
}

function sameMessage(left: AgentMessage, right: AgentMessage): boolean {
  if (left.role === 'user' || right.role === 'user')
    return userEventKey(left) === userEventKey(right)
  if (left.role !== right.role) return false
  if (left.timestamp !== undefined && right.timestamp !== undefined)
    return left.timestamp === right.timestamp
  return JSON.stringify(left) === JSON.stringify(right)
}

function userEventKey(message: AgentMessage): string | null {
  return message.role === 'user'
    ? JSON.stringify([message.timestamp, userText(message), userImageCount(message)])
    : null
}

export function composerHistoryText(value: string): string {
  const stripMode = (text: string) => {
    for (const mode of ['plan', 'goal'] as const) {
      const prefix = agentModeDirective(mode)!
      if (text === prefix || text.startsWith(`${prefix}\n\n`))
        return text.slice(prefix.length).trim()
    }
    return text
  }
  const text = stripMode(value)
  const skill = parseSkillInvocation(text)
  if (!skill) return text
  const prompt = stripMode(skill.prompt)
  return prompt ? `@${skill.name} ${prompt}` : `@${skill.name}`
}

function deriveSessionStats(
  sessionId: string,
  messages: AgentMessage[],
  detail: SessionDetail | null,
  raw?: Partial<SessionStats>
): SessionStats {
  const fallback = {
    userMessages: 0,
    assistantMessages: 0,
    toolCalls: 0,
    toolResults: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    cost: 0
  }
  for (const message of messages) {
    if (message.role === 'user') fallback.userMessages += 1
    if (message.role === 'toolResult') fallback.toolResults += 1
    if (message.role !== 'assistant') continue
    fallback.assistantMessages += 1
    fallback.toolCalls += message.content.filter((block) => block.type === 'toolCall').length
    const usage = message.usage
    if (!usage) continue
    fallback.tokens.input += usage.input ?? 0
    fallback.tokens.output += usage.output ?? 0
    fallback.tokens.cacheRead += usage.cacheRead ?? 0
    fallback.tokens.cacheWrite += usage.cacheWrite ?? 0
    fallback.cost += usage.cost?.total ?? 0
  }
  fallback.tokens.total =
    fallback.tokens.input +
    fallback.tokens.output +
    fallback.tokens.cacheRead +
    fallback.tokens.cacheWrite

  const rawTokens = raw?.tokens
  const numberOr = (value: unknown, defaultValue: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : defaultValue
  const tokens = {
    input: numberOr(rawTokens?.input, fallback.tokens.input),
    output: numberOr(rawTokens?.output, fallback.tokens.output),
    cacheRead: numberOr(rawTokens?.cacheRead, fallback.tokens.cacheRead),
    cacheWrite: numberOr(rawTokens?.cacheWrite, fallback.tokens.cacheWrite),
    total: 0
  }
  tokens.total = numberOr(
    rawTokens?.total,
    tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite
  )

  return {
    sessionFile: raw?.sessionFile || detail?.filePath || undefined,
    sessionId: raw?.sessionId || sessionId,
    sessionName: raw?.sessionName || detail?.info?.name || undefined,
    userMessages: numberOr(raw?.userMessages, fallback.userMessages),
    assistantMessages: numberOr(raw?.assistantMessages, fallback.assistantMessages),
    toolCalls: numberOr(raw?.toolCalls, fallback.toolCalls),
    toolResults: numberOr(raw?.toolResults, fallback.toolResults),
    totalMessages: numberOr(raw?.totalMessages, messages.length),
    tokens,
    cost: numberOr(raw?.cost, fallback.cost),
    totalActiveMs: numberOr(raw?.totalActiveMs, detail?.totalActiveMs ?? 0)
  }
}
