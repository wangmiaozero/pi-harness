<script setup lang="ts">
import { GARLAND_UNIT_WIDTH, GARLAND_WIRE, garlandBulbs } from './christmas-scene'

withDefaults(defineProps<{ animated?: boolean }>(), { animated: true })

const COLORS = ['#ff4d5e', '#ffd25a', '#55d6ff', '#7dff9a', '#ff8bd8'] as const
// Enough spans for a 5K-wide window; the container clips the rest.
const units = Array.from({ length: 40 }, (_, unit) => garlandBulbs(unit))
</script>

<template>
  <div
    data-testid="christmas-garland"
    class="christmas-garland pointer-events-none select-none"
    :data-animated="animated"
    aria-hidden="true"
  >
    <svg
      v-for="(bulbs, unit) in units"
      :key="unit"
      :viewBox="`0 0 ${GARLAND_UNIT_WIDTH} 30`"
      :width="GARLAND_UNIT_WIDTH"
      height="30"
      focusable="false"
    >
      <path :d="GARLAND_WIRE" fill="none" stroke="#1d3b2a" stroke-width="2" />
      <path :d="GARLAND_WIRE" fill="none" stroke="#3f7d55" stroke-width="0.8" opacity="0.8" />
      <g
        v-for="(bulb, index) in bulbs"
        :key="index"
        class="christmas-garland__bulb"
        :style="{ animationDelay: `${bulb.delay}s`, color: COLORS[bulb.color] }"
      >
        <rect :x="bulb.x - 2.5" :y="bulb.y - 1" width="5" height="5" rx="1" fill="#2a3a30" />
        <circle :cx="bulb.x" :cy="bulb.y + 10" r="9" fill="currentColor" opacity="0.28" />
        <ellipse :cx="bulb.x" :cy="bulb.y + 9" rx="3.6" ry="5" fill="currentColor" />
        <ellipse :cx="bulb.x - 1.1" :cy="bulb.y + 7.2" rx="1" ry="1.6" fill="#fff" opacity="0.8" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.christmas-garland {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  height: 30px;
  overflow: hidden;
}

.christmas-garland svg {
  flex: none;
}

.christmas-garland__bulb {
  animation: christmas-garland-chase 2.4s ease-in-out infinite;
}

.christmas-garland[data-animated='false'] .christmas-garland__bulb {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .christmas-garland__bulb {
    animation-play-state: paused;
  }
}

@keyframes christmas-garland-chase {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 1;
  }
}
</style>
