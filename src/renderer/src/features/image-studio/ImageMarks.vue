<script setup lang="ts">
import { computed } from 'vue'
import { markAnchor, markBounds, pinRadius, type ImageMark } from './markup'

const props = defineProps<{
  marks: readonly ImageMark[]
  width: number
  height: number
  activeId?: string | null
}>()

const badge = computed(() => Math.max(10, Math.round(Math.min(props.width, props.height) * 0.024)))
const pin = computed(() => pinRadius(props.width, props.height))
const points = (stroke: { x: number; y: number }[]) =>
  stroke.map((point) => `${point.x},${point.y}`).join(' ')
const bounds = computed(() =>
  Object.fromEntries(
    props.marks
      .filter((mark) => mark.kind === 'rectangle' || mark.kind === 'ellipse')
      .map((mark) => [mark.id, markBounds(mark, props.width, props.height)])
  )
)
</script>

<template>
  <svg
    class="image-marks"
    :viewBox="`0 0 ${width} ${height}`"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <g v-for="mark in marks" :key="mark.id" :class="{ 'is-active': mark.id === activeId }">
      <g v-if="mark.kind === 'brush'" class="image-marks__brush">
        <template v-for="(stroke, index) in mark.strokes" :key="index">
          <circle
            v-if="stroke.length === 1"
            class="image-marks__paint"
            :cx="stroke[0].x"
            :cy="stroke[0].y"
            :r="mark.size / 2"
          />
          <polyline
            v-else
            class="image-marks__stroke"
            :points="points(stroke)"
            :stroke-width="mark.size"
          />
        </template>
      </g>
      <circle
        v-else-if="mark.kind === 'pin'"
        class="image-marks__spot"
        :cx="markAnchor(mark).x"
        :cy="markAnchor(mark).y"
        :r="pin"
        :stroke-width="badge / 5"
      />
      <rect
        v-else-if="mark.kind === 'rectangle'"
        class="image-marks__spot"
        :x="bounds[mark.id].left"
        :y="bounds[mark.id].top"
        :width="bounds[mark.id].right - bounds[mark.id].left"
        :height="bounds[mark.id].bottom - bounds[mark.id].top"
        :stroke-width="badge / 5"
      />
      <ellipse
        v-else
        class="image-marks__spot"
        :cx="(bounds[mark.id].right + bounds[mark.id].left) / 2"
        :cy="(bounds[mark.id].bottom + bounds[mark.id].top) / 2"
        :rx="(bounds[mark.id].right - bounds[mark.id].left) / 2"
        :ry="(bounds[mark.id].bottom - bounds[mark.id].top) / 2"
        :stroke-width="badge / 5"
      />
    </g>
    <g v-for="(mark, index) in marks" :key="'badge-' + mark.id" class="image-marks__badge">
      <circle :cx="markAnchor(mark).x" :cy="markAnchor(mark).y" :r="badge" :stroke-width="badge / 6" />
      <text
        :x="markAnchor(mark).x"
        :y="markAnchor(mark).y"
        :font-size="badge * 1.15"
        text-anchor="middle"
        dominant-baseline="central"
      >
        {{ index + 1 }}
      </text>
    </g>
  </svg>
</template>

<style scoped>
.image-marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}
/* Strokes are opaque inside a translucent group so overlapping strokes keep one tint. */
.image-marks__brush {
  opacity: 0.45;
}
.is-active .image-marks__brush {
  opacity: 0.6;
}
.image-marks__stroke {
  fill: none;
  stroke: #ff4878;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.image-marks__paint {
  fill: #ff4878;
}
.image-marks__spot {
  fill: rgb(255 72 120 / 0.16);
  stroke: rgb(255 255 255 / 0.9);
  stroke-dasharray: 6 5;
}
.image-marks__badge circle {
  fill: #ff3d75;
  stroke: #fff;
}
.image-marks__badge text {
  fill: #fff;
  font-weight: 700;
  font-family: var(--font-sans, system-ui);
}
</style>
