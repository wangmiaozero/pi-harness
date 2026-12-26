import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { DraftProjectReference } from '../components/chat/composer-mention'
import type { AgentImageAttachment, PromptAgentInput } from '@shared/types/workspace'
import type { AgentMode } from '@shared/workspace/agent-mode'
import type { ToolPreset } from '@shared/workspace/tool-presets'
import { useAgentStore } from './agent'
import { usePermissionStore } from './permission'
import type { ChatDraftImage } from './workspace'

/** What the user typed, kept so a queued item can be moved back into the composer. */
export interface QueuedComposerDraft {
  text: string
  skill: string | null
  images: ChatDraftImage[]
  mode: AgentMode
  references?: { cwd: string; items: DraftProjectReference[] }
}

/** The prompt exactly as it will be sent to Pi. */
export interface QueuedComposerRequest {
  runtimeText: string
  displayText: string
  images: AgentImageAttachment[]
  preset: ToolPreset
  projectReferences?: PromptAgentInput['projectReferences']
}

export interface QueuedComposerMessage {
  id: string
  draft: QueuedComposerDraft
  request: QueuedComposerRequest
}

export const useComposerQueueStore = defineStore('composerQueue', () => {
  const agent = useAgentStore()
  const permission = usePermissionStore()
  const queues = ref<Record<string, QueuedComposerMessage[]>>({})
  const pausedSessions = ref<Record<string, true>>({})
  const failures = ref<Record<string, string>>({})
  const editing = new Set<string>()

  function isEditing(sessionId: string | null) {
    return Boolean(sessionId && editing.has(sessionId))
  }

  function cancelEdit(sessionId: string, resume = true) {
    if (!editing.delete(sessionId)) return
    delete failures.value[sessionId]
    if (resume) void drain(sessionId)
  }

  function hasFailure(sessionId: string | null) {
    return Boolean(sessionId && failures.value[sessionId])
  }

  const dispatching = new Set<string>()
  // Busy state last seen per queued session. Recorded at enqueue time so a run
  // that ends before the watcher flushes still counts as a finished run.
  const observedBusy = new Map<string, boolean>()
  let nextId = 0

  function itemsFor(sessionId: string | null): QueuedComposerMessage[] {
    return sessionId ? (queues.value[sessionId] ?? []) : []
  }

  function isPaused(sessionId: string | null): boolean {
    return Boolean(sessionId && (failures.value[sessionId] || pausedSessions.value[sessionId]) && itemsFor(sessionId).length)
  }

  function setItems(sessionId: string, items: QueuedComposerMessage[]) {
    const next = { ...queues.value }
    if (items.length) next[sessionId] = items
    else delete next[sessionId]
    queues.value = next
  }

  function setPaused(sessionId: string, paused: boolean) {
    if (Boolean(pausedSessions.value[sessionId]) === paused) return
    const next = { ...pausedSessions.value }
    if (paused) next[sessionId] = true
    else delete next[sessionId]
    pausedSessions.value = next
  }

  function enqueue(
    sessionId: string,
    draft: QueuedComposerDraft,
    request: QueuedComposerRequest
  ): QueuedComposerMessage {
    const item: QueuedComposerMessage = { id: `queued-${++nextId}`, draft, request }
    if (!observedBusy.has(sessionId)) observedBusy.set(sessionId, agent.isBusy(sessionId))
    const items = itemsFor(sessionId)
    if (editing.delete(sessionId)) {
      delete failures.value[sessionId]
      setItems(sessionId, [item, ...items])
    } else setItems(sessionId, [...items, item])
    setPaused(sessionId, false)
    void drain(sessionId)
    return item
  }

  function remove(sessionId: string, id: string, action: 'edit' | 'send' | 'delete' = 'delete'): QueuedComposerMessage | undefined {
    const items = itemsFor(sessionId)
    const item = items.find((entry) => entry.id === id)
    if (item)
      setItems(
        sessionId,
        items.filter((entry) => entry !== item)
      )
    if (item && failures.value[sessionId] === id) {
      if (action === 'edit') editing.add(sessionId)
      else {
        delete failures.value[sessionId]
        if (action === 'delete') void drain(sessionId)
      }
    }
    return item
  }

  /** Stopping a run keeps the queue but does not start the next item on its own. */
  function pause(sessionId: string | null) {
    if (sessionId && itemsFor(sessionId).length) setPaused(sessionId, true)
  }

  async function dispatch(
    sessionId: string,
    item: QueuedComposerMessage,
    busyBehavior: 'steer' | 'followUp'
  ): Promise<boolean> {
    dispatching.add(sessionId)
    let sent: string | null | undefined
    try {
      sent = await agent.send({
        sessionId,
        cwd: null,
        message: item.request.runtimeText,
        preset: item.request.preset,
        images: item.request.images,
        displayMessage: item.request.displayText,
        permissionMode: permission.modeFor(sessionId),
        busyBehavior,
        projectReferences: item.request.projectReferences
      })
    } catch {
      // A thrown send is this send's own failure; do not read the shared error,
      // which unrelated events of the same session also write.
      sent = undefined
    } finally {
      dispatching.delete(sessionId)
    }
    if (sent) return true
    failures.value[sessionId] = item.id
    setItems(sessionId, [item, ...itemsFor(sessionId)])
    return false
  }

  /** Sends a queued item right away: it steers a running task or starts a new one. */
  async function runNow(sessionId: string, id: string): Promise<boolean> {
    if (dispatching.has(sessionId) || agent.isApplyingTools(sessionId)) return false
    if (!itemsFor(sessionId).some((item) => item.id === id)) return false
    cancelEdit(sessionId, false)
    if (failures.value[sessionId] && failures.value[sessionId] !== id) return false
    const item = remove(sessionId, id, 'send')
    if (!item) return false
    setPaused(sessionId, false)
    return dispatch(sessionId, item, agent.isBusy(sessionId) ? 'steer' : 'followUp')
  }

  async function drain(sessionId: string) {
    if (
      dispatching.has(sessionId) ||
      failures.value[sessionId] ||
      pausedSessions.value[sessionId] ||
      agent.isBusy(sessionId) ||
      agent.isApplyingTools(sessionId)
    )
      return
    const [item] = itemsFor(sessionId)
    if (!item) return
    remove(sessionId, item.id)
    await dispatch(sessionId, item, 'followUp')
  }

  const busyBySession = computed(() =>
    Object.fromEntries(Object.keys(queues.value).map((id) => [id, agent.isBusy(id)]))
  )
  watch(busyBySession, (now) => {
    for (const sessionId of observedBusy.keys())
      if (!(sessionId in now)) observedBusy.delete(sessionId)
    for (const [sessionId, busy] of Object.entries(now)) {
      const wasBusy = observedBusy.get(sessionId)
      observedBusy.set(sessionId, busy)
      if (busy && wasBusy === false) setPaused(sessionId, false)
      else if (!busy && wasBusy === true) void drain(sessionId)
    }
  })

  return { queues, isEditing, cancelEdit, hasFailure, itemsFor, isPaused, enqueue, remove, pause, runNow }
})
