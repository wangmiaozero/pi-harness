<script setup lang="ts">
import { computed, inject, ref, watchEffect } from 'vue'
import type { ThemeScene, WindowWeather } from '@shared/market/theme-scene'
import { panoramaMotion } from '@renderer/utils/panorama'
import { preferences } from '@renderer/utils/ambience'
import { riverOptions } from '@renderer/utils/river'
const props = defineProps<{
  pack: string
  scene: ThemeScene
  config: WindowWeather
  preview: boolean
  visible: boolean
  preset: string
}>()
const r = riverOptions(props.pack)

const o = preferences(props.pack, props.scene)
const motion = inject(panoramaMotion, null)
const layout = computed(() =>
  r.clock ? 'town' : (props.config.river?.presets?.[props.preset]?.layout ?? 'town')
)
const openWater = computed(() => layout.value === 'open')
const live = computed(
  () =>
    layout.value !== 'still' &&
    !r.quiet &&
    !props.preview &&
    !o.still &&
    !o.focus &&
    !!motion?.value.enabled
)
const night = ref(false)
watchEffect((clean) => {
  if (!r.clock) {
    night.value = props.preset === 'night'
    return
  }
  function tick() {
    const h = new Date().getHours()
    night.value = h < 6 || h >= 18
  }
  tick()
  const timer = setInterval(tick, 60000)
  clean(() => clearInterval(timer))
})
const canvas = ref<HTMLCanvasElement>()
const strength = computed(
  () => ({ light: 0.48, spring: 0.75, medium: 1, heavy: 1.6, storm: 2 })[o.weather]
)
const boat = computed(() => ({
  left: (layout.value === 'close' ? 60 : 66) + r.x * 0.105 + '%',
  top: (layout.value === 'close' ? 78 : 71) + r.y * 0.11 + '%',
  animationDuration: 95 - r.speed * 0.7 + 's'
}))
watchEffect((clean) => {
  const el = canvas.value
  const c = el?.getContext('2d')
  if (!el || !c) return
  const moving = live.value
  const { density, wind, length, speed } = o
  const factor = strength.value
  const { drift, low, rings, drips, flow, petals, rain, density: ringCount } = r
  const eaves = openWater.value ? [] : props.config.river!.eaves
  // All masks use percentages of the same unstretched coordinate grid as the background.
  const panes = openWater.value
    ? [
        [
          [0, 63],
          [100, 63],
          [100, 100],
          [0, 100]
        ] as [number, number][]
      ]
    : props.config.panes
  const drops = Array.from({ length: 1100 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    d: (1 + (i % 3) + Math.random() * 0.8) / 4,
    p: Math.random() * 20
  }))
  let frame = 0,
    last = 0,
    w = 0,
    h = 0,
    water = new Path2D()
  const draw = (now: number) => {
    if (moving) frame = requestAnimationFrame(draw)
    if (last && now - last < (low ? 83 : 32)) return
    last = now
    const t = now * 0.001 * (0.35 + speed * 0.013)
    const slope = (50 - wind) * 0.009 + Math.sin(t * 0.42) * 0.035
    const count = Math.min(
      drops.length,
      Math.floor((w * h * density * factor) / (low ? 320000 : 105000))
    )
    c.clearRect(0, 0, w, h)
    c.save()
    c.clip(water)
    for (let i = 0; i < Math.min(220, (w * h) / 7500) * (low ? 0.35 : 1); i++) {
      const { x, y, d, p } = drops[i]!
      const a = (p + t * (0.54 + d * 0.7)) % 1
      const px = x * w,
        py = (0.62 + 0.38 * y) * h
      if (flow) {
        c.fillStyle = 'rgba(255,231,183,' + (0.18 + 0.17 * Math.sin(p + t * 2)) + ')'
        c.fillRect(px + 12 * Math.sin(t + p), py, 4 + d * 23, 0.9)
      }
      if (!rings || !ringCount || i > ringCount * factor * 1.65 || !density) continue
      const radius = (4 + y * 29) * (0.4 + d) * a
      c.strokeStyle = 'rgba(239,255,255,' + 0.73 * (1 - a) + ')'
      c.lineWidth = 0.65 + y * 0.55
      c.beginPath()
      c.ellipse(px, py, radius, radius * (0.085 + y * 0.075), 0, 0, 7)
      c.stroke()
    }
    c.restore()
    if (drips && density)
      for (const [[x, y], [u, v]] of eaves) {
        for (let j = 0; j < Math.ceil(factor * 2); j++) {
          const a = (t * (0.9 + (x % 3) * 0.18) + j * 0.49 + x) % 1
          const px = ((x + (u - x) * a * a + j * 0.21) * w) / 100,
            py = ((y + (v - y) * a * a) * h) / 100
          c.fillStyle = 'rgba(230,250,255,.64)'
          c.fillRect(px, py, 1.3, 3 + a * 9)
          if (a > 0.77)
            for (let k = -1; k <= 1; k += 2)
              c.fillRect(
                (u * w) / 100 + k * 23 * (a - 0.77),
                (v * h) / 100 - 4 * Math.sin((a - 0.77) * 13),
                1.6,
                1.6
              )
        }
      }
    for (let i = 0; i < count; i++) {
      const { x, y, d } = drops[i]!
      const py = ((y + t * (0.3 + d * 0.66)) % 1) * h
      const px = (x * w + slope * py + w) % w
      const len = (6 + length * 0.54) * d
      c.strokeStyle = 'rgba(236,252,255,' + ((0.1 + 0.57 * d) * rain) / 100 + ')'
      c.lineWidth = 0.35 + d * 0.86
      c.beginPath()
      c.moveTo(px, py)
      c.lineTo(px + slope * len, py + len)
      c.stroke()
    }
    if (petals && !low)
      for (let i = 0; i < Math.round(drift * 0.13); i++) {
        const a = (t * 0.052 + i * 0.144) % 1
        const x = w * (0.94 - 0.29 * a) + 23 * Math.sin(a * 19 + i)
        c.beginPath()
        c.ellipse(x, h * Math.min(0.82, a), 4, 1.9, a * 15, 0, 7)
        c.fillStyle = '#f9c5bbcf'
        c.fill()
      }
  }
  const resize = () => {
    w = el.width = Math.min(1920, el.clientWidth)
    h = el.height = Math.min(1200, el.clientHeight)
    water = new Path2D()
    for (const pane of panes) {
      pane.forEach(([x, y], i) =>
        i ? water.lineTo((x * w) / 100, (y * h) / 100) : water.moveTo((x * w) / 100, (y * h) / 100)
      )
      water.closePath()
    }
    cancelAnimationFrame(frame)
    last = 0
    draw(performance.now())
  }
  const observer = new ResizeObserver(resize)
  observer.observe(el)
  clean(() => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  })
})
</script>
<template>
  <div
    v-if="visible && !r.quiet"
    class="river"
    :data-river="layout"
    :class="{ live: live && !r.low, night, clock: r.clock }"
    :style="{
      filter:
        'brightness(' +
        (0.45 + o.brightness / 100 - (strength - 1) * 0.19) +
        ') saturate(' +
        o.saturation * 2 +
        '%)',
      opacity: o.focus ? 0.22 : r.background / 100,
      '--lamp': o.glow / 65
    }"
  >
    <template v-if="layout !== 'still'">
      <i v-if="o.mist" class="fog" :style="{ opacity: r.fog / 100 }" />
      <i v-if="o.flash && o.weather === 'storm'" class="flash" />
      <i
        v-for="([x, y], i) in openWater ? [] : config.lights"
        :key="i"
        class="glow"
        :class="{ pulse: o.flame }"
        :style="{ left: x + '%', top: y + '%' }"
      />
      <div v-if="r.boat" class="vessel" :class="{ travel: r.travel }" :style="boat">
        <div class="boat" :class="{ bob: r.float }">
          <i
            v-if="r.reflection"
            class="reflection"
            :style="{ '--reflected-lamp': (r.lampstrength * o.glow) / 4875 }"
          /><i
            v-if="r.lamp"
            class="lamp"
            :style="{ opacity: (r.lampstrength * o.glow) / 4875 }"
          /><i v-if="r.wake" class="wake" />
        </div>
      </div>
      <canvas ref="canvas" />
      <i v-if="r.lantern && !openWater" class="red" :class="{ sway: r.sway }" />
      <template v-if="r.willow"
        ><i
          v-for="([x, y], i) in config.foliage"
          :key="i"
          class="willow"
          :data-right="i"
          :class="{ sway: o.leaves }"
          :style="{
            left: (i ? x : x - 21) + '%',
            top: y + '%',
            animationDuration: 7 + i * 2 + 's'
          }"
      /></template>
    </template>
    <i class="veil" :style="{ opacity: r.veil / 100 }" />
  </div>
</template>
<style scoped>
.river,
.river * {
  position: absolute;
  pointer-events: none;
}
.river {
  inset: 0;
  overflow: hidden;
  background: var(--scene-subject) center/100% 100%;
  isolation: isolate;
}
.clock {
  background-image: var(--market-skin-day);
}
.night {
  background-image: var(--market-skin-night);
}
canvas,
.veil {
  inset: 0;
  width: 100%;
  height: 100%;
}
.veil {
  z-index: 2;
  background: #f2eedf;
}
.flash,
.fog {
  inset: 0 0 40%;
  background: radial-gradient(ellipse at 51% 48%, #edf8fba8, transparent 51%);
}
.flash {
  opacity: 0;
}
.glow {
  width: 12%;
  height: 30%;
  transform: translate(-50%, -50%);
  background: radial-gradient(#ffac3f55, transparent 67%);
  opacity: var(--lamp);
  mix-blend-mode: screen;
}
.vessel {
  z-index: 1;
  width: calc(7.9% * var(--scene-scale));
  transform: translateY(-100%);
  opacity: var(--scene-intensity);
  max-width: 8%;
}
.river[data-river='close'] .vessel {
  width: calc(14% * var(--scene-scale));
  max-width: 14%;
}
.boat,
.reflection {
  width: 100%;
  aspect-ratio: 1.86;
  background: var(--market-skin-boat) center/contain no-repeat;
}
.vessel .boat {
  position: relative;
  filter: brightness(0.82) saturate(0.78);
  box-shadow: 0 9px 6px -10px white;
}
.reflection {
  top: 78%;
  transform: scaleY(-0.65);
  transform-origin: 50% 50%;
  opacity: 0.65;
  filter: blur(1.4px);
  mask-image: linear-gradient(transparent, #000);
}
.reflection:has(+ .lamp)::before {
  content: '';
  position: absolute;
  inset: 5% 26% 40% 65%;
  opacity: var(--reflected-lamp);
  background: repeating-linear-gradient(0deg, #ffda79 0 3px, transparent 3px 6px);
}
.live .reflection {
  animation: reflect 2.4s ease-in-out infinite alternate;
}
@keyframes reflect {
  to {
    scale: 1.035 0.92;
    translate: 1px -1px;
    opacity: 0.48;
  }
}
.lamp {
  left: 68%;
  top: 42%;
  width: 5%;
  height: 13%;
  background: #fff5b0;
  border-radius: 40%;
  box-shadow:
    0 0 7px 3px orange,
    0 0 23px 9px #ff8b16;
  opacity: var(--lamp);
}
.willow {
  width: 26%;
  height: 32%;
  background: var(--market-skin-willow) top/100% 100% no-repeat;
  transform-origin: top;
  filter: brightness(0.58) saturate(0.54);
  translate: 0 -52%;
}
.willow[data-right='1'] {
  translate: -45% -30%;
}
.red {
  left: 85%;
  top: 32%;
  width: 2.1%;
  aspect-ratio: 0.61;
  background: var(--market-skin-red) center/contain no-repeat;
  transform-origin: top;
  filter: drop-shadow(0 0 8px #ff9e47);
}
.wake {
  width: 110%;
  left: -4%;
  height: 18%;
  bottom: -4%;
  border-bottom: 1px solid #fffbd6a8;
  border-radius: 50%;
  box-shadow: 0 3px 0 #ffffff47;
}
.live .wake {
  animation: wake 4s ease-out infinite;
}
@keyframes wake {
  to {
    scale: 1.15 1.8;
    opacity: 0;
  }
}
.live .sway {
  animation: rock 5s ease-in-out infinite alternate;
}
.live .bob {
  animation: bob 5s ease-in-out infinite alternate;
}
.live .travel {
  animation: drift 70s ease-in-out infinite alternate;
}
.live .fog {
  animation: mist 36s ease-in-out infinite alternate;
}
.live .pulse {
  animation: pulse 6s ease-in-out infinite alternate;
}
.live .flash {
  animation: flash 28s linear infinite;
}
@keyframes rock {
  from {
    rotate: -3deg;
  }
  to {
    rotate: 4deg;
  }
}
@keyframes bob {
  to {
    translate: 0 3px;
    rotate: 1deg;
  }
}
@keyframes drift {
  to {
    translate: -70% 0;
  }
}
@keyframes mist {
  from {
    translate: -13% 0;
  }
  to {
    translate: 15% 5%;
  }
}
@keyframes pulse {
  to {
    opacity: 0.25;
  }
}
@keyframes flash {
  94%,
  100% {
    opacity: 0;
  }
  97% {
    opacity: 0.28;
  }
}
</style>
