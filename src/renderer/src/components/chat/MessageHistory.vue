<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { BookOpen, Brain, CircleAlert, Image, LoaderCircle, Terminal, Wrench } from '@lucide/vue'
import AssistantTurn from './AssistantTurn.vue'
import HistoryTurn from './HistoryTurn.vue'
import type { HarnessRun } from '@shared/types/harness'
import type { AssistantMessage } from '@shared/types/workspace'
import { toolOutcome } from './tool-outcome'
import {
  buildMessagePresentation,
  groupConversationTurns,
  historyRenderKey,
  withLiveMessage,
  withLiveConversation,
  type ConversationItem,
  toolActivityKind,
  toolActivityTarget,
  type ActivityKind,
  type HistoryItem
} from './message-activity'

// Keep persisted presentation independent of live token deltas.
const props = defineProps<{
  runs?: HarnessRun[]
  items: HistoryItem[]
  userName: string
  assistantName: string
  waiting?: boolean
  running?: boolean
  generatingImage?: boolean
  liveMessage?: AssistantMessage | null
}>()
const { t } = useI18n()
const revealed = ref(new Set<string>())
const persistedPresentation = computed(() => buildMessagePresentation(props.items))
const presentation = computed(() => withLiveMessage(persistedPresentation.value, props.liveMessage))
const persistedConversation = computed(() =>
  groupConversationTurns(persistedPresentation.value.items)
)
const conversation = computed(() =>
  withLiveConversation(persistedConversation.value, persistedPresentation.value, props.liveMessage)
)
// Keep the recent exchanges interactive from the first paint, including live output.
const deferredCount = computed(() => {
  const count = persistedConversation.value.length
  return count > 120 ? count - 24 : 0
})
const durations = computed(() => {
  const durations = new Map<string, number | null>()
  for (const run of props.runs ?? []) {
    if (!run.anchorEntryId) continue
    const key = `turn:${run.anchorEntryId}`
    if (durations.has(key)) continue
    durations.set(
      key,
      run.finishedAt != null && run.finishedAt >= run.startedAt
        ? Math.max(0, run.finishedAt - run.startedAt - (run.userWaitMs ?? 0))
        : null
    )
  }
  return durations
})
const lastTurn = computed(() =>
  conversation.value.at(-1)?.type === 'turn' ? conversation.value.at(-1)?.key : null
)
// A normal Native final reply is evidence that execution continued after a
// failed step. Neither idle state nor arbitrary assistant text proves this.
const finalReplies = computed(
  () =>
    new Set(
      props.items
        .filter(
          ({ message }) =>
            message.role === 'assistant' &&
            message.stopReason === 'stop' &&
            !message.errorMessage &&
            !message.content.some((block) => block.type === 'toolCall') &&
            message.content.some((block) => block.type === 'text' && block.text.trim())
        )
        .map((item) => item.key)
    )
)

function summarize(
  presentation: ReturnType<typeof buildMessagePresentation>,
  conversation: readonly ConversationItem[],
  running: boolean | undefined
) {
  const endedGroups = new Set<string>()
  for (const turn of conversation) {
    if (turn.type !== 'turn') continue
    let ended = false
    for (const item of [...turn.items].reverse()) {
      if (item.type === 'message' && finalReplies.value.has(item.key)) ended = true
      if (item.type === 'activity' && ended) endedGroups.add(item.key)
    }
  }
  const summaries = new Map<
    string,
    {
      text: string
      target: string
      icon: typeof Wrench
      running: boolean
      error: boolean
      warning: boolean
      note: string
      outcome: string
      thinkingOnly: boolean
    }
  >()
  for (const group of presentation.items) {
    if (group.type !== 'activity') continue
    const counts = new Map<ActivityKind, number>()
    let target = ''
    let activeKind: ActivityKind | null = null
    let failures = 0
    let noMatches = 0
    let complete = true
    for (const item of group.items) {
      const message = item.message
      if (message.role === 'assistant') {
        for (const block of message.content) {
          if (block.type === 'thinking') {
            if (!counts.has('thinking')) counts.set('thinking', 1)
          } else if (block.type === 'toolCall') {
            const kind = toolActivityKind(block.toolName)
            counts.set(kind, (counts.get(kind) ?? 0) + 1)
            const result = presentation.results.get(item.key)?.get(block.toolCallId)
            const outcome = toolOutcome(block, result?.message)
            failures += Number(outcome === 'error')
            noMatches += Number(outcome === 'no-match')
            complete &&= Boolean(result)
            if (running && presentation.pending.get(block.toolCallId) === item.key) {
              activeKind = kind
              target = toolActivityTarget(block) || block.toolName
            }
          }
        }
      } else if (message.role === 'toolResult') {
        const kind = toolActivityKind(message.toolName ?? '')
        counts.set(kind, (counts.get(kind) ?? 0) + 1)
        const outcome = toolOutcome(undefined, message)
        failures += Number(outcome === 'error')
        noMatches += Number(outcome === 'no-match')
      } else if (message.role === 'bashExecution') {
        counts.set('command', (counts.get('command') ?? 0) + 1)
        const outcome = toolOutcome(
          {
            type: 'toolCall',
            toolCallId: '',
            toolName: 'bash',
            input: { command: message.command }
          },
          {
            role: 'toolResult',
            toolCallId: '',
            content: [{ type: 'text', text: message.output }],
            isError:
              message.cancelled === true ||
              (message.exitCode !== undefined && message.exitCode !== 0),
            details: { exitCode: message.exitCode, cancelled: message.cancelled }
          }
        )
        failures += Number(outcome === 'error')
        noMatches += Number(outcome === 'no-match')
      }
    }
    if (counts.size > 1) counts.delete('thinking')
    const thinkingOnly = counts.has('thinking')
    const lastEntry = group.items.at(-1)
    if (
      running &&
      group === presentation.items.at(-1) &&
      lastEntry?.streaming &&
      lastEntry.message.role === 'assistant' &&
      lastEntry.message.content.at(-1)?.type === 'thinking'
    ) {
      activeKind = 'thinking'
      target = ''
    }
    const warning = failures > 0 && complete && endedGroups.has(group.key)
    const error = failures > 0 && !warning
    const note = failures
      ? warning
        ? t('workspace.activity.endedWithErrors', { count: failures })
        : t('workspace.activity.failedSteps', { count: failures })
      : noMatches
        ? t('workspace.activity.emptySearches', { count: noMatches })
        : ''
    const text = activeKind
      ? t(`workspace.activity.running.${activeKind}`)
      : [...counts]
          .map(
            ([kind, count]) =>
              `${t(`workspace.activity.${complete ? 'done' : 'pending'}.${kind}`)}${count > 1 ? ` · ${count}` : ''}`
          )
          .join(' · ')
    const icon = activeKind
      ? LoaderCircle
      : failures
        ? CircleAlert
        : counts.has('command')
          ? Terminal
          : counts.has('read') || counts.has('search')
            ? BookOpen
            : counts.has('thinking')
              ? Brain
              : Wrench
    summaries.set(group.key, {
      text,
      target,
      icon,
      running: Boolean(activeKind),
      error,
      warning,
      note,
      thinkingOnly,
      outcome: warning
        ? 'completed-with-errors'
        : error
          ? 'error'
          : activeKind
            ? 'running'
            : noMatches
              ? 'no-match'
              : 'success'
    })
  }
  return summaries
}
const persistedSummaries = computed(() =>
  summarize(persistedPresentation.value, persistedConversation.value, props.running)
)
const summaries = computed(() => {
  const last = conversation.value.at(-1)
  if (!props.liveMessage || last?.type !== 'turn') return persistedSummaries.value
  return summarize({ ...presentation.value, items: last.items }, [last], props.running)
})
</script>

<template>
  <HistoryTurn
    v-for="(turn, index) in conversation"
    :key="historyRenderKey(turn, index)"
    :defer="index < deferredCount"
    :tail="index >= persistedConversation.length - 2"
    :turn="turn"
    :duration-ms="durations.get(turn.key)"
    :user-name="userName"
    :assistant-name="assistantName"
    :waiting="waiting && lastTurn === turn.key"
    :running="running && !generatingImage && lastTurn === turn.key"
    :is-last="lastTurn === turn.key"
    :presentation="lastTurn === turn.key ? presentation : persistedPresentation"
    :summaries="lastTurn === turn.key ? summaries : persistedSummaries"
    :revealed="revealed"
    @reveal="revealed.add($event)"
  />
  <AssistantTurn
    v-if="!lastTurn && running"
    data-chat-tail
    :assistant-name="assistantName"
    text=""
    :waiting="waiting"
    :streaming="!generatingImage"
  >
    <div
      v-if="generatingImage"
      data-testid="chat-image-generating"
      role="status"
      class="flex aspect-[8/7] w-full max-w-[320px] flex-col items-center justify-center gap-3 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
    >
      <Image aria-hidden="true" class="size-8 text-[var(--text-tertiary)]" :stroke-width="1.5" />
      <div class="flex items-center gap-2 text-[13px]">
        <LoaderCircle aria-hidden="true" class="size-3.5 motion-safe:animate-spin" />
        {{ t('workspace.imageGenerating') }}
      </div>
    </div>
  </AssistantTurn>
</template>
