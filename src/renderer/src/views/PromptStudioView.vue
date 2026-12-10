<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, Copy, Plus, Sparkles, Wand2, X } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { PROMPT_STUDIO_SPECS } from '@shared/prompt-studio/specs'
import {
  DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT,
  MAX_PROMPT_STUDIO_PROMPT_LIMIT,
  MIN_PROMPT_STUDIO_PROMPT_LIMIT,
  isValidPromptStudioPromptLimit,
  promptCharacterLength
} from '@shared/prompt-studio/limits'
import { composeFinalPrompt } from '@shared/prompt-studio/final-output'
import { resolveAppLocale } from '@shared/constants/language'
import { promptStyleLabel } from '@renderer/i18n/prompt-studio-styles'
import {
  MAX_PROMPT_STUDIO_IMAGES,
  type PromptStudioDraft
} from '@shared/prompt-studio/types'
import {
  PROMPT_IMAGE_ACCEPT,
  promptImageUrl
} from '@renderer/features/prompt-studio/image-files'
import { usePromptStudio } from '@renderer/features/prompt-studio/store'
import { callApi, getApi } from '@renderer/composables/useApi'
import Button from '@renderer/components/ui/Button.vue'
import Input from '@renderer/components/ui/Input.vue'
import Select from '@renderer/components/ui/Select.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'

const { t, locale } = useI18n()
const studio = usePromptStudio()

const fileInput = ref<HTMLInputElement | null>(null)
const copied = ref('')
let copyTimer: ReturnType<typeof setTimeout> | undefined

/** The limit field is typed as text so an empty box can mean "use the default". */
const limitDraft = ref(String(studio.modelPromptLimit))
const limitInvalid = ref(false)

watch(
  () => [studio.modelSlug, studio.modelPromptLimit] as const,
  () => {
    limitDraft.value = String(studio.modelPromptLimit)
    limitInvalid.value = false
  },
  { immediate: true }
)

function commitPromptLimit(): void {
  const text = String(limitDraft.value ?? '').trim()
  if (!text) {
    limitInvalid.value = false
    studio.setPromptLimit(null)
    limitDraft.value = String(studio.modelPromptLimit)
    return
  }
  const value = Number(text)
  if (!isValidPromptStudioPromptLimit(value)) {
    limitInvalid.value = true
    return
  }
  limitInvalid.value = false
  studio.setPromptLimit(value)
}

const resultPromptLength = computed(() =>
  studio.result ? promptCharacterLength(studio.result.prompt) : 0
)
const promptOverLimit = computed(
  () => !!studio.result && resultPromptLength.value > studio.modelPromptLimit
)

const canAddImages = computed(() => studio.images.length < MAX_PROMPT_STUDIO_IMAGES)

function pickImages(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (files.length) void studio.addImages(files)
}

const options = computed(() =>
  PROMPT_STUDIO_SPECS.map((spec) => ({
    value: spec.slug,
    label: spec.name,
    group: t(`promptStudio.kinds.${spec.kind}`)
  }))
)

const activeSpec = computed(
  () => PROMPT_STUDIO_SPECS.find((spec) => spec.slug === studio.modelSlug) ?? null
)

/** The style hint is localized; the spec's own wording is the fallback. */
const activeStyleLabel = computed(() => {
  const spec = activeSpec.value
  if (!spec) return ''
  return promptStyleLabel(resolveAppLocale('auto', locale.value), spec.slug, spec.style)
})

/** Configured writer models, grouped by provider. */
const writerOptions = computed(() =>
  studio.writerModels.map((model) => ({
    value: `${model.providerKey}/${model.modelId}`,
    label: model.label,
    group: model.group
  }))
)

const canGenerate = computed(() => studio.description.trim() !== '' && !studio.running)
const canAdjust = computed(
  () => !!studio.result && studio.instruction.trim() !== '' && !studio.running
)

const FIELDS: Array<{ key: keyof PromptStudioDraft; mono?: boolean }> = [
  { key: 'prompt' },
  { key: 'translation' },
  { key: 'negative' },
  { key: 'params', mono: true },
  { key: 'note' }
]

const fields = computed(() => {
  const result = studio.result
  if (!result) return []
  // The first card is the whole thing in one place: description plus the request
  // parameters, ready to paste into the image or video tool.
  const final = composeFinalPrompt(result)
  return [
    {
      key: 'final',
      // A JSON payload reads best in the mono font, a plain description does not.
      mono: final.trimStart().startsWith('{'),
      label: t('promptStudio.fields.final'),
      value: final
    },
    ...FIELDS.filter(({ key }) => result[key].trim() !== '').map(({ key, mono }) => ({
      key,
      mono: Boolean(mono),
      label: t(`promptStudio.fields.${key}`),
      value: result[key]
    }))
  ]
})

const modelLabel = computed(() =>
  studio.result ? `${studio.result.model.providerKey} / ${studio.result.model.modelId}` : ''
)

async function copyField(key: string, value: string): Promise<void> {
  if (!value) return
  try {
    await callApi(() => getApi().system.copyText(value))
  } catch {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      copied.value = ''
      return
    }
  }
  copied.value = key
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copied.value = ''
  }, 1400)
}

function onComposeKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  if (canGenerate.value) void studio.generate()
}

function onAdjustKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  if (canAdjust.value) void studio.adjust()
}

onMounted(() => {
  void studio.loadWriterModels()
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="prompt-studio" data-testid="prompt-studio">
    <div class="prompt-studio__layout">
      <section class="prompt-studio__compose">
        <div class="prompt-studio__field">
          <Select
            v-model="studio.modelSlug"
            :options="options"
            :aria-label="t('promptStudio.model')"
            :label="t('promptStudio.model')"
            size="sm"
            data-testid="prompt-studio-model"
          />
          <p v-if="activeSpec" class="prompt-studio__spec" data-testid="prompt-studio-spec-style">
            {{ activeStyleLabel }}
          </p>
        </div>

        <div class="prompt-studio__limit">
          <Input
            v-model="limitDraft"
            type="text"
            inputmode="numeric"
            :pattern="'[0-9]*'"
            :label="t('promptStudio.promptLimit')"
            :hint="t('promptStudio.promptLimitHint', { default: DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT })"
            :error="
              limitInvalid
                ? t('promptStudio.promptLimitInvalid', {
                    min: MIN_PROMPT_STUDIO_PROMPT_LIMIT,
                    max: MAX_PROMPT_STUDIO_PROMPT_LIMIT
                  })
                : undefined
            "
            data-testid="prompt-studio-prompt-limit"
            @blur="commitPromptLimit"
            @keydown.enter.prevent="commitPromptLimit"
          />
          <p
            v-if="studio.result"
            class="prompt-studio__limit-count"
            :class="{ 'is-over': promptOverLimit }"
            data-testid="prompt-studio-prompt-count"
          >
            {{
              promptOverLimit
                ? t('promptStudio.promptTooLong', {
                    used: resultPromptLength,
                    limit: studio.modelPromptLimit
                  })
                : t('promptStudio.promptCount', {
                    used: resultPromptLength,
                    limit: studio.modelPromptLimit
                  })
            }}
          </p>
        </div>

        <div class="prompt-studio__field">
          <Select
            v-model="studio.writerModelKey"
            :options="writerOptions"
            :placeholder="t('promptStudio.writerEmpty')"
            :aria-label="t('promptStudio.writerModel')"
            :label="t('promptStudio.writerModel')"
            size="sm"
            data-testid="prompt-studio-writer-model"
          />
        </div>

        <div class="prompt-studio__description">
          <Textarea
            v-model="studio.description"
            :rows="9"
            :maxlength="4000"
            :placeholder="t('promptStudio.descriptionPlaceholder')"
            :aria-label="t('promptStudio.descriptionPlaceholder')"
            data-testid="prompt-studio-description"
            @keydown="onComposeKey"
          />
        </div>

        <div class="prompt-studio__images">
          <input
            ref="fileInput"
            type="file"
            class="sr-only"
            multiple
            :accept="PROMPT_IMAGE_ACCEPT"
            data-testid="prompt-studio-image-input"
            @change="pickImages"
          />
          <figure
            v-for="(image, index) in studio.images"
            :key="`${index}-${image.data.length}`"
            class="prompt-studio__thumb"
          >
            <img :src="promptImageUrl(image)" alt="" />
            <button
              type="button"
              class="prompt-studio__thumb-remove"
              :aria-label="t('promptStudio.removeImage')"
              :data-testid="`prompt-studio-image-remove-${index}`"
              @click="studio.removeImage(index)"
            >
              <X class="size-3" aria-hidden="true" />
            </button>
          </figure>
          <!-- A bordered tile with a plus, matching the thumbnail size. -->
          <button
            v-if="canAddImages"
            type="button"
            class="prompt-studio__add-image"
            :aria-label="t('promptStudio.addImages')"
            :title="t('promptStudio.addImages')"
            data-testid="prompt-studio-attach"
            @click="fileInput?.click()"
          >
            <Plus class="size-4" aria-hidden="true" />
          </button>
        </div>

        <div class="prompt-studio__actions">
          <span class="prompt-studio__hint">
            {{
              studio.images.length
                ? t('promptStudio.imagesHint', { max: MAX_PROMPT_STUDIO_IMAGES })
                : t('promptStudio.costHint')
            }}
          </span>
          <Button
            variant="ghost"
            size="sm"
            :disabled="
              studio.running || (!studio.description && studio.images.length === 0 && !studio.result)
            "
            data-testid="prompt-studio-clear"
            @click="studio.reset()"
          >
            {{ t('promptStudio.clear') }}
          </Button>
          <Button
            variant="primary"
            :disabled="!canGenerate"
            :loading="studio.running"
            data-testid="prompt-studio-generate"
            @click="studio.generate()"
          >
            <Sparkles v-if="!studio.running" class="size-3.5" aria-hidden="true" />
            {{ studio.running ? t('promptStudio.generating') : t('promptStudio.generate') }}
          </Button>
        </div>

        <p
          v-if="studio.imageError"
          class="prompt-studio__error"
          role="alert"
          data-testid="prompt-studio-image-error"
        >
          {{ studio.imageError }}
        </p>
        <p v-if="studio.error" class="prompt-studio__error" role="alert" data-testid="prompt-studio-error">
          {{ studio.error }}
        </p>
      </section>

      <section class="prompt-studio__output">
        <p v-if="!studio.result" class="prompt-studio__empty" data-testid="prompt-studio-empty">
          <Wand2 class="size-5" aria-hidden="true" />
          {{ t('promptStudio.empty') }}
        </p>

        <template v-else>
          <p class="prompt-studio__meta" data-testid="prompt-studio-meta">
            <span>{{ t('promptStudio.rules') }} · {{ studio.result.spec.name }}</span>
            <span>{{ t('promptStudio.writtenBy') }} {{ modelLabel }}</span>
          </p>

          <article
            v-for="field in fields"
            :key="field.key"
            class="prompt-studio__card"
            :data-testid="`prompt-studio-field-${field.key}`"
          >
            <header class="prompt-studio__card-head">
              <span class="prompt-studio__card-title">{{ field.label }}</span>
              <Button
                variant="ghost"
                size="sm"
                :aria-label="copied === field.key ? t('promptStudio.copied') : t('promptStudio.copy')"
                @click="copyField(field.key, field.value)"
              >
                <Check v-if="copied === field.key" class="size-3.5" aria-hidden="true" />
                <Copy v-else class="size-3.5" aria-hidden="true" />
                {{ copied === field.key ? t('promptStudio.copied') : t('promptStudio.copy') }}
              </Button>
            </header>
            <p class="prompt-studio__value" :class="{ 'is-mono': field.mono }">{{ field.value }}</p>
            <p v-if="field.key === 'final'" class="prompt-studio__card-hint">
              {{ t('promptStudio.finalHint') }}
            </p>
          </article>

          <div class="prompt-studio__adjust">
            <p v-for="(turn, index) in studio.history" :key="index" class="prompt-studio__turn">
              <span class="prompt-studio__turn-role">{{ turn.role === 'user' ? '›' : '·' }}</span>
              {{ turn.text }}
            </p>
            <form class="prompt-studio__adjust-row" @submit.prevent="studio.adjust()">
              <div class="prompt-studio__adjust-input">
                <Textarea
                  v-model="studio.instruction"
                  :rows="1"
                  :maxlength="2000"
                  :placeholder="t('promptStudio.adjustPlaceholder')"
                  :aria-label="t('promptStudio.adjustPlaceholder')"
                  data-testid="prompt-studio-instruction"
                  @keydown="onAdjustKey"
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                :disabled="!canAdjust"
                :loading="studio.running"
                data-testid="prompt-studio-adjust"
              >
                {{ t('promptStudio.adjust') }}
              </Button>
            </form>
            <p class="prompt-studio__hint">{{ t('promptStudio.adjustHint') }}</p>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.prompt-studio {
  height: 100%;
  min-height: 0;
  /* The panel itself never scrolls: each column owns its overflow, so a long
     result cannot leave empty space under the composer. */
  overflow: hidden;
  background: var(--bg-workspace);
  color: var(--text-primary);
}
.prompt-studio__layout {
  display: grid;
  grid-template-columns: minmax(280px, 420px) minmax(0, 1fr);
  gap: 18px;
  box-sizing: border-box;
  width: min(100%, 1500px);
  height: 100%;
  min-height: 0;
  margin: 0 auto;
  padding: 16px clamp(20px, 4vw, 52px) 24px;
  align-items: stretch;
}
.prompt-studio__compose {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  /* A very short window scrolls the composer instead of clipping the pickers. */
  overflow-y: auto;
}
.prompt-studio__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  /* The pickers keep their height: only the description box grows. */
  flex: 0 0 auto;
}
.prompt-studio__spec {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.prompt-studio__limit {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 0 0 auto;
}
.prompt-studio__limit-count {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.prompt-studio__limit-count.is-over {
  color: var(--error);
}
/* Fill the rest of the left panel; the pickers above never shrink for it. */
.prompt-studio__description {
  display: flex;
  flex: 1 1 auto;
  min-height: 190px;
  min-width: 0;
}
.prompt-studio__description :deep(*) {
  flex: 1 1 auto;
  min-width: 0;
}
.prompt-studio__description :deep(textarea) {
  flex: 1 1 auto;
  min-height: 120px;
  resize: none;
}
.prompt-studio__images {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.prompt-studio__thumb {
  position: relative;
  width: 56px;
  height: 56px;
  margin: 0;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg-surface);
}
.prompt-studio__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.prompt-studio__thumb-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: rgb(0 0 0 / 55%);
  color: #fff;
  cursor: pointer;
}
.prompt-studio__thumb-remove:hover {
  background: rgb(0 0 0 / 75%);
}
.prompt-studio__thumb-remove:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.prompt-studio__add-image {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  padding: 0;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-surface);
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    color var(--motion-fast) var(--ease-out),
    background var(--motion-fast) var(--ease-out),
    border-color var(--motion-fast) var(--ease-out);
}
.prompt-studio__add-image:hover {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--bg-hover);
}
.prompt-studio__add-image:focus-visible {
  outline: none;
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.prompt-studio__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.prompt-studio__hint {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.prompt-studio__error {
  margin: 0;
  font-size: 12px;
  color: var(--danger, #d9534f);
  overflow-wrap: anywhere;
}
.prompt-studio__output {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
}
.prompt-studio__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 260px;
  margin: 0;
  padding: 24px;
  border: 1px dashed var(--border-subtle);
  border-radius: 14px;
  font-size: 12.5px;
  line-height: 1.7;
  text-align: center;
  color: var(--text-secondary);
}
.prompt-studio__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin: 0;
  font-size: 11px;
  color: var(--text-tertiary);
}
.prompt-studio__card {
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: var(--bg-surface-raised);
  padding: 10px 12px;
}
.prompt-studio__card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.prompt-studio__card-title {
  flex: 1;
  min-width: 0;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.prompt-studio__value {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.prompt-studio__value.is-mono {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.prompt-studio__card-hint {
  margin: 6px 0 0;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.prompt-studio__adjust {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: var(--bg-surface);
  padding: 10px 12px;
}
.prompt-studio__turn {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.prompt-studio__turn-role {
  margin-right: 4px;
  color: var(--accent);
}
.prompt-studio__adjust-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
.prompt-studio__adjust-input {
  flex: 1;
  min-width: 0;
}
.prompt-studio__adjust-input :deep(textarea) {
  min-height: 32px;
  max-height: 120px;
  field-sizing: content;
}
@media (max-width: 900px) {
  /* Single column: the columns stack, so the panel scrolls as a whole again. */
  .prompt-studio {
    overflow: auto;
  }
  .prompt-studio__layout {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
    min-height: 100%;
    align-items: start;
  }
  .prompt-studio__compose,
  .prompt-studio__output {
    overflow-y: visible;
  }
  .prompt-studio__description {
    flex: 0 0 auto;
    min-height: 0;
  }
  .prompt-studio__description :deep(textarea) {
    flex: 0 0 auto;
    min-height: 120px;
  }
}
</style>
