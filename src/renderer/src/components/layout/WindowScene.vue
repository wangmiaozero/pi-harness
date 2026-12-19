<script setup lang="ts">
import { computed, inject, ref, watchEffect } from 'vue'
import type { ThemeScene, WindowWeather } from '@shared/market/theme-scene'
import { marketFileUrl } from '@shared/market/urls'
import { panoramaMotion } from '@renderer/utils/panorama'
import { preferences } from '@renderer/utils/ambience'
const props = defineProps<{
  pack: string
  scene: ThemeScene
  config: WindowWeather
  preview: boolean
  visible: boolean
  size: number
}>()
const o = preferences(props.pack, props.scene)
const clockClear = ref<string>()
const clockImage = ref<string>()
watchEffect((clean) => {
  if (!o.clock || props.preview || o.quiet || !props.visible) {
    clockImage.value = undefined
    return
  }
  function tick() {
    const hour = new Date().getHours()
    const scene = props.scene.items.find((i) => i.id === (hour >= 6 && hour < 18 ? 'day' : 'night'))
    if (scene) {
      const url = (file: string) => 'url("' + marketFileUrl('theme', props.pack, file) + '")'
      clockImage.value = url(scene.image)
      clockClear.value = scene.clear ? url(scene.clear) : 'none'
    }
  }
  const timer = window.setInterval(tick, 60000)
  tick()
  clean(() => clearInterval(timer))
})
const canvas = ref<HTMLCanvasElement>()
const motion = inject(panoramaMotion, null)
const moving = computed(() => !props.preview && !o.still && !o.focus && !!motion?.value.enabled)
const at = ([x, y]: number[]) => ({ left: x + '%', top: y + '%' })
const regions = computed(() => props.config.regions ?? [])
const excluded = computed(() => regions.value.filter((r) => o.hidden.includes(r.id)))
const cover = computed(() =>
  regions.value.filter(
    (r) => o.hidden.includes(r.id) || (r.outline && (o.offset || o.vertical || props.size !== 100))
  )
)
const strength = computed(
  () => ({ light: 0.45, spring: 0.75, medium: 1, heavy: 1.7, storm: 2 })[o.weather]
)
watchEffect((clean) => {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  const { density, speed, length, wind, beads, trails } = o
  const live = moving.value
  const cadence = motion?.value.focused ? 32 : 66
  const factor = strength.value
  const panes = props.config.panes
  let frame = 0,
    last = 0
  const drops = Array.from({ length: 900 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    depth: (1 + (i % 3) + Math.random() * 0.65) / 4,
    phase: Math.random() * 30
  }))
  function resize() {
    if (!el || !ctx) return
    const w = (el.width = Math.min(1800, el.clientWidth))
    const h = (el.height = Math.min(1125, el.clientHeight))
    const mask = new Path2D()
    for (const pane of panes) {
      pane.forEach(([x, y], i) =>
        i ? mask.lineTo((x * w) / 100, (y * h) / 100) : mask.moveTo((x * w) / 100, (y * h) / 100)
      )
      mask.closePath()
    }
    ctx.clip(mask)
    last = 0
    draw(performance.now())
  }
  function draw(now: number) {
    if (!el || !ctx) return
    if (live) frame = requestAnimationFrame(draw)
    if (last && now - last < cadence) return
    last = now
    const w = el.width,
      h = el.height
    const t = now * 0.001 * (0.3 + speed * 0.014)
    const drift = (wind - 50) * 0.003 + Math.sin(t * 0.6) * 0.018
    const count = Math.min(900, Math.floor(((w * h) / 230000) * factor * density))
    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < count; i++) {
      const { x, y, depth: d, phase } = drops[i]!
      const py = ((y + t * d * 0.83) % 0.72) * h
      const px = w * (0.29 + x * 0.7) + drift * py
      const h0 = (4 + length * 0.52) * d
      ctx.strokeStyle = 'rgba(211,237,255,' + (0.1 + d * 0.34) + ')'
      ctx.lineWidth = 0.4 + d * 0.85
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px + drift * h0, py + h0)
      ctx.stroke()
      if (!beads || i % 3) continue
      const slide = i % 9 === 0
      const cy = h * ((y + (slide ? t * 0.027 * d : 0)) % 0.7)
      const cx = w * (0.3 + x * 0.69) + (slide ? Math.sin(cy * 0.08 + phase) * 1.3 : 0)
      // Water collecting on the same path grows back slowly after a drop passes.
      let r = slide ? 1.6 + d * 1.55 : 0.55 + d
      if (slide) {
        const target = h * (0.13 + (phase % 0.42))
        const separation = target - cy
        const small =
          Math.min(1, Math.max(0, (Math.abs(separation) - r) / (separation > 0 ? 2 : 90))) * 1.4
        if (small > 0) {
          ctx.fillStyle = '#d6f7ff96'
          ctx.beginPath()
          ctx.arc(
            w * (0.3 + x * 0.69) + Math.sin(target * 0.08 + phase) * 1.3,
            target,
            small,
            0,
            Math.PI * 2
          )
          ctx.fill()
        }
        if (separation <= r) r = Math.hypot(r, 1.4 * Math.max(0, 1 + separation / 90))
      }
      if (slide && trails) {
        ctx.strokeStyle = '#ddf6ff50'
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.bezierCurveTo(cx - 2, cy - 16, cx + 3, cy - 20, cx, cy - 43 * d)
        ctx.stroke()
      }
      ctx.fillStyle = '#071e2d77'
      ctx.beginPath()
      ctx.ellipse(cx, cy, r, r * 1.4, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#efffffce'
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0.35, 2.6)
      ctx.stroke()
    }
  }
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    resize()
  })
  observer.observe(el)
  clean(() => {
    observer.disconnect()
    cancelAnimationFrame(frame)
  })
})
</script>
<template>
  <div
    v-if="visible && !o.quiet"
    class="window-art"
    :class="{ live: moving }"
    :style="{
      filter: 'brightness(' + (0.45 + o.brightness / 100) + ') saturate(' + o.saturation * 2 + '%)',
      opacity: ((o.focus ? 0.24 : 1) * o.opacity) / 100,
      ...(clockImage ? { '--scene-subject': clockImage, '--scene-clear': clockClear } : {}),
      '--light-color':
        'hsl(' +
        (48 - o.warmth * 0.3) +
        ' ' +
        (25 + o.warmth * 0.75) +
        '% ' +
        (90 - o.warmth * 0.36) +
        '% / 54%)',
      '--gust': strength + 'px'
    }"
  >
    <i
      v-for="r in cover"
      :key="r.id"
      class="clean"
      :style="{
        maskImage:
          'radial-gradient(ellipse ' +
          r.radius[0] +
          '% ' +
          r.radius[1] +
          '% at ' +
          r.center[0] +
          '% ' +
          r.center[1] +
          '%, black 80%, transparent)'
      }"
    />
    <template v-for="r in cover" :key="'object-' + r.id">
      <i
        v-if="r.outline && !o.hidden.includes(r.id)"
        class="object"
        :style="{
          clipPath: 'polygon(' + r.outline.map(([x, y]) => x + '% ' + y + '%').join(',') + ')',
          transformOrigin: r.center[0] + '% ' + r.center[1] + '%',
          transform: 'translate(' + o.offset + '%,' + o.vertical + '%) scale(' + size / 100 + ')'
        }"
      />
    </template>
    <template v-if="!o.focus">
      <template v-for="(pane, i) in config.panes" :key="i">
        <div
          v-if="o.mist || o.leaves || o.flash"
          class="pane"
          :style="{
            clipPath: 'polygon(' + pane.map(([x, y]) => x + '% ' + y + '%').join(',') + ')'
          }"
        >
          <i v-if="o.mist" class="mist" />
          <i v-if="o.flash && o.weather === 'storm' && moving" class="flash" />
          <i
            v-if="o.leaves && config.foliage[i]"
            class="leaves"
            :style="{
              maskImage:
                'radial-gradient(ellipse 10% 13% at ' +
                config.foliage[i]![0] +
                '% ' +
                config.foliage[i]![1] +
                '%,black,transparent)',
              animationDuration: 5 + i * 1.6 + 's'
            }"
          />
        </div>
      </template>
      <canvas
        ref="canvas"
        :style="{ opacity: 'calc(var(--scene-intensity) * ' + o.rainOpacity / 100 + ')' }"
      />
      <i
        v-for="(pt, i) in config.lights"
        v-show="!excluded.some((r) => r.light === i)"
        :key="i"
        class="lamp"
        :class="{ flicker: o.flame }"
        :style="{ ...at(pt), opacity: o.glow / 100, width: (i ? 7 : 19) + '%' }"
      />
      <template v-if="config.steam && o.steam && !excluded.some((r) => r.steam)"
        ><i
          v-for="i in 3"
          :key="i"
          class="vapor"
          :style="{ ...at(config.steam), animationDelay: -i * 1.6 + 's' }"
      /></template>
    </template>
  </div>
</template>
<style scoped>
.clean {
  background: var(--scene-clear) center/100% 100% no-repeat;
}
.object {
  background: var(--scene-subject) center/100% 100% no-repeat;
  filter: drop-shadow(0 3px 4px #16090066);
}
.clean,
.object,
.window-art,
.pane,
canvas,
.leaves,
.flash {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.window-art,
.leaves {
  background: var(--scene-subject) center/100% 100% no-repeat;
}
canvas,
.pane {
  opacity: var(--scene-intensity);
}
i {
  position: absolute;
}
.lamp {
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  background: radial-gradient(var(--light-color), transparent 68%);
  mix-blend-mode: screen;
}
.vapor {
  width: 1.1%;
  height: 6%;
  border-left: 3px solid #fff7e77a;
  border-radius: 60%;
  filter: blur(3px);
  transform: translateY(-100%);
}
.mist {
  top: 15%;
  left: 25%;
  width: 69%;
  height: 43%;
  background: radial-gradient(ellipse, #def6ff29, transparent 65%);
}
.live .mist {
  animation: cloud 28s infinite alternate ease-in-out;
}
.live .vapor {
  animation: steam 4.8s infinite ease-out;
}
.live .flicker {
  animation: ember 2.3s infinite alternate ease;
}
.live .leaves {
  animation: breeze 6s infinite alternate ease-in-out;
}
.live .flash {
  animation: lightning 51s infinite;
}
@keyframes breeze {
  to {
    transform: translate(calc(var(--gust) * 3), var(--gust));
  }
}
@keyframes cloud {
  to {
    transform: translateX(30%);
  }
}
@keyframes lightning {
  80%,
  84% {
    background: transparent;
  }
  81% {
    background: #daeaff38;
  }
}
@keyframes steam {
  0% {
    opacity: 0;
    transform: translate(-35%, -58%);
  }
  35% {
    opacity: 0.9;
  }
  100% {
    opacity: 0;
    transform: translate(25%, -180%) rotate(15deg);
  }
}
@keyframes ember {
  40% {
    filter: brightness(0.8);
  }
  100% {
    filter: brightness(1.3);
  }
}
</style>
