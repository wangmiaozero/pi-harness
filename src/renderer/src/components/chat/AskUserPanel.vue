<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, ChevronUp, CornerDownLeft, MessageCircleQuestion, X } from '@lucide/vue'
import Button from '@renderer/components/ui/Button.vue'
import { OTHER_ID, MAX_ANSWER, validChoice } from '@shared/schemas/ask-user'
import { answerFor, useAskUserStore, type AskDraft } from '@renderer/stores/ask-user'

const props = defineProps<{ draft: AskDraft; active: boolean }>()
const { t } = useI18n()
const store = useAskUserStore()
const titleId = useId()
const instructionId = useId()
const panel = ref<HTMLElement>()
const body = ref<HTMLElement>()
const editor = ref<HTMLTextAreaElement>()
const draft = props.draft
const questions = draft.request.questions
const question = computed(() => questions[draft.step])
const choice = computed(() => draft.choices[draft.step])
const multiple = computed(() => question.value.selectionMode === 'multiple')
const last = computed(() => draft.step === questions.length - 1)
const picked = (id: string) => choice.value.selectedOptionIds.includes(id)
const letter = (index: number) => String.fromCharCode(65 + index)
const valid = computed(() =>
  validChoice(question.value, answerFor({ ...choice.value, skipped: false }))
)
const tooLong = computed(() => choice.value.customAnswer.length > MAX_ANSWER)
const touched = ref(false)
const focused = ref(0)
const composing = ref(false)

function resize() {
  const field = editor.value
  if (!field) return
  field.style.height = 'auto'
  field.style.height = field.scrollHeight + 2 + 'px'
}
function focusOption(index: number) {
  focused.value = index
  const option = body.value?.querySelectorAll<HTMLElement>('[data-ask-option]')[index]
  option?.focus({ preventScroll: true })
  option?.scrollIntoView({ block: 'nearest' })
}
function focusCustom() {
  resize()
  editor.value?.focus({ preventScroll: true })
  editor.value?.scrollIntoView({ block: 'nearest' })
}
watch(
  () => [draft.step, draft.collapsed, props.active],
  async () => {
    touched.value = false
    composing.value = false
    await nextTick()
    if (!props.active || !panel.value) return
    if (draft.collapsed) {
      panel.value.querySelector('button')?.focus({ preventScroll: true })
      return
    }
    if (body.value) body.value.scrollTop = 0
    focused.value = Math.max(
      0,
      question.value.options.findIndex((o) => picked(o.optionId))
    )
    if (picked(OTHER_ID)) focusCustom()
    else panel.value.focus({ preventScroll: true })
  },
  { immediate: true }
)

function select(index: number) {
  if (draft.sending) return
  const id = question.value.options[index].optionId
  const answer = choice.value
  answer.skipped = false
  if (!multiple.value) answer.selectedOptionIds = [id]
  else if (picked(id)) answer.selectedOptionIds = answer.selectedOptionIds.filter((v) => v !== id)
  else answer.selectedOptionIds.push(id)
  touched.value = false
  if (id === OTHER_ID && picked(id)) void nextTick(focusCustom)
  else focusOption(index)
}

async function advance(skip = false) {
  if (draft.sending || composing.value) return
  if (!skip && !valid.value) {
    touched.value = true
    return
  }
  choice.value.skipped = skip
  if (!last.value) draft.step++
  else await store.submit(draft)
}

function keydown(event: KeyboardEvent) {
  if (event.isComposing || composing.value || event.keyCode === 229 || draft.sending) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key === 'Escape' && !draft.collapsed) {
    event.preventDefault()
    draft.collapsed = true
    return
  }
  if (draft.collapsed) return
  const target = event.target as HTMLElement
  if (target === editor.value) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (!event.repeat) void advance()
    }
    return
  }
  if (event.key === 'Tab' || event.shiftKey) return
  if (target.closest('button:not([data-ask-option])')) return
  const length = question.value.options.length
  const index = event.key.toUpperCase().charCodeAt(0) - 65
  if (/^[a-z]$/i.test(event.key) && index < length) {
    event.preventDefault()
    if (!event.repeat) select(index)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const offset = event.key === 'ArrowDown' ? 1 : -1
    focusOption(
      target === panel.value
        ? offset === 1
          ? 0
          : length - 1
        : (focused.value + offset + length) % length
    )
  } else if (event.key === ' ') {
    event.preventDefault()
    if (!event.repeat) select(focused.value)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    if (!event.repeat) void advance()
  }
}
</script>

<template>
  <section
    ref="panel"
    class="ask-surface ask-panel"
    tabindex="-1"
    data-testid="ask-user"
    :aria-label="t('askUser.heading')"
    :aria-busy="draft.sending"
    @keydown.stop="keydown"
  >
    <button
      v-if="draft.collapsed"
      type="button"
      class="ask-head ask-reopen"
      :aria-label="t('askUser.reopen')"
      data-testid="ask-reopen"
      aria-expanded="false"
      @click="draft.collapsed = false"
    >
      <MessageCircleQuestion aria-hidden="true" :size="17" />{{ t('askUser.waiting') }}
      <ChevronUp class="ml-auto" aria-hidden="true" :size="16" />
    </button>
    <template v-else>
      <header class="ask-head">
        <span class="ask-symbol"><MessageCircleQuestion aria-hidden="true" :size="16" /></span>
        <strong>{{ t('askUser.heading') }}</strong>
        <span class="ask-muted ask-status">{{ t('askUser.name') }}</span>
        <span class="ask-muted ml-auto tabular-nums"
          >{{ draft.step + 1 }} / {{ questions.length }}</span
        >
        <button
          type="button"
          class="ask-close"
          data-testid="ask-collapse"
          :aria-label="t('askUser.collapse')"
          :title="t('askUser.collapse')"
          @click="draft.collapsed = true"
        >
          <X aria-hidden="true" :size="16" />
        </button>
      </header>
      <div ref="body" :key="question.questionId" class="ask-body">
        <h2 :id="titleId" aria-live="polite">{{ question.title }}</h2>
        <p v-if="question.description" class="ask-muted ask-context">{{ question.description }}</p>
        <p :id="instructionId" class="ask-muted ask-instruction">
          {{ t(multiple ? 'askUser.multiple' : 'askUser.single') }}
        </p>
        <div
          :role="multiple ? 'group' : 'radiogroup'"
          :aria-labelledby="titleId"
          :aria-describedby="instructionId"
          class="ask-options"
        >
          <button
            v-for="(option, index) in question.options"
            :key="option.optionId"
            type="button"
            class="ask-option"
            :data-ask-option="option.optionId"
            :role="multiple ? 'checkbox' : 'radio'"
            :tabindex="multiple || focused === index ? 0 : -1"
            :aria-checked="picked(option.optionId)"
            :disabled="draft.sending"
            @focus="focused = index"
            @click="select(index)"
          >
            <span aria-hidden="true" class="ask-key">{{ letter(index) }}</span>
            <span class="ask-copy">
              <span>{{ option.optionId === OTHER_ID ? t('askUser.other') : option.label }}</span>
              <small v-if="option.optionId === OTHER_ID || option.description" class="ask-muted">{{
                option.optionId === OTHER_ID ? t('askUser.custom') : option.description
              }}</small>
            </span>
            <span aria-hidden="true" class="ask-mark"
              ><Check v-if="multiple && picked(option.optionId)" :size="12" :stroke-width="3"
            /></span>
          </button>
        </div>
        <template v-if="picked(OTHER_ID)">
          <textarea
            ref="editor"
            v-model="choice.customAnswer"
            rows="2"
            data-testid="ask-custom"
            class="ask-input"
            :placeholder="t('askUser.placeholder')"
            :aria-label="t('askUser.custom')"
            :aria-invalid="tooLong || (touched && !valid)"
            :disabled="draft.sending"
            @input="resize"
            @blur="touched = true"
            @compositionstart="composing = true"
            @compositionend="composing = false"
          />
          <p v-if="tooLong || (touched && !valid)" role="alert" class="ask-error">
            {{ tooLong ? t('askUser.tooLong', { limit: MAX_ANSWER }) : t('askUser.empty') }}
          </p>
        </template>
        <p v-if="draft.failed" role="alert" class="ask-error">{{ t('askUser.failed') }}</p>
      </div>
      <footer class="ask-foot">
        <span class="ask-muted ask-hint">{{ t('askUser.keys') }}</span>
        <div class="ml-auto flex min-w-0 flex-wrap justify-end gap-1">
          <Button
            v-if="draft.step"
            size="sm"
            variant="ghost"
            :disabled="draft.sending"
            data-testid="ask-back"
            @click="draft.step--"
            >{{ t('askUser.back') }}</Button
          >
          <Button
            size="sm"
            variant="ghost"
            :disabled="draft.sending"
            data-testid="ask-skip"
            @click="advance(true)"
            >{{ t('askUser.skip') }}</Button
          >
          <Button
            variant="primary"
            size="sm"
            :disabled="!valid || draft.sending"
            data-testid="ask-submit"
            @click="advance()"
          >
            {{ t(last ? 'askUser.submit' : 'askUser.next')
            }}<CornerDownLeft aria-hidden="true" :size="13" />
          </Button>
        </div>
      </footer>
    </template>
  </section>
</template>
