<script setup lang="ts">
import { computed } from 'vue'
import type { FestivalPreferences } from '@shared/market/festival'
import ChristmasSnowfall from '../christmas/ChristmasSnowfall.vue'

const props = defineProps<{ options: FestivalPreferences; front?: boolean; preview?: boolean }>()
const count = computed(() => {
  const [distant, near] = { light: [28, 4], medium: [56, 8], heavy: [88, 12] }[
    props.options.density
  ]
  return props.preview ? Math.ceil(distant / 3) : props.front ? near : distant
})
</script>

<template>
  <ChristmasSnowfall
    class="festival-snow"
    :layer="front ? 'front' : 'back'"
    :count="count"
    :speed="options.speed / 100"
    :size="(options.flakeSize / 100) * (preview ? 0.44 : front ? 1.15 : 0.9)"
    :opacity="(options.opacity / 100) * (front ? 0.55 : 1)"
  />
</template>

<style scoped>
.festival-snow[data-layer='front'] {
  z-index: 1;
  bottom: max(13rem, 24%);
  opacity: 0.9;
}
.festival-snow :deep(.xmas-flake:nth-child(7n) circle) {
  fill: #ffe5ba;
}
.festival-snow :deep(.xmas-flake:not(.xmas-flake--crystal)) {
  filter: drop-shadow(0 1px 2px #e1baa65c);
}
.festival-snow[data-layer='back'] :deep(.xmas-flake--crystal) {
  filter: drop-shadow(0 0 2px #fff);
}
:global([data-scene-animated='false'] .festival-snow) {
  display: none;
}
</style>
