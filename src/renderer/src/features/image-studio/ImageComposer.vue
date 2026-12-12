<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowUp,
  CircleUserRound,
  Image,
  ListChecks,
  Pencil,
  Monitor,
  Package,
  PanelsTopLeft,
  PenTool,
  Plus,
  SlidersHorizontal,
  Smartphone,
  Square,
  X
} from '@lucide/vue'
import { PopoverContent, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { IMAGE_QUALITIES } from '@shared/models/image-model'
import { imageOptions } from '@renderer/i18n/image-options'
import ComposerOptionMenu from '@renderer/components/chat/ComposerOptionMenu.vue'
import { IMAGE_MODES } from './modes'
import CustomModeDialog from './CustomModeDialog.vue'
import ComposerModelPicker from '@renderer/components/chat/ComposerModelPicker.vue'
import Button from '@renderer/components/ui/Button.vue'
import RangeSlider from '@renderer/components/ui/RangeSlider.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'
import { readReferenceImage, REFERENCE_MIME_TYPES } from './image-files'
import type { useImageModels } from './models'
import { useImageStudio } from './store'

const props = withDefaults(
  defineProps<{
    models: ReturnType<typeof useImageModels>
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
const { t: optionText } = useI18n({ useScope: 'local', messages: imageOptions })
const studio = useImageStudio()
const input = ref<HTMLInputElement | null>(null)
const promptField = ref<HTMLElement | null>(null)
const referenceLoading = ref(false)
const customOpen = ref(false)

const { selected, menu, hasSvg, optimizers, optimizer, options, recommendedSize } = props.models
const modeIcons = {
  image: Image,
  phone: Smartphone,
  desktop: Monitor,
  avatar: CircleUserRound,
  poster: PanelsTopLeft,
  product: Package,
  svg: PenTool,
  customMode: ListChecks
}
const modes = computed(() =>
  IMAGE_MODES.map((value) => {
    const disabled = value === 'svg' && !hasSvg.value
    return {
      value,
      icon: modeIcons[value],
      label: optionText(value),
      description:
        value === 'customMode' && studio.customMode?.name
          ? studio.customMode.name
          : optionText(disabled ? 'svgUnavailable' : `${value}Hint`),
      disabled
    }
  })
)
function selectMode(value: string) {
  const option = modes.value.find((entry) => entry.value === value)
  if (!option || option.disabled || studio.running) return
  if (option.value === 'customMode') customOpen.value = true
  else studio.changeMode(option.value)
}
const outputSize = computed(() => studio.size ?? recommendedSize.value)
const supportsQuality = computed(() => selected.value?.caps.quality === true)
const styles = ['anime', 'photo', 'watercolor', 'cinema'] as const
function sizeLabel(size: string) {
  const [w, h] = size.split('x').map(Number) as [number, number]
  const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a)
  const factor = divisor(w, h)
  const ratio = `${w / factor}:${h / factor}`
  const tier = Math.max(w, h) === 3840 ? '4K' : Math.max(w, h) >= 2048 ? '2K' : ''
  const resolution = selected.value?.tiered ? tier : [tier, w + ' × ' + h].filter(Boolean).join(' ')
  return ratio + ' · ' + resolution
}

watch(
  () => studio.model,
  () => {
    studio.error = ''
    studio.optimizer = ''
    if (studio.size && !selected.value?.caps.sizes.includes(studio.size)) studio.size = undefined
  }
)

const qualityLabel = computed(() =>
  t(`imageStudio.qualities.${supportsQuality.value ? studio.quality : 'auto'}`)
)
const qualityIndex = computed({
  get: () => IMAGE_QUALITIES.indexOf(studio.quality),
  set: (index: number) => {
    studio.quality = IMAGE_QUALITIES[index] ?? 'auto'
  }
})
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
    <div
      v-if="studio.mode !== 'image' || (selected && (outputSize || optimizer || studio.style))"
      class="image-composer__summary"
    >
      <button
        v-if="studio.mode === 'customMode'"
        type="button"
        class="image-composer__active-mode inline-flex min-w-0 items-center gap-1"
        :aria-label="optionText('customTitle')"
        :title="optionText('customTitle')"
        :disabled="studio.running"
        @click="customOpen = true"
      >
        <span class="truncate">{{ studio.customMode?.name || optionText('customMode') }}</span>
        <Pencil class="size-3 shrink-0" aria-hidden="true" />
      </button>
      <span v-else-if="studio.mode !== 'image'" class="image-composer__active-mode">{{
        optionText(studio.mode)
      }}</span>
      <span v-if="selected && outputSize">{{ sizeLabel(outputSize) }}</span>
      <span v-else-if="studio.mode === 'customMode' && studio.customMode?.ratio !== 'auto'">{{
        studio.customMode?.ratio
      }}</span>
      <span v-if="selected && studio.mode !== 'svg' && studio.style">{{
        optionText(studio.style)
      }}</span>
      <span v-if="optimizer">{{ optionText('optimize') }} · {{ optimizer.label }}</span>
    </div>
    <p v-if="hasSvg && !options.length" class="image-composer__summary">
      {{ optionText('wrongMode') }}
    </p>
    <p v-if="selected?.disabled" class="image-composer__error">{{ optionText('noEdit') }}</p>
    <p v-if="studio.error" class="image-composer__error" role="alert">{{ studio.error }}</p>
    <slot name="attachments" />
    <div v-if="allowReference && studio.source" class="image-composer__reference">
      <img :src="sourceUrl" alt="" />
      <span :title="studio.source.fileName">{{ studio.source.fileName }}</span>
      <button
        type="button"
        :aria-label="t('models.imageRemove')"
        @click="studio.source = undefined"
      >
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
      <div class="image-composer__mode" data-testid="image-studio-mode">
        <ComposerOptionMenu
          :model-value="studio.mode"
          :label="optionText('chooseMode')"
          :heading="optionText('chooseMode')"
          :options="modes"
          :disabled="studio.running"
          :menu-width="390"
          :menu-max-height="580"
          @reselect="selectMode"
          @update:model-value="selectMode"
        />
      </div>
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
        <PopoverRoot v-if="selected">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              :aria-label="optionText('settings')"
              :title="optionText('settings')"
              data-testid="image-studio-settings"
              class="image-composer__quality"
            >
              <template v-if="supportsQuality">{{ qualityLabel }}</template>
              <SlidersHorizontal class="size-3.5" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            :side-offset="14"
            style="z-index: 10"
            :aria-label="optionText('settings')"
          >
            <div class="image-composer__quality-panel">
              <label v-if="selected.caps.sizes.length">
                {{ optionText('sizeLabel') }}
                <select v-model="studio.size" data-testid="image-studio-size">
                  <option :value="undefined">
                    {{ t('imageStudio.qualities.auto')
                    }}{{ recommendedSize ? ' · ' + sizeLabel(recommendedSize) : '' }}
                  </option>
                  <option v-for="size in selected.caps.sizes" :key="size" :value="size">
                    {{ sizeLabel(size) }}
                  </option>
                </select>
              </label>
              <label v-if="studio.mode !== 'svg'">
                {{ optionText('style') }}
                <select v-model="studio.style" data-testid="image-studio-style">
                  <option value="">{{ t('imageStudio.qualities.auto') }}</option>
                  <option v-for="style in styles" :key="style" :value="style">
                    {{ optionText(style) }}
                  </option>
                </select>
              </label>
              <label v-if="optimizers.length">
                {{ optionText('optimize') }}
                <select v-model="studio.optimizer" data-testid="image-studio-optimizer">
                  <option value="">{{ optionText('off') }}</option>
                  <option v-for="item in optimizers" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </option>
                </select>
                <small>{{ optionText('optimizeHint') }}</small>
              </label>
              <div v-if="supportsQuality">
                <span>{{ t('imageStudio.quality') }}</span>
                <RangeSlider
                  v-model="qualityIndex"
                  :min="0"
                  :max="lastQualityIndex"
                  :label="t('imageStudio.quality')"
                  :value-text="qualityLabel"
                />
              </div>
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
  <CustomModeDialog v-model:open="customOpen" />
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
.image-composer__summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin: 0 6px;
  font-size: 12px;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
.image-composer__mode {
  display: flex;
  flex-shrink: 0;
}
.image-composer__mode :deep(button) {
  width: 32px;
  justify-content: center;
  padding: 0;
}
.image-composer__mode :deep(svg) {
  width: 17px;
  height: 17px;
}
.image-composer__mode :deep(.composer-option-label) {
  display: none;
}
.image-composer__mode :deep(button:focus-visible) {
  outline: none;
  box-shadow: var(--focus-ring);
}
.image-composer__active-mode {
  color: var(--accent);
  font-weight: 500;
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
  width: min(286px, 85vw);
  max-height: min(70vh, var(--reka-popover-content-available-height, 70vh));
  overflow: auto;
  font-size: 12px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-popover);
}
.image-composer__quality-panel label {
  display: grid;
  min-width: 0;
  gap: 5px;
}
.image-composer__quality-panel select {
  padding: 6px;
  color: var(--text-primary);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  min-width: 0;
  width: 100%;
}
.image-composer__quality-panel small {
  color: var(--text-secondary);
  font-size: 11px;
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
    flex: 1 1 calc(100% - 90px);
  }
  .image-composer__options {
    flex: 1;
  }
  .image-composer__model {
    max-width: min(46vw, 200px);
  }
}
</style>
