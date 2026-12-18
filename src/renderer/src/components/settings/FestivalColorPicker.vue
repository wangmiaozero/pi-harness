<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Palette, Pipette, RotateCcw } from '@lucide/vue'
import {
  ColorAreaArea,
  ColorAreaRoot,
  ColorAreaThumb,
  ColorFieldRoot,
  ColorFieldInput,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  colorToHex,
  convertToHsb,
  convertToRgb,
  getAreaBackgroundStyle,
  getSliderGradient,
  parseColor,
  type Color,
  type HSBColor
} from 'reka-ui'
import type { FestivalPreferences } from '@shared/market/festival'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'

const props = defineProps<{ options: FestivalPreferences; banner: string }>()
const emit = defineEmits<{ change: [value: string | undefined] }>()
const { t } = useI18n()
const palette = [
  '#ffffff',
  '#fff2c0',
  '#ffdf88',
  '#f6a538',
  '#ffb5a6',
  '#f5bfd7',
  '#d0c4f2',
  '#acd9ff',
  '#a7ddd0',
  '#28624d',
  '#44140c',
  '#141010'
]
const channels = { RGB: ['red', 'green', 'blue'], HSL: ['hue', 'saturation', 'lightness'] } as const
const format = ref<keyof typeof channels>('RGB')
const styleInk = computed(
  () =>
    ({ imperial: '#ffdf88', paper: '#44140c', scroll: '#ffdf88', snow: '#fff2c0' })[
      props.options.style
    ]
)
const current = computed(() => props.options.color ?? styleInk.value)
const trigger = ref<HTMLButtonElement>()
const editing = ref(false)
// Keep a local draft until confirmation. HSB retains the hue at white, grey and black.
const automatic = ref(false)
const tone = ref(convertToHsb(parseColor(current.value)))
const ink = computed(() => colorToHex(tone.value))
const area = computed(() => getAreaBackgroundStyle(tone.value, 'saturation', 'brightness'))
const checkColor = computed(() => {
  const { r, g, b } = convertToRgb(tone.value)
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#241914' : '#fff'
})
const { EyeDropper } = window as Window & {
  EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> }
}

function pick(hex?: string) {
  automatic.value = hex === undefined
  tone.value = convertToHsb(parseColor(hex ?? styleInk.value))
}
function open() {
  pick(props.options.color)
  editing.value = true
}
function apply() {
  emit('change', automatic.value ? undefined : ink.value)
  editing.value = false
}
function restoreFocus(event: Event) {
  event.preventDefault()
  trigger.value?.focus({ preventScroll: true })
}
function updateTone(next: HSBColor) {
  if (colorToHex(next) !== ink.value) automatic.value = false
  tone.value = next
}
function updateArea(value: Color) {
  const { s, b } = convertToHsb(value)
  updateTone({ ...tone.value, s, b })
}
function editHex(event: Event) {
  const input = event.target as HTMLInputElement
  const hex = input.value.trim().replace(/^#/, '')
  if (/^[\da-f]{6}$/i.test(hex)) pick('#' + hex)
  if (event.type === 'change') input.value = ink.value.toUpperCase()
}
async function sample() {
  if (!EyeDropper) return
  try {
    const { sRGBHex } = await new EyeDropper().open()
    pick(sRGBHex)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
  }
}
</script>

<template>
  <div class="min-w-0 flex flex-col gap-1">
    <div
      class="flex flex-wrap items-center justify-between gap-x-1 text-[11.5px] font-medium text-[var(--text-secondary)]"
    >
      {{ t('festival.color') }}
      <button
        type="button"
        class="auto inline-flex items-center gap-1"
        data-testid="festival-color-auto"
        :disabled="!options.color"
        @click="emit('change', undefined)"
      >
        <RotateCcw v-if="options.color" :size="12" aria-hidden="true" />
        <Check v-else :size="12" aria-hidden="true" />
        {{ t('festival.auto') }}
      </button>
    </div>
    <button
      ref="trigger"
      type="button"
      class="ink-trigger"
      data-testid="festival-color"
      aria-haspopup="dialog"
      :aria-expanded="editing"
      :aria-label="t('festival.color') + ' ' + current.toUpperCase()"
      :title="t('festival.customColor')"
      @click="open"
    >
      <span class="preview" :style="{ backgroundColor: current }" />
      {{ current.toUpperCase() }}
      <Palette class="ml-auto text-[var(--accent)]" :size="16" aria-hidden="true" />
    </button>
  </div>

  <Dialog
    v-model:open="editing"
    :title="t('festival.customColor')"
    wide
    close-on-escape
    @close-auto-focus="restoreFocus"
  >
    <div data-testid="festival-color-panel" class="ink-panel">
      <div class="ink-editor">
        <div class="grid gap-3">
          <ColorAreaRoot
            :model-value="tone"
            color-space="hsb"
            x-channel="saturation"
            y-channel="brightness"
            @update:color="updateArea"
          >
            <ColorAreaArea class="ink-area" :style="area">
              <ColorAreaThumb
                class="thumb"
                :style="{ backgroundColor: ink }"
                :aria-label="t('festival.saturationBrightness')"
              />
            </ColorAreaArea>
          </ColorAreaRoot>
          <SliderRoot
            class="hue"
            :model-value="[tone.h]"
            :max="360"
            @update:model-value="updateTone({ ...tone, h: $event[0]! })"
          >
            <SliderTrack
              class="hue-track"
              :style="{ background: getSliderGradient(tone, 'hue') }"
            />
            <SliderThumb
              class="thumb"
              :aria-label="t('festival.hue')"
              :style="{ backgroundColor: 'hsl(' + tone.h + ' 100% 50%)' }"
            />
          </SliderRoot>
        </div>
        <div class="grid content-between gap-3 min-w-0">
          <div
            class="festival-scene ink-proof"
            :data-frame="options.style"
            :style="{
              '--ink': ink,
              '--letter': options.fontSize / 100,
              '--heading-length': Math.max(4, Array.from(banner).length)
            }"
          >
            <div class="festival-plaque">
              <span>{{ banner }}</span>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <label class="field flex-1">
              <span class="preview" :style="{ backgroundColor: ink }" />
              <input
                type="text"
                aria-label="HEX"
                :value="ink.toUpperCase()"
                maxlength="7"
                spellcheck="false"
                autocomplete="off"
                @input="editHex"
                @change="editHex"
                @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
              />
            </label>
            <button
              v-if="EyeDropper"
              type="button"
              class="icon"
              :title="t('festival.eyedropper')"
              :aria-label="t('festival.eyedropper')"
              @click="sample"
            >
              <Pipette :size="15" aria-hidden="true" />
            </button>
          </div>
          <div class="formats flex">
            <button
              v-for="(_, key) in channels"
              :key="key"
              type="button"
              :aria-pressed="key === format"
              @click="format = key"
            >
              {{ key }}
            </button>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <ColorFieldRoot
              v-for="(channel, i) in channels[format]"
              :key="channel"
              as="label"
              class="field"
              :channel="channel"
              :model-value="ink"
              disable-wheel-change
              @update:model-value="$event !== ink && pick($event)"
            >
              {{ format[i] }}
              <ColorFieldInput :aria-label="format[i]" />
            </ColorFieldRoot>
          </div>
        </div>
      </div>
      <div class="palette">
        <button
          v-for="hex in palette"
          :key="hex"
          type="button"
          class="swatch"
          :style="{ backgroundColor: hex }"
          :title="hex.toUpperCase()"
          :aria-label="hex.toUpperCase()"
          :aria-pressed="hex === ink"
          @click="pick(hex)"
        >
          <Check
            v-if="hex === ink"
            :size="14"
            :color="checkColor"
            :stroke-width="2.7"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
    <template #footer>
      <Button class="mr-auto" variant="ghost" :disabled="automatic" @click="pick()">
        <RotateCcw :size="14" aria-hidden="true" /> {{ t('festival.auto') }}
      </Button>
      <Button @click="editing = false">{{ t('common.cancel') }}</Button>
      <Button variant="primary" @click="apply">{{ t('common.confirm') }}</Button>
    </template>
  </Dialog>
</template>

<style scoped>
button:enabled {
  cursor: pointer;
}
button:focus-visible,
.thumb:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.auto {
  color: var(--accent);
}
.auto:disabled {
  color: var(--text-tertiary);
}
.auto:enabled:hover {
  text-decoration: underline;
}
.ink-trigger {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 10px;
  height: var(--height-select);
  border-radius: var(--radius-sm);
  border: 1px solid var(--control-border);
  background: var(--control-bg);
  box-shadow: var(--control-shadow);
  font: 12px var(--font-mono);
  color: var(--text-primary);
}
.ink-trigger:hover {
  border-color: var(--control-border-hover);
  background: var(--control-bg-hover);
}
.ink-panel {
  padding: 6px 4px 4px;
}
.ink-editor {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(208px, 1fr);
  gap: 20px;
}
.ink-proof.festival-scene {
  position: relative;
  inset: auto;
  display: grid;
  place-items: center;
  height: 64px;
}
.ink-proof .festival-plaque {
  position: relative;
  inset: auto;
  width: min(100%, 222px);
  height: 100%;
  transform: none;
}
.palette {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  justify-items: center;
  margin-top: 20px;
  gap: 12px 6px;
}
.swatch,
.icon {
  display: grid;
  place-items: center;
}
.swatch {
  width: 28px;
  aspect-ratio: 1;
  border-radius: 50%;
  box-shadow:
    inset 0 0 0 1px rgb(0 0 0 / 12%),
    var(--shadow-sm);
}
.swatch:hover {
  outline: 1px solid var(--control-border-hover);
  outline-offset: 2px;
}
.swatch[aria-pressed='true'] {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (max-width: 530px) {
  .ink-editor {
    grid-template-columns: 1fr;
  }
  .palette {
    grid-template-columns: repeat(6, 1fr);
  }
}
.ink-area {
  position: relative;
  cursor: crosshair;
  height: 168px;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 10%);
}
.hue {
  position: relative;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}
.hue-track {
  width: 100%;
  height: 10px;
  border-radius: var(--radius-pill);
}
.thumb {
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid white;
  box-shadow:
    0 1px 4px #0006,
    0 0 0 1px #0003;
}
.field {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  border-radius: var(--radius-sm);
  background: var(--control-bg);
  border: 1px solid var(--control-border);
  color: var(--text-tertiary);
  padding-inline: 8px;
  height: 32px;
  font-size: 11px;
}
.field:focus-within {
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.field input {
  min-width: 0;
  flex: 1;
  outline: none;
  color: var(--text-primary);
  font: 12px var(--font-mono);
  text-transform: uppercase;
}
.preview {
  height: 18px;
  width: 18px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 14%);
}
.icon {
  width: 32px;
  height: 32px;
  border: 1px solid var(--control-border);
  background: var(--control-bg);
  border-radius: var(--radius-xs);
  color: var(--text-secondary);
}
.icon:hover,
.formats button:hover {
  background: var(--bg-hover);
}
.formats {
  padding: 3px;
  background: var(--bg-surface);
  border-radius: var(--radius-sm);
  gap: 3px;
}
.formats button {
  flex: 1;
  font-size: 11.5px;
  padding-block: 4px;
  border-radius: var(--radius-xs);
  color: var(--text-secondary);
}
.formats button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-sm);
  font-weight: 600;
}
</style>
