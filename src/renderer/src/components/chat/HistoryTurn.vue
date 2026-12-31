<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatSkillInvocationSummary } from '@shared/skills/skill-invocation'
import { messageTextContent } from './conversation-minimap'
import { scheduleHistoryTurn, vChatTail } from './history-render'
import { ChevronRight, Wrench } from '@lucide/vue'
import {
  historyRenderKey,
  type ConversationItem,
  type HistoryItem,
  type buildMessagePresentation
} from './message-activity'
import MessageView from './MessageView.vue'
import AssistantTurn from './AssistantTurn.vue'
const props = defineProps<{
  defer?: boolean
  tail: boolean
  durationMs?: number | null
  turn: ConversationItem
  userName: string
  assistantName: string
  waiting?: boolean
  running?: boolean
  isLast: boolean
  presentation: ReturnType<typeof buildMessagePresentation>
  revealed: Set<string>
  summaries: Map<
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
  >
}>()
const previewNode = ref<HTMLElement | null>(null)
const ready = ref(!props.defer || typeof IntersectionObserver === 'undefined')
const preview = computed(() => {
  if (ready.value || !props.defer) return null
  const turn = props.turn
  if (turn.type === 'message') {
    const message = turn.item.message
    if (message.role !== 'user') return null
    if (
      typeof message.content !== 'string' &&
      (message.content.length !== 1 || message.content[0].type !== 'text')
    )
      return null
    return {
      id: turn.key,
      role: 'user',
      text: formatSkillInvocationSummary(messageTextContent(message))
    }
  }
  const reply = turn.items.find((item) => item.type === 'message')
  if (!turn.text || !reply || reply.item.fileChanges || reply.item.streaming) return null
  const message = reply.item.message
  if (
    message.role !== 'assistant' ||
    message.errorMessage ||
    message.content.some((block) => block.type !== 'text') ||
    turn.items.some((item) => item.type === 'message' && item !== reply)
  )
    return null
  return { id: reply.key, role: 'assistant', text: turn.text }
})
watch(previewNode, (node, _, onCleanup) => {
  if (node)
    onCleanup(
      scheduleHistoryTurn(node, () => {
        ready.value = true
      })
    )
  else ready.value = true
})
const processOpen = ref(false)
const openGroups = new Set<string>()
const hasGroupedActivity = computed(
  () =>
    props.turn.type === 'turn' &&
    props.turn.items.some(
      (item) => item.type === 'activity' && !props.summaries.get(item.key)?.thinkingOnly
    )
)
function duration(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
const emit = defineEmits<{ reveal: [key: string] }>()
function toggle(key: string, event: Event) {
  if ((event.target as HTMLDetailsElement).open) {
    openGroups.add(key)
    emit('reveal', key)
  } else {
    openGroups.delete(key)
  }
}
watch(
  () => props.durationMs != null,
  (settled) => {
    if (
      settled &&
      props.turn.type === 'turn' &&
      props.turn.items.some(
        (item) =>
          item.type === 'activity' &&
          openGroups.has(item.key) &&
          !props.summaries.get(item.key)?.thinkingOnly
      )
    ) {
      processOpen.value = true
    }
  }
)
function activityEntryKey(entry: HistoryItem): string {
  const message = entry.message
  const call =
    message.role === 'assistant'
      ? message.content.find((block) => block.type === 'toolCall')
      : undefined
  return call?.toolCallId ? `call:${call.toolCallId}` : entry.key
}
</script>
<template>
  <article
    v-if="preview"
    ref="previewNode"
    class="message-hud mb-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed"
    :data-minimap-id="preview.id"
    :data-message-role="preview.role"
  >
    <p class="text-xs text-[var(--text-tertiary)]">
      {{ preview.role === 'user' ? userName : assistantName }}
    </p>
    <p>{{ preview.text }}</p>
  </article>
  <MessageView
    v-else-if="turn.type === 'message'"
    v-chat-tail="tail"
    :data-minimap-id="turn.key"
    :message="turn.item.message"
    :entry-id="turn.item.entryId"
    :user-name="userName"
    :assistant-name="assistantName"
  />
  <AssistantTurn
    v-else
    v-chat-tail="tail"
    :assistant-name="assistantName"
    :text="turn.text"
    :waiting="waiting"
    :streaming="running && isLast"
  >
    <component
      :is="hasGroupedActivity ? 'button' : 'p'"
      v-if="durationMs != null"
      :type="hasGroupedActivity ? 'button' : undefined"
      data-testid="assistant-turn-duration"
      :aria-expanded="hasGroupedActivity ? processOpen : undefined"
      class="mb-3 flex w-full items-center gap-2 border-b border-[var(--border-subtle)] pb-2 text-left text-xs text-[var(--text-tertiary)]"
      :class="{ 'hover:text-[var(--text-primary)]': hasGroupedActivity }"
      @click="hasGroupedActivity && (processOpen = !processOpen)"
    >
      {{ $t('workspace.turnElapsed', { duration: duration(durationMs) })
      }}<ChevronRight
        v-if="hasGroupedActivity"
        aria-hidden="true"
        class="size-3.5"
        :class="{ 'rotate-90': processOpen }"
      />
    </component>
    <template v-for="(item, index) in turn.items" :key="historyRenderKey(item, index)">
      <MessageView
        v-if="item.type === 'message'"
        :data-minimap-id="item.key"
        :message="item.item.message"
        :entry-id="item.item.entryId"
        :user-name="userName"
        :assistant-name="assistantName"
        :file-changes="item.item.fileChanges"
        :tool-results="presentation.results.get(item.key)"
        :pending-tool-calls="presentation.pending"
        :activity-running="running"
        :streaming="item.item.streaming"
        :embedded="item.item.message.role === 'assistant'"
      />
      <details
        v-else
        v-show="summaries.get(item.key)?.thinkingOnly || durationMs == null || processOpen"
        :open="!summaries.get(item.key)?.thinkingOnly && durationMs != null && processOpen"
        class="activity-group mb-4"
        data-testid="message-activity"
        :data-outcome="summaries.get(item.key)?.outcome"
        @toggle.self="toggle(item.key, $event)"
      >
        <summary
          class="activity-group-summary"
          :class="{
            'activity-group-error': summaries.get(item.key)?.error,
            'activity-group-warning': summaries.get(item.key)?.warning
          }"
        >
          <component
            :is="summaries.get(item.key)?.icon"
            aria-hidden="true"
            class="size-3.5 shrink-0"
            :class="{ 'animate-spin': summaries.get(item.key)?.running }"
          />
          <span class="min-w-0 truncate">{{ summaries.get(item.key)?.text }}</span>
          <span
            v-if="summaries.get(item.key)?.target"
            class="min-w-0 truncate text-[var(--text-tertiary)]"
            >{{ summaries.get(item.key)?.target }}</span
          >
          <span v-if="summaries.get(item.key)?.note" class="shrink-0"
            >· {{ summaries.get(item.key)?.note }}</span
          >
          <ChevronRight aria-hidden="true" class="group-chevron size-3 shrink-0" />
        </summary>
        <div v-if="revealed.has(item.key)" class="activity-group-content">
          <MessageView
            v-for="entry in item.items"
            :key="activityEntryKey(entry)"
            :message="entry.message"
            :entry-id="entry.entryId"
            :user-name="userName"
            :assistant-name="assistantName"
            :tool-results="presentation.results.get(entry.key)"
            :pending-tool-calls="presentation.pending"
            :activity-running="running"
            :streaming="entry.streaming"
            inline-thinking
            embedded
          />
        </div>
      </details>
    </template>
  </AssistantTurn>
</template>
<style scoped>
.activity-group {
  min-width: 0;
}
.activity-group-summary {
  display: flex;
  min-width: 0;
  min-height: 32px;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  list-style: none;
}
.activity-group-summary::-webkit-details-marker {
  display: none;
}
.activity-group-summary:hover {
  color: var(--text-primary);
}
.activity-group-summary:focus-visible {
  outline: none;
  border-radius: var(--radius-xs);
  box-shadow: var(--focus-ring);
}
.group-chevron {
  color: var(--text-tertiary);
}
.activity-group[open] > summary .group-chevron {
  transform: rotate(90deg);
}
.activity-group-content {
  margin: 2px 14px 10px 21px;
  padding-left: 13px;
  border-left: 1px solid var(--border-subtle);
}
.activity-group-content :deep(.assistant-message-body) {
  padding: 0;
}
.activity-group-content :deep(.message-hud:last-child) {
  margin-bottom: 0;
}
.activity-group-error {
  color: var(--danger);
}
.activity-group-warning {
  color: var(--warning);
}
</style>
