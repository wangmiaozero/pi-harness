<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowUp, ChevronDown, Plus, Square, X } from '@lucide/vue'
import { PopoverContent, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { IMAGE_QUALITIES } from '@shared/models/image-model'
import ComposerModelPicker from '@renderer/components/chat/ComposerModelPicker.vue'
import Button from '@renderer/components/ui/Button.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'
import { readReferenceImage, REFERENCE_MIME_TYPES } from './image-files'
import { useImageStudio } from './store'

const props = withDefaults(
  defineProps<{
    menu: { value: string; label: string; group?: string; disabled?: boolean }[]
    supportsQuality: boolean
    canSubmit: boolean
    submitLabel: string
    placeholder?: string
    /** Show the reference image picker. Edits use the image being edited instead. */
    allowReference?: boolean
  }>(),
  { placeholder: '', allowReference: true }
)
const prompt = defineModel<string>('prompt', { required: true })
const emit = defineEmits<{ submit: [] }>()

const { t } = useI18n()
const studio = useImageStudio()
const input = ref<HTMLInputElement | null>(null)
const promptField = ref<HTMLElement | null>(null)
const referenceLoading = ref(false)

const qualityLabel = computed(() =>
  t(`imageStudio.qualities.${props.supportsQuality ? studio.quality : 'auto'}`)
)
const qualityIndex = computed(() => IMAGE_QUALITIES.indexOf(studio.quality))
const lastQualityIndex = IMAGE_QUALITIES.length - 1
const sourceUrl = computed(() =>
  studio.source ? `data:${studio.source.mimeType};base64,${studio.source.base64}` : ''
)
const ready = computed(() => props.canSubmit && !studio.running && !referenceLoading.value)

async function addReference(blob: Blob, name: string) {
  if (referenceLoading.value) return
  referenceLoading.value = true
  try {
    studio.source = await readReferenceImage(blob, name)
  } catch (error) {
    const key = (error as Error)?.message
    toast.error(
      t(
        key === 'models.imageUnsupportedType' || key === 'models.imageTooLarge'
          ? key
          : 'common.failed'
      )
    )
  } finally {
    referenceLoading.value = false
  }
}

function upload(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  if (file) void addReference(file, file.name)
  element.value = ''
}

function paste(event: ClipboardEvent) {
  if (!props.allowReference) return
  const file = Array.from(event.clipboardData?.items ?? [])
    .find((item) => item.type.startsWith('image/'))
    ?.getAsFile()
  if (!file) return
  event.preventDefault()
  void addReference(file, file.name || 'reference.png')
}

function handlePromptKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  submit()
}

function setQuality(event: Event) {
  const index = (event.target as HTMLInputElement).valueAsNumber
  studio.quality = IMAGE_QUALITIES[index] ?? 'auto'
}

function submit() {
  if (ready.value) emit('submit')
}

async function focus() {
  await nextTick()
  promptField.value?.querySelector('textarea')?.focus()
}

defineExpose({
  focus,
  chooseReference: () => input.value?.click(),
  addReference
})
</script>

<template>
  <form
    class="image-composer"
    :aria-label="t('imageStudio.create')"
    @submit.prevent="submit"
    @paste="paste"
  >
    <p v-if="studio.error" class="image-composer__error" role="alert">{{ studio.error }}</p>
    <slot name="attachments" />
    <div v-if="allowReference && studio.source" class="image-composer__reference">
      <img :src="sourceUrl" alt="" />
      <span :title="studio.source.fileName">{{ studio.source.fileName }}</span>
      <button type="button" :aria-label="t('models.imageRemove')" @click="studio.source = undefined">
        <X class="size-4" />
      </button>
    </div>
    <div class="image-composer__actions">
      <template v-if="allowReference">
        <input
          ref="input"
          type="file"
          :accept="REFERENCE_MIME_TYPES.join(',')"
          hidden
          data-testid="image-studio-reference"
          @change="upload"
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          :loading="referenceLoading"
          :aria-label="t(studio.source ? 'models.imageReplace' : 'models.imageSelect')"
          :title="t(studio.source ? 'models.imageReplace' : 'models.imageSelect')"
          @click="input?.click()"
        >
          <Plus class="size-[18px]" />
        </Button>
      </template>
      <div ref="promptField" class="image-composer__prompt">
        <Textarea
          v-model="prompt"
          :aria-label="t('models.imagePrompt')"
          :placeholder="placeholder || t('models.imagePromptPlaceholder')"
          :rows="1"
          :maxlength="8000"
          data-testid="image-studio-prompt"
          @keydown="handlePromptKey"
        />
      </div>
      <div class="image-composer__options">
        <ComposerModelPicker
          v-model:model="studio.model"
          :options="menu"
          :show-thinking="false"
          ghost
          :aria-label="t('imageStudio.model')"
          test-id="image-studio-model"
          class="image-composer__model"
        />
        <!-- Strength only applies to GPT image models. Other models use
             their provider's default, so the control stays hidden for them. -->
        <PopoverRoot v-if="supportsQuality">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="sm"
              :aria-label="t('imageStudio.quality')"
              :title="t('imageStudio.quality')"
              class="image-composer__quality"
            >
              {{ qualityLabel }}
              <ChevronDown class="size-3" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            :side-offset="14"
            style="z-index: 10"
            :aria-label="t('imageStudio.quality')"
          >
            <div class="image-composer__quality-panel">
              <div class="image-composer__quality-title">
                <span>{{ t('imageStudio.quality') }}</span>
                <span>{{ qualityLabel }}</span>
              </div>
              <input
                class="image-composer__quality-slider"
                type="range"
                min="0"
                :max="lastQualityIndex"
                :value="qualityIndex"
                :aria-label="t('imageStudio.quality')"
                :aria-valuetext="qualityLabel"
                :style="{ '--quality-fill': `${(qualityIndex / lastQualityIndex) * 100}%` }"
                @input="setQuality"
              />
            </div>
          </PopoverContent>
        </PopoverRoot>
      </div>
      <Button
        v-if="studio.running"
        type="button"
        variant="secondary"
        data-testid="image-studio-stop"
        :aria-label="t('imageStudio.stop')"
        :title="t('imageStudio.stop')"
        @click="studio.stop()"
      >
        <Square class="size-3.5 fill-current" />
      </Button>
      <Button
        type="submit"
        variant="primary"
        :loading="studio.running"
        :disabled="!ready"
        :aria-label="submitLabel"
        :title="submitLabel"
        data-testid="image-studio-generate"
      >
        <ArrowUp class="size-4" />
      </Button>
    </div>
  </form>
</template>

<style scoped>
.image-composer {
  display: grid;
  gap: 5px;
  max-width: 790px;
  margin: 0 auto;
  padding: 6px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: var(--bg-surface-raised);
  box-shadow:
    0 8px 28px #19113926,
    var(--control-shadow);
  pointer-events: auto;
}
.image-composer__prompt {
  flex: 1;
  min-width: 0;
}
.image-composer__prompt :deep(textarea) {
  min-height: 32px;
  max-height: 118px;
  field-sizing: content;
  resize: none;
  border: 0;
  background: transparent;
  box-shadow: none;
  font-size: 14px;
}
.image-composer__actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.image-composer__options {
  display: flex;
  align-items: center;
  gap: 5px;
}
.image-composer__model {
  min-width: 132px;
  max-width: 240px;
}
.image-composer__quality[data-state='open'] {
  background: var(--bg-hover);
}
.image-composer__quality-panel {
  display: grid;
  gap: 12px;
  width: 210px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-popover);
}
.image-composer__quality-title {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
}
.image-composer__quality-title > :last-child {
  color: var(--text-primary);
}
.image-composer__quality-slider {
  width: 100%;
  height: 16px;
  margin: 0;
  appearance: none;
  border-radius: 8px;
  background: linear-gradient(
    to right,
    var(--accent-solid) var(--quality-fill),
    var(--bg-hover) var(--quality-fill)
  );
  cursor: pointer;
}
.image-composer__quality-slider::-webkit-slider-thumb {
  width: 16px;
  height: 16px;
  appearance: none;
  border: 1px solid var(--control-border);
  border-radius: 50%;
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-sm);
}
.image-composer__quality-slider:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.image-composer__reference {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-self: start;
  max-width: min(100%, 180px);
  margin-left: 8px;
  font-size: 12px;
}
.image-composer__reference img {
  width: 29px;
  height: 29px;
  object-fit: cover;
  border-radius: 5px;
}
.image-composer__reference span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.image-composer__reference button {
  padding: 4px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}
.image-composer__reference button:hover {
  background: var(--bg-hover);
}
.image-composer__error {
  margin: 0 8px;
  color: var(--error);
  font-size: 12px;
  overflow-wrap: anywhere;
}
@media (max-width: 640px) {
  .image-composer__actions {
    flex-wrap: wrap;
  }
  .image-composer__prompt {
    flex: 1 1 calc(100% - 45px);
  }
  .image-composer__options {
    flex: 1;
  }
  .image-composer__model {
    max-width: min(46vw, 200px);
  }
}
</style>
