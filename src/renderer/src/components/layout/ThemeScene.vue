<script setup lang="ts">
import MuralScene from './MuralScene.vue'
import { muralOptions } from '@renderer/utils/mural'
import RiverScene from './RiverScene.vue'
import WindowScene from './WindowScene.vue'
import AmbientPlayer from './AmbientPlayer.vue'
import { computed } from 'vue'
import { festivalVerse } from '@shared/market/theme-scene'
import { landscapeOptions, landscapeStyle } from '@renderer/utils/landscape'
import DesktopScene from './DesktopScene.vue'
import { desktopPack } from '@renderer/utils/desktop'
import JournalScene from './JournalScene.vue'
import PosterScene from './PosterScene.vue'
import PanoramaScene from './PanoramaScene.vue'
import FestivalScene from './FestivalScene.vue'
import FestivalSnow from './FestivalSnow.vue'
import type { AppSettings } from '@shared/ipc/api-types'
import { marketFileUrl } from '@shared/market/urls'
import { SPRING_THEME_PACKS } from '@shared/market/style-packs'
import { lanternCharacter } from '@renderer/utils/spring-festival'
import { useSettingsStore } from '@renderer/stores/settings'
import { activeThemeScene, scenePreferences } from '@renderer/utils/visual-skin'

const props = defineProps<{ preview?: AppSettings; shell?:boolean }>()
const store = useSettingsStore()

const view = computed(() => {
  const settings = props.preview ?? store.settings
  const active = activeThemeScene(settings)
  if (!settings || !active) return
  const { packId, scene } = active
  const prefs = scenePreferences(scene, settings.themeScenes?.[packId])
  const subject = scene.items.find((item) => item.id === prefs.selected)
  if (!subject) return

  // Only the selected subject receives an image URL. Missing bitmaps paint nothing.
  const image = (file?: string) =>
    file ? `url("${marketFileUrl('theme', packId, file)}")` : 'none'
  const { layers } = scene
  const art = landscapeOptions(packId, prefs.selected)
  return {
    scene,
    mural: scene.mural && muralOptions(scene.mural, prefs.selected, prefs.mural?.[prefs.selected]),
    texture: prefs.texture,
    journal: scene.journal,
    panorama: scene.panorama,
    packId,
    subject,
    art,
    preset: prefs.selected,
    intensity: prefs.intensity,
    festival:
      scene.festival && prefs.festival
        ? {
            options: prefs.festival,
            intensity: prefs.intensity / 100,
            verse: festivalVerse(scene.festival, prefs.festival)
          }
        : undefined,
    size: prefs.size,
    visible: prefs.visible,
    showBase: !subject.floating && Boolean(layers.base),
    style: {
      ...(art ? landscapeStyle(art) : {}),
      '--scene-clear': image(subject.clear),
      '--scene-texture': image(prefs.texture ? layers.texture : undefined),
      '--scene-left': image(layers.topLeft),
      '--scene-right': image(layers.topRight),
      '--scene-sun': image(layers.sun),
      '--scene-horizon': image(layers.horizon),
      '--scene-base': image(layers.base),
      '--scene-subject': image(prefs.visible || scene.mural || scene.journal || scene.panorama?.layout === 'poster' ? subject.image : undefined),
      '--scene-scale': (subject.scale * prefs.size) / 100,
      '--scene-x': subject.anchorX - 0.5,
      '--scene-y': subject.anchorY,
      '--scene-intensity': prefs.intensity / 100
    }
  }
})
</script>

<template>
  <AmbientPlayer
    v-if="view?.scene.audio && !preview && !shell"
    :key="view.packId"
    :preset="view.preset"
  />
  <DesktopScene
    v-if="view && desktopPack(view.packId)"
    :scene-style="view.style"
    :pack-id="view.packId"
    :preset="view.preset"
    :visible="view.visible"
    :preview="!!preview"
  />
  <div
    v-else-if="view && (!view.scene.weather || preview || shell)"
    aria-hidden="true"
    class="theme-scene"
    :class="{ 'theme-scene-preview': preview }"
    :style="view.style"
    :data-landscape="view.art ? view.preset : undefined"
    :data-testid="preview ? 'theme-scene-preview' : 'theme-scene'"
  >
    <MuralScene
      v-if="view.mural"
      :key="view.packId + '/' + view.preset"
      :options="view.mural"
      :texture="view.texture"
      :visible="view.visible"
      :preview="!!preview"
      :data-preset="view.preset"
    />
    <RiverScene
      v-else-if="view.scene.weather?.river"
      :key="view.packId"
      :config="view.scene.weather"
      :scene="view.scene"
      :pack="view.packId"
      :preview="!!preview"
      :visible="view.visible"
      :preset="view.preset"
    />
    <WindowScene v-else-if="view.scene.weather" :key="view.packId" :size="view.size" :config="view.scene.weather" :scene="view.scene" :pack="view.packId" :preview="!!preview" :visible="view.visible" />
    <JournalScene
      v-else-if="view.journal"
      :config="view.journal"
      :pack-id="view.packId"
      :season="view.preset"
      :visible="view.visible"
      :preview="!!preview"
    />
    <PosterScene
      v-else-if="view.panorama?.layout === 'poster'"
      :visible="view.visible"
      :config="view.panorama"
      :preset="view.preset"
      :pack-id="view.packId"
      :preview="!!preview"
    />
    <PanoramaScene
      v-else-if="view.panorama"
      :visible="view.visible"
      :config="view.panorama"
      :preset="view.preset"
      :pack-id="view.packId"
      :preview="!!preview"
    />
    <div v-else class="scenery">
      <FestivalScene
        v-if="view.festival"
        v-bind="view.festival"
        :preview="!!preview"
        :subject="view.visible ? view.subject.id : undefined"
      />
      <template v-else>
        <div class="sky-left" />
        <div class="horizon" />
        <div class="margin">
          <template v-if="view.art">
            <div class="art-mist"></div>
            <div class="art-water"></div>
            <div class="art-dust"></div>
          </template>
          <div class="sun" />
          <div
            class="sky-right"
            :data-sign="view.packId === SPRING_THEME_PACKS.springOfTheGoat ? lanternCharacter : undefined"
          />
          <div v-if="view.showBase" class="base" />
          <div
            v-if="view.visible"
            class="subject"
            :class="{ floating: view.subject.floating }"
            :data-scene-subject="view.subject.id"
          />
        </div>
        <template v-if="view.art">
          <div class="art-title">
            {{ view.art.title }}<span v-if="view.art.seal">{{ view.art.seal }}</span>
          </div>
          <div class="art-verse">{{ view.art.verse }}<br />{{ view.art.second }}</div>
          <div class="art-cloud"></div>
          <div class="art-waves"></div>
        </template>
      </template>
    </div>
  </div>
  <FestivalSnow
    v-if="view?.festival?.options.snow && !preview"
    :options="view.festival.options"
    front
  />
</template>

<style scoped>
.theme-scene {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  container-type: size;
  pointer-events: none;
  user-select: none;
}
.theme-scene::before {
  position: absolute;
  inset: 0;
  background: var(--scene-texture) repeat center / 380px;
  mask-image: linear-gradient(transparent, black 8%);
  opacity: 0.32;
  mix-blend-mode: multiply;
  content: '';
}
.scenery {
  /* Same width preference as the live transcript and its drag handles. */
  --gutter: max(0px, (100cqw - var(--chat-content-max-width, 760px)) / 2 - 16px);
  --space: var(--gutter);
  --left: var(--gutter);
  --stage: min(100cqw, 40cqh, 340px);
  --figure: min(var(--stage) * 0.9 * var(--scene-scale), 100cqw, 43cqh);
  --ledge: min(40cqh, var(--stage) * 0.88 + 11cqh);
  position: absolute;
  inset: 0;
}
/* Above this breakpoint the chat and composer use 16px/132px side padding. */
@media (min-width: 1080px) {
  .scenery {
    --space: calc(var(--gutter) + 58px);
    --left: max(0px, var(--gutter) - 58px);
  }
}
.theme-scene-preview .scenery {
  --space: 52cqw;
  --left: 46cqw;
  --stage: min(100cqw, 59cqh);
  --figure: min(var(--stage) * 0.9 * var(--scene-scale), 100cqw, 64cqh);
  --ledge: 30cqh;
}
.scenery div {
  position: absolute;
  background-repeat: no-repeat;
  background-size: contain;
}
.sky-left {
  top: 0;
  left: -4%;
  width: min(calc(var(--left) * 1.28), 38cqh);
  height: 20%;
  background-image: var(--scene-left);
  opacity: calc(var(--scene-intensity) * 0.72);
}
.scenery .horizon {
  inset: auto 0 0;
  height: min(31cqh, 21cqw);
  background-image: var(--scene-horizon);
  background-size: 100% 100%;
  opacity: var(--scene-intensity);
  mask-image:
    linear-gradient(
      to right,
      black,
      black calc(var(--left) * 0.72),
      transparent var(--left),
      transparent calc(100% - var(--space)),
      black calc(100% - var(--space) * 0.7),
      black
    ),
    linear-gradient(transparent 60%, rgb(0 0 0 / 22%) 90%, rgb(0 0 0 / 44%));
}
.theme-scene-preview .horizon {
  mask-image: none;
}
.margin {
  container: scene-margin / inline-size;
  overflow: hidden;
  inset: 0 0 0 auto;
  width: var(--space);
}
.sun {
  top: 1.5%;
  right: calc(var(--stage) * 0.56);
  width: calc(var(--stage) * 0.42);
  aspect-ratio: 1;
  background-image: var(--scene-sun);
  opacity: var(--scene-intensity);
}
.sky-right {
  top: 4%;
  right: 0;
  width: calc(var(--stage) * 0.86);
  height: 23%;
  background-image: var(--scene-right);
  background-position: top right;
  opacity: var(--scene-intensity);
}
.scenery .base {
  top: calc(100% - var(--ledge));
  right: calc(var(--stage) * -0.22 - var(--figure) * var(--scene-x));
  width: calc(var(--stage) * 2);
  height: calc(var(--ledge) + 1px);
  background-image: var(--scene-base);
  background-size: 100% 100%;
  opacity: var(--scene-intensity);
  mask-image: linear-gradient(to right, transparent 48%, black 65%);
}
.subject {
  top: calc(100% - var(--ledge) - var(--figure) * var(--scene-y));
  right: max(0px, (var(--stage) - var(--figure)) / 2);
  width: var(--figure);
  aspect-ratio: 1;
  background-image: var(--scene-subject);
}
.margin:has(.base) .subject::after {
  position: absolute;
  top: calc(100% * var(--scene-y) - 0.5%);
  left: calc(37% + 100% * var(--scene-x));
  width: 26%;
  height: 5%;
  background: radial-gradient(ellipse, rgb(74 35 14 / 36%), transparent 70%);
  opacity: var(--scene-intensity);
  content: '';
}
.subject.floating {
  top: calc(48% - var(--figure) * var(--scene-y));
}
@container scene-margin (width < 88px) {
  .margin > div {
    display: none;
  }
}
@container (height < 360px) {
  .theme-scene:not(.theme-scene-preview) .scenery {
    display: none;
  }
}
</style>
