<script setup lang="ts">
import { computed, inject } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, RotateCcw } from '@lucide/vue'
import type { ScenePreferences, ThemeScene as Scene } from '@shared/market/theme-scene'
import { marketFileUrl } from '@shared/market/urls'
import MuralOptions from './MuralOptions.vue'
import RiverOptions from './RiverOptions.vue'
import AmbientOptions from './AmbientOptions.vue'
import { ambienceKey, selectAmbientPreset, resetAmbience } from '@renderer/utils/ambience'
import DesktopOptions from './DesktopOptions.vue'
import { desktopPack, desktopSettings } from '@renderer/utils/desktop'
import LandscapeOptions from './LandscapeOptions.vue'
import { landscapeFor, landscapeOptions, saveLandscape } from '@renderer/utils/landscape'
import JournalOptions from './JournalOptions.vue'
import { saveJournal } from '@renderer/utils/journal'
import PanoramaOptions from './PanoramaOptions.vue'
import { resetPanorama } from '@renderer/utils/panorama'
import FestivalSettings from './FestivalSettings.vue'
import ThemeScene from '@renderer/components/layout/ThemeScene.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import { getActiveVisualSkin, scenePreferences } from '@renderer/utils/visual-skin'
import { SETTINGS_DRAFT_KEY } from './draft-key'

const props = defineProps<{ scene: Scene; packId: string }>()
const ambience = inject(ambienceKey, null)
const draft = inject(SETTINGS_DRAFT_KEY)!
const { locale, t } = useI18n()
const prefs = computed(() => scenePreferences(props.scene, draft.value.themeScenes?.[props.packId]))
const hasChoices = computed(() => props.scene.items.length > 1)
const supportsMotion = computed(() => getActiveVisualSkin(draft.value)?.sceneMotion)
const label = computed(() => localize(props.scene.label))
const name = computed(() =>
  localize(props.scene.items.find((item) => item.id === prefs.value.selected)!.name)
)

function localize(labels: Record<string, string>) {
  return labels[locale.value] ?? labels['en-US']
}

function reset() {
  if (props.scene.mural) update(scenePreferences(props.scene))
  else if (props.scene.weather || props.scene.audio) {
    if (ambience?.value?.packId === props.packId) ambience.value.reset()
    else resetAmbience(props.packId, props.scene)
    update(scenePreferences(props.scene))
  }
  else if (desktopPack(props.packId)) {
    desktopSettings(props.packId).save()
    update({ selected: props.scene.defaultId, visible: true, intensity: 90, size: 100 })
  } else if (props.scene.journal) {
    saveJournal(props.packId)
    update(scenePreferences(props.scene))
  } else if (props.scene.panorama) {
    for (const item of props.scene.items) resetPanorama(props.packId, item.id)
    update(scenePreferences(props.scene))
  } else if (landscapeFor(props.packId)) {
    for (const item of props.scene.items)
      saveLandscape(props.packId, item.id, landscapeOptions(props.packId, item.id, true)!)
    update(scenePreferences(props.scene))
  } else update({ selected: props.scene.defaultId, visible: true })
}
function update(patch: Partial<ScenePreferences[string]>) {
  if (patch.selected && props.scene.weather?.river)
    selectAmbientPreset(props.packId, props.scene, patch.selected)
  draft.value.themeScenes = {
    ...draft.value.themeScenes,
    [props.packId]: { ...prefs.value, ...patch }
  }
}
</script>

<template>
  <FestivalSettings
    v-if="scene.festival && prefs.festival"
    :key="packId"
    :scene="scene"
    :config="scene.festival"
    :options="prefs.festival"
    :prefs="prefs"
    :label="label"
    @change="update"
  />
  <section
    v-else
    class="scene-options"
    :class="{ 'scene-single': !hasChoices }"
    :aria-label="label"
    data-testid="scene-options"
  >
    <div class="scene-heading">
      <h3>{{ label }}</h3>
      <button v-if="hasChoices" type="button" data-testid="scene-reset" @click="reset">
        <RotateCcw aria-hidden="true" :size="13" />
        {{ t('settings.sceneReset') }}
      </button>
    </div>
    <div class="scene-body">
      <div class="scene-preview">
        <ThemeScene :preview="draft" />
        <strong v-if="hasChoices">{{ name }}</strong>
      </div>
      <div v-if="hasChoices" class="scene-grid" role="group" :aria-label="label">
        <button
          v-for="item in scene.items"
          :key="item.id"
          :data-scene-option="item.id"
          type="button"
          :aria-pressed="item.id === prefs.selected"
          :title="localize(item.name)"
          @click="update({ selected: item.id, visible: true })"
        >
          <img
            :src="marketFileUrl('theme', packId, item.thumbnail)"
            loading="lazy"
            decoding="async"
            alt=""
            @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"
          />
          <span>{{ localize(item.name) }}</span>
          <Check v-if="item.id === prefs.selected" aria-hidden="true" :size="12" />
        </button>
      </div>
    </div>
    <div class="scene-controls">
      <label>
        {{ t('settings.sceneVisible', { label }) }}
        <Switch
          :model-value="prefs.visible"
          :label="t('settings.sceneVisible', { label })"
          data-testid="scene-visible"
          @update:model-value="update({ visible: $event })"
        />
      </label>
      <label>
        {{ t('settings.sceneSize', { label }) }}
        <input
          data-testid="scene-size"
          type="range"
          min="60"
          max="120"
          step="5"
          :disabled="!prefs.visible"
          :value="prefs.size"
          @input="update({ size: ($event.target as HTMLInputElement).valueAsNumber })"
        />
        <output>{{ prefs.size }}%</output>
      </label>
      <label v-if="scene.layers.texture">
        {{ t('settings.sceneTexture') }}
        <Switch
          :model-value="prefs.texture"
          :label="t('settings.sceneTexture')"
          data-testid="scene-texture"
          @update:model-value="update({ texture: $event })"
        />
      </label>
      <label>
        {{ t('settings.sceneIntensity') }}
        <input
          data-testid="scene-intensity"
          type="range"
          min="0"
          max="100"
          step="5"
          :value="prefs.intensity"
          @input="update({ intensity: ($event.target as HTMLInputElement).valueAsNumber })"
        />
        <output>{{ prefs.intensity }}%</output>
      </label>
      <label v-if="supportsMotion">
        {{ t('settings.petAnimations') }}
        <Switch
          v-model="draft.petAnimations"
          :label="t('settings.petAnimations')"
          data-testid="scene-motion"
        />
      </label>
    </div>
    <MuralOptions
      v-if="scene.mural"
      :config="scene.mural"
      :preset="prefs.selected"
      :edits="prefs.mural?.[prefs.selected]"
      @change="update({ mural: { ...prefs.mural, [prefs.selected]: $event } })"
    />
    <RiverOptions
      v-if="scene.weather?.river"
      :key="packId"
      :pack="packId"
      :config="scene.weather.river"
    />
    <AmbientOptions v-if="scene.weather||scene.audio" :key="packId" :scene="scene" :pack="packId" />
    <DesktopOptions v-if="desktopPack(packId)" :pack-id="packId" />
    <JournalOptions
      v-if="scene.journal"
      :pack-id="packId"
      :config="scene.journal"
      :season="prefs.selected"
    />
    <PanoramaOptions
      v-if="scene.panorama"
      :config="scene.panorama"
      :pack-id="packId"
      :preset="prefs.selected"
    />
    <LandscapeOptions v-if="landscapeFor(packId)" :pack-id="packId" :preset="prefs.selected" />
  </section>
</template>

<style scoped>
.scene-options {
  container-type: inline-size;
  margin-top: 16px;
  font-size: 12px;
  color: var(--text-primary);
}
.scene-heading,
.scene-heading button,
.scene-controls label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.scene-heading {
  justify-content: space-between;
  margin-bottom: 10px;
}
.scene-heading h3 {
  font-size: 13px;
  font-weight: 600;
}
.scene-heading button {
  color: var(--accent);
  cursor: pointer;
}
.scene-heading button:hover {
  text-decoration: underline;
}
.scene-body {
  display: grid;
  grid-template-columns: minmax(190px, 34%) 1fr;
  gap: 12px;
}
.scene-preview {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-height: 165px;
  padding: 17px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background-color: var(--bg-workspace);
}
.scene-preview strong {
  position: absolute;
  top: 42%;
  max-width: 46%;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.scene-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}
.scene-grid button {
  position: relative;
  min-width: 0;
  padding: 5px 2px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background-color: var(--bg-surface-raised);
  cursor: pointer;
}
.scene-grid button:hover {
  background-color: var(--bg-hover);
}
.scene-grid button[aria-pressed='true'] {
  border-color: var(--accent);
  background-color: var(--bg-selected);
}
.scene-grid button:focus-visible,
.scene-heading button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.scene-grid img {
  width: 100%;
  height: 54px;
  object-fit: contain;
}
.scene-grid span {
  display: block;
  font-size: 11px;
  overflow-wrap: anywhere;
}
.scene-grid svg {
  position: absolute;
  top: 3px;
  right: 3px;
  color: var(--accent);
}
.scene-controls {
  display: grid;
  grid-template-columns: 1fr 1.6fr;
  gap: 14px 36px;
  padding: 16px 4px 4px;
}
.scene-controls label {
  justify-content: space-between;
}
.scene-controls input {
  appearance: auto;
  flex: 1;
  min-width: 42px;
  max-width: 180px;
  accent-color: var(--accent-solid);
}
.scene-controls output {
  min-width: 4ch;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.scene-single {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 264px), 1fr));
  column-gap: 24px;
}
.scene-single .scene-heading {
  grid-column: 1 / -1;
}
.scene-single .scene-body,
.scene-single .scene-controls {
  grid-template-columns: 1fr;
}
.scene-single .scene-controls {
  padding-block: 8px;
}
@container (max-width: 710px) {
  .scene-body {
    grid-template-columns: 1fr;
  }
}
@container (max-width: 475px) {
  .scene-controls {
    grid-template-columns: 1fr;
  }
  .scene-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
