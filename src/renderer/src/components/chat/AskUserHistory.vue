<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronRight, MessageCircleQuestion } from '@lucide/vue'
import type { ToolCallContent, ToolResultMessage } from '@shared/types/workspace'
import { askResultSchema, normalizeQuestions } from '@shared/schemas/ask-user'

const props = defineProps<{
  block: ToolCallContent
  result?: ToolResultMessage
  running?: boolean
}>()
const { t } = useI18n()
const result = computed(() => {
  const message = props.result
  if (!message || message.isError) return null
  const details = (message.details as { askUser?: unknown } | undefined)?.askUser
  try {
    const content = message.content.find((part) => part.type === 'text')
    return askResultSchema.parse(details ?? JSON.parse(content?.text ?? ''))
  } catch {
    return null
  }
})
const status = computed(() => {
  if (result.value) return result.value.status
  if (!props.result && props.running) return 'waiting'
  const text = props.result?.content.find((part) => part.type === 'text')?.text
  return text && /cancelled|canceled|aborted/i.test(text) ? 'cancelled' : 'interrupted'
})
const entries = computed(() => {
  if (result.value?.answers.length)
    return result.value.answers.map((answer) => ({
      title: answer.title,
      text: answer.skipped
        ? t('askUser.skipped')
        : [...answer.selectedOptions.map((option) => option.label), answer.customAnswer]
            .filter(Boolean)
            .join('\n')
    }))
  try {
    return normalizeQuestions(props.block.input).map((question) => ({
      title: question.title,
      text: t(`askUser.${status.value}`)
    }))
  } catch {
    return []
  }
})
</script>
<template>
  <details
    v-if="status !== 'waiting'"
    class="ask-surface ask-history"
    data-testid="ask-history"
    :data-status="status"
  >
    <summary class="ask-head">
      <MessageCircleQuestion :size="16" aria-hidden="true" />
      <strong>{{ t(`askUser.${status}`) }}</strong>
      <span class="ask-muted truncate">{{ entries[0]?.title }}</span>
      <span v-if="entries.length > 1" class="ask-key">{{ entries.length }}</span>
      <ChevronRight :size="15" class="ask-chevron ml-auto shrink-0" aria-hidden="true" />
    </summary>
    <dl>
      <template v-for="(entry, index) in entries" :key="index">
        <dt>{{ entry.title }}</dt>
        <dd>{{ entry.text }}</dd>
      </template>
    </dl>
    <slot />
  </details>
</template>
