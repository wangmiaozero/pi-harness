<script setup lang="ts">
import { computed, provide, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'
import { useSettingsStore } from '@renderer/stores/settings'
import { normalizeMascotStyle } from '@shared/constants/mascot'
import MascotBackground from './MascotBackground.vue'
import MingShellFrame from './MingShellFrame.vue'
import MacOS27OpticsBackdrop from './MacOS27OpticsBackdrop.vue'
import { usePetStore } from '@renderer/stores/pet'
import { useAmbience } from '@renderer/utils/ambience'
import ThemeScene from './ThemeScene.vue'
import DesktopBar from './DesktopBar.vue'
import { desktopPack, desktopSettings } from '@renderer/utils/desktop'
import Sidebar from './Sidebar.vue'
import { usageReceiptAction } from '@renderer/components/providers/useUsageBilling'
import TitleBar from './TitleBar.vue'
import StarshipCockpitBackdrop from '@renderer/components/starship/StarshipCockpitBackdrop.vue'
import StarshipCockpitFrame from '@renderer/components/starship/StarshipCockpitFrame.vue'
import StarshipCockpitInterior from '@renderer/components/starship/StarshipCockpitInterior.vue'
import StarshipCruiser from '@renderer/components/starship/StarshipCruiser.vue'
import ChristmasGarland from '@renderer/components/christmas/ChristmasGarland.vue'
import ChristmasScene from '@renderer/components/christmas/ChristmasScene.vue'
import ChristmasSnowOverlay from '@renderer/components/christmas/ChristmasSnowOverlay.vue'
import ChristmasSnowPanel from '@renderer/components/christmas/ChristmasSnowPanel.vue'
import { useChristmasEffects } from '@renderer/components/christmas/snow/snow-settings'
import PetStatus from '@renderer/components/pet/PetStatus.vue'
import {
  activeThemeScene,
  scenePreferences,
  getActiveVisualSkin,
  installRevision,
  isStarshipCockpitActive
} from '@renderer/utils/visual-skin'
import { muralOptions, muralStyle } from '@renderer/utils/mural'
import { landscapeOptions, landscapeStyle } from '@renderer/utils/landscape'
import { journalOptions, journalStyle } from '@renderer/utils/journal'
import { panoramaStyle, panoramaOptions, panoramaMotion } from '@renderer/utils/panorama'
import { isMingDynastySkin } from '@renderer/utils/skin-catalog'

const route = useRoute()
const settings = useSettingsStore()
const pet = usePetStore()
const isWorkspace = computed(() => route.path.startsWith('/workspace'))
const mascotStyle = computed(() => normalizeMascotStyle(settings.settings?.mascotStyle))
const starshipCockpitActive = computed(() => isStarshipCockpitActive(settings.settings))
const visualSkin = computed(() => {
  // Re-resolve when the installed theme catalog finishes loading after startup.
  void installRevision.value
  return getActiveVisualSkin(settings.settings)
})
const activeScene=computed(()=>activeThemeScene(settings.settings))
const ambientStyle=useAmbience(activeScene)
provide('chat-code-colors', computed(() => !!activeScene.value?.scene.mural))
provide(usageReceiptAction, shallowRef())
const artwork = computed(() => {
  const active = activeThemeScene(settings.settings)
  if (!active) return
  const preset = settings.settings?.themeScenes?.[active.packId]?.selected ?? active.scene.defaultId
  if (active.scene.mural) {
    const prefs = scenePreferences(active.scene, settings.settings?.themeScenes?.[active.packId])
    const options = muralOptions(active.scene.mural, prefs.selected, prefs.mural?.[prefs.selected])
    return {
      preset: prefs.selected,
      mural: options,
      style: muralStyle(options, prefs.texture, prefs.visible)
    }
  }
  if (desktopPack(active.packId)) {
    const { options } = desktopSettings(active.packId)
    return {
      preset,
      desktop: active.packId,
      style: {
        '--desktop-font': options.value.font
          ? 'Tahoma, Verdana, Arial, "Microsoft YaHei", sans-serif'
          : 'inherit'
      }
    }
  }
  if (active.scene.journal)
    return {
      preset,
      style: journalStyle(journalOptions(active.packId, active.scene.journal, preset))
    }
  if (active.scene.panorama) {
    const options = panoramaOptions(active.packId, preset, active.scene.panorama)
    return { preset, style: panoramaStyle(options) }
  }
  const options = landscapeOptions(active.packId, preset)
  return options ? { preset, style: landscapeStyle(options) } : undefined
})
const sceneTexture = computed(() => {
  const active = activeThemeScene(settings.settings)
  if (active?.scene.layers.texture)
    return settings.settings?.themeScenes?.[active.packId]?.texture ?? true
  return undefined
})
const mingDynastyActive = computed(() => isMingDynastySkin(visualSkin.value?.id))
const christmasActive = computed(() => visualSkin.value?.id === 'christmas-snowman')
const focused = ref(document.hasFocus())
function syncFocus() {
  focused.value = document.hasFocus()
}
const pageVisible = ref(document.visibilityState === 'visible')
const visualAnimationsEnabled = computed(
  () => (settings.settings?.petAnimations ?? true) && pageVisible.value
)
const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
const reducedMotion = ref(motionQuery?.matches ?? false)
provide(
  panoramaMotion,
  computed(() => ({
    enabled:
      !!visualSkin.value?.sceneMotion && visualAnimationsEnabled.value && !reducedMotion.value,
    focused: focused.value
  }))
)
// Stays mounted while the window is hidden so settled snow survives; it only pauses.
const christmasEffectsEnabled = computed(
  () => christmasActive.value && (settings.settings?.petAnimations ?? true) && !reducedMotion.value
)
const christmasEffects = useChristmasEffects()
const christmasLightsVisible = computed(
  () => christmasActive.value && (!christmasEffectsEnabled.value || christmasEffects.lights)
)

function syncVisibility(): void {
  pageVisible.value = document.visibilityState === 'visible'
}

function syncMotion(): void {
  reducedMotion.value = motionQuery?.matches ?? false
}

onMounted(() => {
  window.addEventListener('focus', syncFocus)
  window.addEventListener('blur', syncFocus)
  document.addEventListener('visibilitychange', syncVisibility)
  motionQuery?.addEventListener('change', syncMotion)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', syncFocus)
  window.removeEventListener('blur', syncFocus)
  document.removeEventListener('visibilitychange', syncVisibility)
  motionQuery?.removeEventListener('change', syncMotion)
})
</script>

<template>
  <div
    data-testid="app-shell"
    class="app-shell relative flex h-full flex-col overflow-hidden bg-[var(--bg-window)]"
    :data-visual-skin="visualSkin?.id"
    :style="[artwork?.style,ambientStyle]"
    :data-mural-night="artwork?.mural?.switches.night"
    :data-landscape="artwork?.preset"
    :data-art-paused="artwork ? !focused : undefined"
    :data-scene-texture="sceneTexture"
    :data-scene-animated="visualSkin?.sceneMotion && visualAnimationsEnabled && !reducedMotion"
  >
    <MacOS27OpticsBackdrop />
    <ThemeScene v-if="activeScene?.scene.weather && isWorkspace" shell />
    <TitleBar
      :starship-cockpit="starshipCockpitActive"
      :ming-dynasty="mingDynastyActive"
      :zhang-juzheng="visualSkin?.id === 'zhang-juzheng-snow'"
    />
    <div
      v-if="christmasLightsVisible"
      class="christmas-titlebar-trim"
      data-testid="christmas-titlebar-trim"
      aria-hidden="true"
    >
      <ChristmasGarland v-if="!christmasEffectsEnabled" :animated="visualAnimationsEnabled" />
    </div>
    <div class="app-body relative z-[2] flex min-h-0 flex-1">
      <Sidebar />
      <div
        class="starship-viewport-root relative isolate min-h-0 flex-1 overflow-hidden bg-[var(--bg-workspace)]"
      >
        <StarshipCockpitBackdrop
          v-if="starshipCockpitActive"
          :workspace="isWorkspace"
          :animated="visualAnimationsEnabled"
        />
        <StarshipCockpitInterior
          v-if="starshipCockpitActive && isWorkspace"
          :animated="visualAnimationsEnabled"
        />
        <ChristmasScene
          v-if="christmasActive"
          :workspace="isWorkspace"
          :animated="visualAnimationsEnabled"
          :snowfall="!christmasEffectsEnabled"
        />
        <MascotBackground
          v-if="!christmasActive && (!isWorkspace || !visualSkin?.portrait)"
          :style="mascotStyle"
          :state="pet.state"
          :enabled="Boolean(visualSkin)"
          :animated="visualAnimationsEnabled"
          :context="isWorkspace ? 'workspace' : 'page'"
        />
        <PetStatus
          v-if="
            starshipCockpitActive &&
            isWorkspace &&
            Boolean(settings.settings?.petStatusText ?? true)
          "
          :key="`${pet.state}:${pet.currentTool ?? ''}`"
          class="starship-navigator-bubble"
          tail="left"
          :state="pet.state"
          :current-tool="pet.currentTool"
          aria-hidden="true"
        />
        <main
          class="relative z-10 h-full min-h-0"
          :class="isWorkspace ? 'overflow-hidden' : 'overflow-y-auto'"
        >
          <slot />
        </main>
        <StarshipCruiser
          v-if="starshipCockpitActive && isWorkspace"
          :animated="visualAnimationsEnabled"
        />
      </div>
    </div>
    <DesktopBar v-if="artwork && 'desktop' in artwork && artwork.desktop" :pack-id="artwork.desktop" />
    <StarshipCockpitFrame v-if="starshipCockpitActive" />
    <MingShellFrame v-if="mingDynastyActive" />
    <ChristmasSnowOverlay v-if="christmasEffectsEnabled" :animated="pageVisible" />
    <ChristmasSnowPanel v-if="christmasEffectsEnabled" />
  </div>
</template>
