<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RotateCcw } from '@lucide/vue'
import {
  festivalVerse,
  type Festival,
  type ScenePreferences,
  type ThemeScene as Scene
} from '@shared/market/theme-scene'
import {
  festivalModes,
  festivalRanges,
  isVerseText,
  modeEffects,
  snowDensities,
  verseLimits,
  type FestivalPreferences,
  type VerseField
} from '@shared/market/festival'
import { scenePreferences } from '@renderer/utils/visual-skin'
import ThemeScene from '@renderer/components/layout/ThemeScene.vue'
import Select from '@renderer/components/ui/Select.vue'
import FestivalColorPicker from './FestivalColorPicker.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import RangeSlider from '@renderer/components/ui/RangeSlider.vue'
import { SETTINGS_DRAFT_KEY } from './draft-key'

type Preferences = ScenePreferences[string]
const props = defineProps<{
  scene: Scene
  config: Festival
  options: FestivalPreferences
  prefs: Preferences
  label: string
}>()
const emit = defineEmits<{ change: [patch: Partial<Preferences>] }>()
const draft = inject(SETTINGS_DRAFT_KEY)!
const { t, locale } = useI18n()
const pane = ref<'couplets' | 'effects' | 'decorations'>('couplets')
const tabs = ['couplets', 'effects', 'decorations'] as const
const textFields = ['upper', 'lower', 'banner'] as const
const motion = ['swing', 'fireworks', 'petals', 'glow', 'breathe'] as const
const scenery = ['lanterns', 'roof', 'plum', 'mountains', 'waves'] as const
const margins = ['fontSize', 'scale'] as const
const snowfall = ['speed', 'flakeSize', 'opacity'] as const
const fields = ref(festivalVerse(props.config, props.options))
const invalid = computed(() => textFields.filter((key) => !isVerseText(fields.value[key], key)))
const presetOptions = computed(() => [
  ...props.config.presets.map(({ id, name }) => ({
    value: id,
    label: name[locale.value] ?? name['en-US']
  })),
  { value: 'custom', label: t('festival.custom') }
])
const styleOptions = computed(() =>
  props.config.styles.map((value) => ({
    value,
    label: t(`festival.${value === 'snow' ? 'snowFrame' : value}`)
  }))
)
const fontOptions = computed(() => [
  { value: 'default', label: t('festival.defaultFont') },
  { value: 'brush', label: t('festival.brushFont') }
])
const densityOptions = computed(() =>
  snowDensities.map((value) => ({ value, label: t(`festival.${value}`) }))
)

function change(patch: Partial<FestivalPreferences>) {
  emit('change', { festival: { ...props.options, ...patch } })
}
function choosePreset(preset: string) {
  const custom = props.options.custom ?? festivalVerse(props.config, props.options)
  fields.value = festivalVerse(props.config, { ...props.options, preset, custom })
  change(preset === 'custom' ? { preset, custom } : { preset })
}
function edit(field: VerseField, event: Event) {
  if ((event as InputEvent).isComposing) return
  fields.value[field] = (event.target as HTMLInputElement).value
  if (!invalid.value.length) change({ preset: 'custom', custom: { ...fields.value } })
}
function resetText() {
  fields.value = festivalVerse(props.config, {
    ...props.options,
    preset: props.config.presets[0]!.id
  })
  change({ preset: props.config.presets[0]!.id, custom: undefined })
}
function reset() {
  const defaults = scenePreferences(props.scene)
  fields.value = festivalVerse(props.config, defaults.festival!)
  emit('change', defaults)
}
function applyMode(mode: FestivalPreferences['mode']) {
  emit('change', {
    visible: true,
    intensity: mode === 'grand' ? 100 : mode === 'festive' ? 90 : 76,
    festival: { ...props.options, ...modeEffects(mode), couplets: true, banner: true }
  })
}
</script>

<template>
  <section class="festival-settings" data-testid="scene-options" :aria-label="t('festival.mode')">
    <div class="festival-heading">
      <strong>{{ t('festival.mode') }}</strong>
      <div class="modes">
        <button
          v-for="mode in festivalModes"
          :key="mode"
          type="button"
          :aria-pressed="mode === options.mode"
          :data-mode-option="mode"
          @click="applyMode(mode)"
        >
          {{ t(`festival.${mode}`) }}
        </button>
      </div>
      <button type="button" class="reset" data-testid="scene-reset" @click="reset">
        <RotateCcw :size="13" aria-hidden="true" />{{ t('festival.reset') }}
      </button>
    </div>
    <div class="options-body">
      <div class="live-preview"><ThemeScene :preview="draft" /></div>
      <div class="options-panel">
        <div class="tabs">
          <button
            v-for="tab in tabs"
            :key="tab"
            type="button"
            :aria-pressed="tab === pane"
            :data-festival-tab="tab"
            @click="pane = tab"
          >
            {{ t(`festival.${tab}`) }}
          </button>
        </div>
        <div v-if="pane === 'couplets'" class="controls">
          <Select
            data-testid="festival-preset"
            :label="t('festival.preset')"
            :model-value="options.preset"
            :options="presetOptions"
            @update:model-value="choosePreset"
          />
          <Select
            data-testid="festival-style"
            :label="t('festival.style')"
            :model-value="options.style"
            :options="styleOptions"
            @update:model-value="change({ style: $event as FestivalPreferences['style'] })"
          />
          <label v-for="field in textFields" :key="field" class="verse-field">
            {{ t(`festival.${field}`) }}
            <input
              type="text"
              autocomplete="off"
              :data-festival-field="field"
              :value="fields[field]"
              :aria-invalid="invalid.includes(field)"
              @input="edit(field, $event)"
              @compositionend="edit(field, $event)"
            />
            <small>{{ Array.from(fields[field]).length }}/{{ verseLimits[field] }}</small>
            <span v-if="invalid.includes(field)" role="alert">{{
              t('festival.limit', { max: verseLimits[field] })
            }}</span>
          </label>
          <button
            type="button"
            class="reset"
            data-testid="festival-default-text"
            @click="resetText"
          >
            {{ t('festival.resetText') }}
          </button>
          <Select
            data-testid="festival-font"
            :class="{ 'full-width': options.font === 'brush' }"
            :label="t('festival.font')"
            :model-value="options.font"
            :options="fontOptions"
            @update:model-value="change({ font: $event as FestivalPreferences['font'] })"
          />
          <FestivalColorPicker
            v-if="options.font === 'default'"
            :options="options"
            :banner="festivalVerse(config, options).banner"
            @change="change({ color: $event })"
          />
          <label v-for="key in margins" :key="key" class="range"
            >{{ t(`festival.${key}`) }}
            <RangeSlider
              :model-value="options[key]"
              :label="t(`festival.${key}`)"
              :value-text="options[key] + '%'"
              :min="festivalRanges[key][0]"
              :max="festivalRanges[key][1]"
              :step="5"
              @update:model-value="change({ [key]: $event })"
            />
          </label>
          <label v-for="key in ['couplets', 'banner'] as const" :key="key"
            >{{ t(`festival.${key}`) }}
            <Switch
              :model-value="options[key]"
              :label="t(`festival.${key}`)"
              :data-festival-switch="key"
              @update:model-value="change({ [key]: $event })"
            />
          </label>
        </div>
        <div v-else-if="pane === 'effects'" class="controls">
          <label
            >{{ t('settings.petAnimations') }}
            <Switch
              v-model="draft.petAnimations"
              :label="t('settings.petAnimations')"
              data-testid="scene-motion"
            />
          </label>
          <label
            >{{ t('festival.snow')
            }}<Switch
              :model-value="options.snow"
              :label="t('festival.snow')"
              data-festival-switch="snow"
              @update:model-value="change({ snow: $event })"
          /></label>
          <Select
            data-testid="festival-density"
            :label="t('festival.density')"
            :model-value="options.density"
            :options="densityOptions"
            @update:model-value="change({ density: $event as FestivalPreferences['density'] })"
          />
          <label v-for="key in snowfall" :key="key" class="range"
            >{{ t(`festival.${key}`) }}
            <RangeSlider
              :model-value="options[key]"
              :label="t(`festival.${key}`)"
              :value-text="options[key] + '%'"
              :min="festivalRanges[key][0]"
              :max="festivalRanges[key][1]"
              :step="5"
              @update:model-value="change({ [key]: $event })"
            />
          </label>
          <label v-for="key in motion" :key="key"
            >{{ t(`festival.${key}`) }}
            <Switch
              :model-value="options[key]"
              :label="t(`festival.${key}`)"
              :data-festival-switch="key"
              @update:model-value="change({ [key]: $event })"
            />
          </label>
        </div>
        <div v-else class="controls">
          <label
            >{{ t('settings.sceneVisible', { label }) }}
            <Switch
              :model-value="prefs.visible"
              :label="t('settings.sceneVisible', { label })"
              data-testid="scene-visible"
              @update:model-value="emit('change', { visible: $event })"
            />
          </label>
          <label class="range"
            >{{ t('settings.sceneSize', { label }) }}
            <RangeSlider
              :model-value="prefs.size"
              :label="t('settings.sceneSize', { label })"
              :value-text="prefs.size + '%'"
              :min="60"
              :max="120"
              :step="5"
              @update:model-value="emit('change', { size: $event })"
            />
          </label>
          <label v-for="key in scenery" :key="key"
            >{{ t(`festival.${key}`) }}
            <Switch
              :model-value="options[key]"
              :label="t(`festival.${key}`)"
              :data-festival-switch="key"
              @update:model-value="change({ [key]: $event })"
            />
          </label>
          <label
            >{{ t('settings.sceneTexture') }}
            <Switch
              :model-value="prefs.texture"
              :label="t('settings.sceneTexture')"
              data-testid="scene-texture"
              @update:model-value="emit('change', { texture: $event })"
            />
          </label>
          <label class="range"
            >{{ t('settings.sceneIntensity') }}
            <RangeSlider
              :model-value="prefs.intensity"
              :label="t('settings.sceneIntensity')"
              :value-text="prefs.intensity + '%'"
              :min="0"
              :max="100"
              :step="5"
              @update:model-value="emit('change', { intensity: $event })"
            />
          </label>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.festival-settings {
  margin-top: 18px;
  container-type: inline-size;
  color: var(--text-primary);
  font-size: 12px;
}
.festival-heading,
.modes,
.tabs,
.reset,
.controls label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.festival-heading {
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.festival-heading strong {
  font-size: 14px;
}
.festival-heading .reset {
  margin-left: auto;
}
.modes,
.tabs {
  padding: 3px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  gap: 3px;
}
.tabs button {
  flex: 1;
}
button {
  cursor: pointer;
  border-radius: 7px;
  padding: 6px 11px;
  color: var(--text-secondary);
}
button[aria-pressed='true'] {
  color: var(--text-on-accent);
  background: linear-gradient(var(--accent-solid), var(--accent-active));
  box-shadow: var(--shadow-sm);
}
button[aria-pressed='false']:hover {
  background: var(--bg-hover);
}
.reset {
  color: var(--accent);
  padding: 4px 0;
  width: fit-content;
}
.reset:hover {
  text-decoration: underline;
}
.options-body {
  display: grid;
  grid-template-columns: minmax(0, 43fr) minmax(0, 57fr);
  align-items: start;
  gap: 20px;
}
.live-preview {
  position: relative;
  isolation: isolate;
  aspect-ratio: 1.28;
  overflow: hidden;
  border-radius: 14px;
  background: var(--bg-workspace);
  border: 1px solid var(--border-default);
}
.controls {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 13px 17px;
  margin-top: 16px;
}
.controls label {
  position: relative;
  justify-content: space-between;
  flex-wrap: wrap;
  min-height: 28px;
}
.controls :deep(.ui-select-trigger) {
  font-size: 12px;
}
.controls input[type='text'] {
  height: var(--height-select);
  min-width: 0;
  width: 100%;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-sm);
  background: var(--control-bg);
  padding: 0 9px;
  font: inherit;
}
.controls input:focus-visible,
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.verse-field small {
  position: absolute;
  right: 8px;
  top: 33px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.controls .verse-field input {
  padding-right: 48px;
}
.verse-field span {
  color: var(--error);
}
.controls .range {
  align-content: flex-start;
}
.controls .full-width {
  grid-column: 1/-1;
}
@container (max-width:780px) {
  .options-body {
    grid-template-columns: 1fr;
  }
  .live-preview {
    width: 100%;
    max-height: 320px;
    aspect-ratio: 1.9;
  }
}
@container (max-width:420px) {
  .controls {
    grid-template-columns: 1fr;
  }
}
</style>
