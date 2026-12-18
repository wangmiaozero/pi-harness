<script setup lang="ts">
import { computed } from 'vue'
import { snowflakes } from './christmas-scene'

const props = withDefaults(
  defineProps<{
    layer?: 'back' | 'front'
    count?: number
    size?: number
    speed?: number
    opacity?: number
  }>(),
  { layer: 'back', count: undefined, size: 1, speed: 1, opacity: 1 }
)

const CRYSTAL =
  'M12 1V23M2.5 6.5L21.5 17.5M2.5 17.5L21.5 6.5M12 1L9.5 3.5M12 1L14.5 3.5M12 23L9.5 20.5M12 23L14.5 20.5M2.5 6.5L3.4 9.9M2.5 6.5L5.9 5.6M21.5 17.5L20.6 14.1M21.5 17.5L18.1 18.4M2.5 17.5L5.9 18.4M2.5 17.5L3.4 14.1M21.5 6.5L18.1 5.6M21.5 6.5L20.6 9.9'

const flakes = computed(() =>
  props.layer === 'front'
    ? snowflakes(props.count ?? 22, 4242, true)
    : snowflakes(props.count ?? 64, 1225)
)
</script>

<template>
  <div class="xmas-snowfall" :data-layer="layer" aria-hidden="true">
    <svg
      v-for="(flake, index) in flakes"
      :key="index"
      class="xmas-flake"
      :class="{ 'xmas-flake--crystal': flake.crystal }"
      viewBox="0 0 24 24"
      focusable="false"
      :style="{
        left: `${flake.left}%`,
        width: `${flake.size * size}px`,
        height: `${flake.size * size}px`,
        opacity: flake.opacity * opacity,
        animationDuration: `${flake.duration / speed}s`,
        animationDelay: `${flake.delay / speed}s`,
        '--xmas-drift': `${flake.drift}px`
      }"
    >
      <path
        v-if="flake.crystal"
        :d="CRYSTAL"
        fill="none"
        stroke="#ffffff"
        stroke-width="1.6"
        stroke-linecap="round"
      />
      <circle v-else cx="12" cy="12" r="11" fill="#ffffff" />
    </svg>
  </div>
</template>

<style scoped>
.xmas-snowfall {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.xmas-flake {
  position: absolute;
  top: -40px;
  will-change: transform;
  animation-name: xmas-fall;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.xmas-flake:not(.xmas-flake--crystal) {
  filter: drop-shadow(0 0 3px rgb(255 255 255 / 0.6));
}

.xmas-flake--crystal {
  animation-name: xmas-fall-spin;
  filter: drop-shadow(0 0 4px rgb(190 225 255 / 0.85));
}

.xmas-snowfall[data-layer='front'] .xmas-flake {
  filter: blur(0.4px);
}

@keyframes xmas-fall {
  0% {
    transform: translate3d(0, 0, 0);
  }
  50% {
    transform: translate3d(calc(var(--xmas-drift) * 0.6), 55vh, 0);
  }
  100% {
    transform: translate3d(var(--xmas-drift), 112vh, 0);
  }
}

@keyframes xmas-fall-spin {
  0% {
    transform: translate3d(0, 0, 0) rotate(0);
  }
  100% {
    transform: translate3d(var(--xmas-drift), 112vh, 0) rotate(240deg);
  }
}
</style>
