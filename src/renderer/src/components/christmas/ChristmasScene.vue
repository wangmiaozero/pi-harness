<script setup lang="ts">
import { computed } from 'vue'
import { installedThemeImage } from '@renderer/utils/visual-skin'
import ChristmasHero from './ChristmasHero.vue'
import ChristmasSnowfall from './ChristmasSnowfall.vue'

const props = withDefaults(
  defineProps<{ animated?: boolean; workspace?: boolean; snowfall?: boolean }>(),
  {
    animated: true,
    workspace: false,
    snowfall: true
  }
)

const skyLayers = ['sky', 'aurora']
const landscapeLayers = ['sleigh', 'hills']
const images = computed(() => {
  const urls = Object.fromEntries(
    [...skyLayers, ...landscapeLayers].map((layer) => {
      const url = installedThemeImage(`--market-christmas-${layer}`)
      return [layer, url && !props.animated ? `${url}#still` : url]
    })
  )
  return urls
})
</script>

<template>
  <div
    data-testid="christmas-scene"
    class="christmas-scene pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
    :data-animated="animated"
    :data-context="workspace ? 'workspace' : 'page'"
    aria-hidden="true"
  >
    <template v-for="layer in skyLayers" :key="layer">
      <img v-if="images[layer]" :class="`xmas-${layer}`" :src="images[layer]" alt="" />
    </template>
    <div class="xmas-shooting-star" />
    <template v-for="layer in landscapeLayers" :key="layer">
      <img v-if="images[layer]" :class="`xmas-${layer}`" :src="images[layer]" alt="" />
    </template>
    <ChristmasHero class="xmas-scene-hero" :animated="animated" />
    <ChristmasSnowfall v-if="snowfall" layer="back" />
    <div class="xmas-vignette" />
  </div>
</template>

<style scoped>
.christmas-scene > * {
  position: absolute;
}

.xmas-sky {
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.xmas-aurora {
  top: -4%;
  left: -8%;
  width: 116%;
  height: 58%;
  opacity: 0.62;
  mix-blend-mode: screen;
  transform-origin: 50% 0;
  animation: xmas-aurora-drift 28s ease-in-out infinite alternate;
}

.xmas-shooting-star {
  top: 12%;
  left: 18%;
  width: 180px;
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgb(255 255 255 / 0), rgb(255 255 255 / 0.95));
  box-shadow: 0 0 10px rgb(255 255 255 / 0.7);
  opacity: 0;
  transform: rotate(-24deg);
  animation: xmas-shooting-star 14s ease-out infinite;
  animation-delay: 4s;
}

.xmas-sleigh {
  top: 9%;
  left: 0;
  width: clamp(180px, 16vw, 280px);
  height: auto;
  opacity: 0;
  animation: xmas-sleigh-flight 64s linear infinite;
  animation-delay: 6s;
}

.xmas-hills {
  bottom: 0;
  left: 0;
  width: 100%;
  height: 36%;
  object-fit: cover;
  object-position: center bottom;
}

.xmas-scene-hero {
  right: clamp(8px, 2.5vw, 48px);
  bottom: 0;
  width: auto;
  height: min(78%, 820px);
  filter: drop-shadow(0 18px 40px rgb(0 4 20 / 0.45));
}

.christmas-scene[data-context='page'] .xmas-scene-hero {
  height: min(64%, 640px);
  opacity: 0.9;
}

.xmas-vignette {
  inset: 0;
  background:
    radial-gradient(ellipse at 50% 40%, transparent 55%, rgb(1 4 16 / 0.55) 100%),
    linear-gradient(180deg, rgb(2 6 20 / 0.35), transparent 22%);
}

.christmas-scene[data-animated='false'] *,
.christmas-scene[data-animated='false'] :deep(*) {
  animation-play-state: paused !important;
}

@media (prefers-reduced-motion: reduce) {
  .christmas-scene *,
  .christmas-scene :deep(*) {
    animation-play-state: paused !important;
  }
}

@media (max-width: 949px) {
  .christmas-scene[data-context='workspace'] .xmas-scene-hero {
    height: min(56%, 520px);
    opacity: 0.55;
  }
}

@keyframes xmas-aurora-drift {
  0% {
    transform: translateX(-3%) scaleY(0.92);
    opacity: 0.45;
  }
  50% {
    opacity: 0.75;
  }
  100% {
    transform: translateX(3%) scaleY(1.12);
    opacity: 0.55;
  }
}

@keyframes xmas-shooting-star {
  0% {
    opacity: 0;
    transform: translate(0, 0) rotate(-24deg) scaleX(0.3);
  }
  2% {
    opacity: 1;
  }
  7% {
    opacity: 0;
    transform: translate(48vw, 22vh) rotate(-24deg) scaleX(1);
  }
  100% {
    opacity: 0;
    transform: translate(48vw, 22vh) rotate(-24deg) scaleX(1);
  }
}

@keyframes xmas-sleigh-flight {
  0% {
    opacity: 0;
    transform: translate(-30vw, 6vh) rotate(-6deg);
  }
  2% {
    opacity: 0.95;
  }
  12% {
    transform: translate(55vw, -2vh) rotate(-3deg);
  }
  23% {
    opacity: 0.95;
  }
  25% {
    opacity: 0;
    transform: translate(130vw, 4vh) rotate(2deg);
  }
  100% {
    opacity: 0;
    transform: translate(130vw, 4vh) rotate(2deg);
  }
}
</style>
