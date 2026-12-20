<script setup lang="ts">
import { computed, inject, ref, watchEffect } from 'vue'
import {
  panoramaMotion,
  panoramaOptions,
  panoramaStyle,
  type Panorama
} from '@renderer/utils/panorama'
const props = defineProps<{
  packId: string
  preset: string
  config: Panorama
  preview: boolean
  visible: boolean
}>()
const p = computed(() => panoramaOptions(props.packId, props.preset, props.config))
const motion = inject(panoramaMotion, null)
const focused = computed(() => motion?.value.focused ?? false)
const train = ref<HTMLElement>()
const running = computed(() => motion?.value.enabled && !props.preview)
const interval = computed(() => p.value.values.interval)
const travel = computed(() => 16 / (p.value.values.train / 100) / interval.value)
const reverse = computed(() => p.value.reverse)
const moving = computed(
  () => running.value && !p.value.paused.includes('train') && !p.value.hidden.includes('train')
)
const ride = ref<Animation>()
watchEffect((cleanup) => {
  if (!train.value || !moving.value) return
  // The final keyframe holds the train outside the viewport until the next departure.
  const from = reverse.value ? 'translateX(100cqw)' : 'translateX(-100%)'
  const to = reverse.value ? 'translateX(-100%)' : 'translateX(100cqw)'
  const a = train.value.animate(
    [{ transform: from }, { transform: to, offset: travel.value }, { transform: to }],
    {
      duration: interval.value * 1000,
      delay: (-interval.value * travel.value * 1000) / 3,
      iterations: Infinity
    }
  )
  ride.value = a
  cleanup(() => {
    a.cancel()
    ride.value = undefined
  })
})
watchEffect(() => {
  if (focused.value) ride.value?.play()
  else ride.value?.pause()
})
const particles = Array.from({ length: 12 }, (_, i) => ({
  left: (i % 2 ? 87 : 0) + Math.random() * 12 + '%',
  animationDelay: -Math.random() * 24 + 's',
  '--drift': 15 + Math.random() * 13 + 's'
}))
</script>
<template>
  <div
    class="pan"
    :data-time="preset"
    :class="{ still: !running, paused: !focused }"
    :style="panoramaStyle(p)"
  >
    <div class="world">
      <div class="distance">
        <i class="sky" />
        <i class="cloud far" /><i class="cloud near" />
        <i class="ridge" />
        <i class="town" /><i class="sea" /><i class="railway" />
        <i class="street" />
        <i class="light" />
        <i class="water" />
        <i class="reflections" />
        <i ref="train" class="train" />
        <i class="crossing" />
      </div>
      <div v-if="visible" class="building">
        <i class="window-light" /><i class="vendor" /><i class="bike" /><i class="mirror" />
      </div>
      <template v-if="preview"><i class="branch west" /><i class="branch east" /></template>
      <i v-if="preview" class="flowers" />
      <i class="bell"><i class="paper">夏</i></i>
      <template v-if="running">
        <i
          v-for="(style, i) in particles.slice(0, p.values.count)"
          :key="i"
          class="leaf"
          :class="{ petal: i % 3 === 0 }"
          :style="style"
        />
        <i class="birds" />
      </template>
      <template v-if="preset === 'rain'"
        ><i class="rain" /><i class="drops" /><i class="ripple"
      /></template>
    </div>
    <div class="caption">
      <span>{{ p.title }}</span><small>{{ p.subtitle }}</small>
    </div>
  </div>
</template>
<style scoped>
.pan,
.world,
.distance,
.pan i,
.caption {
  position: absolute;
  pointer-events: none;
  user-select: none;
}
.pan,
.world,
.distance {
  inset: 0;
}
.pan {
  --view: var(--scene-horizon);
  --rail: 70.6%;
  --rate: var(--pan-speed);
  --strength: var(--scene-intensity);
  overflow: hidden;
}
.world {
  opacity: var(--strength);

  filter: var(--pan-filter, none);
}
:where(.pan) i,
.building {
  background-size: 100% 100%;
  background-repeat: no-repeat;
}
.distance {
  background: #66bbef;
}
.distance :is(.sky, .ridge, .town, .sea, .railway, .street, .crossing) {
  inset: 0;
  background-image: var(--view);
}
.sky {
  clip-path: inset(0 0 45% 0);
}
.ridge {
  clip-path: polygon(
    0 38%,
    9% 39%,
    20% 42%,
    26% 44%,
    36% 45%,
    44% 48%,
    58% 48%,
    70% 50%,
    90% 53%,
    100% 55%,
    100% 56%,
    0 56%
  );
  mask-image: linear-gradient(transparent 34%, black 45%);
}
.town {
  clip-path: inset(55.7% 0 38% 0);
}
.railway {
  clip-path: inset(68.6% 0 24% 0);
}
.sea {
  clip-path: inset(61.8% 0 31% 0);
}
.street {
  clip-path: inset(75.8% 0 0 0);
}
.crossing {
  clip-path: polygon(
    6.8% 47%,
    7.5% 44%,
    9.3% 46%,
    11% 44%,
    12% 46%,
    10.3% 48%,
    12% 50%,
    11% 51%,
    10% 50%,
    10% 52%,
    12% 52%,
    12% 55%,
    10% 55%,
    10% 72%,
    8.7% 72%,
    8.7% 55%,
    6.5% 55%,
    6.5% 52%,
    9% 52%,
    9% 50%,
    7% 51%,
    7% 49%,
    8.5% 48%
  );
}
.cloud {
  display: var(--pan-show-clouds, block);
  background-image: var(--scene-sun);
  animation: var(--pan-motion-clouds, advection) calc(56s / var(--rate)) ease-in-out infinite
    alternate;
}
.near {
  width: 57%;
  height: 43%;
  left: 16%;
  top: 7%;
}
.far {
  width: 38%;
  height: 24%;
  right: 3%;
  top: 28%;
  scale: -1 1;
  opacity: 0.8;
  animation-duration: calc(96s / var(--rate));
}
.light {
  display: var(--pan-show-glow, block);
  top: -12%;
  right: 5%;
  width: 40%;
  height: 60%;
  background: radial-gradient(ellipse, #fffbc66b, transparent 65%);
  animation: gleam calc(9s / var(--rate)) infinite alternate;
}
.train {
  display: var(--pan-show-train, block);
  background-image: var(--scene-base);
  width: min(29%, 42cqh);
  aspect-ratio: 3.85;
  left: 0;
  bottom: calc(100% - var(--rail));
  transform: translateX(80%);
}
.water,
.reflections {
  left: 40%;
  top: 60%;
  width: 31%;
  height: 8%;
  background: repeating-linear-gradient(177deg, #fffedaab 0 1px, transparent 2px 8px);
  mask-image: radial-gradient(ellipse, black, transparent 65%);
  animation: var(--pan-motion-water, shine) calc(6s / var(--rate)) infinite alternate;
}
.reflections {
  left: 0;
  top: 80%;
  width: 100%;
  height: 20%;
  background: var(--view) bottom/100cqw 100cqh;
  mix-blend-mode: screen;
  animation-name: var(--pan-motion-shimmer, shine);
}
.building {
  position: absolute;
  bottom: 14%;
  right: calc(-14% - var(--pan-position) * 100%);
  width: calc(min(48cqw, 78cqh) * var(--scene-scale));
  height: calc(min(58cqh, 48cqw) * var(--scene-scale));
  background-image: var(--scene-subject);
}
.window-light {
  inset: 46% 8% 12% 4%;
  background: radial-gradient(ellipse, #ffe29950, transparent 74%);
  mix-blend-mode: screen;
  animation: gleam calc(11s / var(--rate)) infinite alternate;
}
.mirror {
  inset: 81% 0 -50%;
  transform: scaleY(-1) skewY(-6deg);
  background-image: var(--scene-subject);
  mask-image: linear-gradient(transparent 55%, #0009);
  animation: var(--pan-motion-shimmer, shine) calc(5s / var(--rate)) infinite alternate;
}
.vendor {
  width: 16%;
  height: 27%;
  bottom: 13%;
  left: 2%;
  background-image: var(--market-skin-vendor);
}
.bike {
  display: var(--pan-show-bike, block);
  left: -17%;
  bottom: 11%;
  width: 26%;
  aspect-ratio: 1.24;
  background-image: var(--market-skin-bike);
  filter: drop-shadow(1px 3px 2px #1237);
}
.branch {
  display: var(--pan-show-branches, block);
  background-image: var(--scene-left);
  top: -6%;
  width: 34%;
  aspect-ratio: 4;
  transform-origin: top;
  animation: var(--pan-motion-branches, sway) calc(7s / var(--rate)) ease-in-out alternate infinite;
}
.east {
  right: -4%;
  scale: -1 1;
  top: -5%;
  animation-delay: -5s;
}
.west {
  left: -9%;
}
.flowers {
  display: var(--pan-show-flowers, block);
  bottom: -5%;
  left: -3%;
  width: calc(22% * var(--pan-flowers));
  aspect-ratio: 1;
  background-image: var(--market-skin-flowers);
}
.bell {
  display: var(--pan-show-bell, block);
  background-image: var(--scene-right);
  width: min(6cqw, 8cqh);
  aspect-ratio: 0.7;
  right: 3%;
  top: 0;
  transform-origin: top;
  animation: var(--pan-motion-bell, swing) calc(4s / var(--rate)) ease-in-out infinite alternate;
}
.bell::after {
  content: '';
  position: absolute;
  left: 67%;
  top: 43%;
  width: 12%;
  aspect-ratio: 1;
  background: radial-gradient(white, transparent 67%);
  animation: var(--pan-motion-bell, gleam) calc(3s / var(--rate)) infinite alternate;
}
.paper {
  top: 95%;
  left: 35%;
  width: 30%;
  height: 87%;
  transform-origin: top;
  background: linear-gradient(100deg, #fff, #ffdcd6 50%, #fff);
  color: #c04434;
  font: 1.2cqw/3 serif;
  text-align: center;
  rotate: 10deg;
  animation: var(--pan-motion-bell, swing) calc(2.5s / var(--rate)) ease-in-out infinite
    alternate-reverse;
}
.caption {
  top: calc(2.2% + var(--pan-y) * 100%);
  left: calc(4% + var(--pan-x) * 100%);
  opacity: var(--pan-opacity);
  font:
    calc(min(3.6cqw, 4.8cqh, 44px) * var(--pan-size))/1.24 'Hiragino Mincho ProN',
    'Yu Mincho',
    'Songti SC',
    serif;
  letter-spacing: 0.09em;
  color: var(--pan-ink);
  text-shadow:
    0 1px 6px #103966a6,
    0 1px 2px #10396677;
  max-width: 52%;
  overflow-wrap: anywhere;
}
.caption span {
  display: var(--pan-show-title, block);
}
.caption span:not(:empty)::after {
  content: '';
  display: block;
  width: 90%;
  height: 2px;
  background: linear-gradient(90deg, transparent, #ffa6a2 24%, #fff1da, transparent);
  transform: rotate(-1deg);
}
.caption small {
  display: var(--pan-show-subtitle, block);
  font-size: 0.38em;
  letter-spacing: 0.18em;
  margin-top: 0.37em;
}
.leaf {
  display: var(--pan-show-leaves, block);
  width: 0.85cqw;
  aspect-ratio: 1.9;
  border-radius: 90% 0;
  background: linear-gradient(160deg, #ebef6b, #4e931d);
  animation: fall calc(var(--drift) / var(--rate)) infinite linear;
}
.petal {
  display: var(--pan-show-petals, block);
  background: #edcbee;
  border-radius: 80% 50%;
}
.birds {
  display: var(--pan-show-birds, block);
  width: 1.5cqw;
  height: 0.55cqw;
  top: 20%;
  background: #174265;
  clip-path: polygon(0 0, 41% 43%, 50% 72%, 65% 32%, 100% 0, 68% 55%, 50% 100%, 36% 65%);
  animation: pass calc(98s / var(--rate)) infinite linear;
}
.pan[data-time='dusk'] {
  --view: var(--market-skin-dusk);
  --rail: 67%;
}
.pan[data-time='night'] {
  --view: var(--market-skin-night);
  --rail: 66%;
}
.pan[data-time='rain'] {
  --view: var(--market-skin-rain);
  --rail: 70%;
}
.pan[data-time='dawn'] {
  --view: var(--market-skin-dawn);
  --rail: 62.8%;
}
.pan:is([data-time='dawn'], [data-time='rain'], [data-time='dusk'], [data-time='night']) .sky {
  clip-path: none;
}
.pan:is([data-time='dawn'], [data-time='rain'], [data-time='dusk'], [data-time='night'])
  :is(.ridge, .town, .railway, .sea, .street, .crossing) {
  display: none;
}
.pan:is([data-time='dusk'], [data-time='night']) .cloud {
  opacity: 0.09;
}
.pan:is([data-time='dusk'], [data-time='night']) :is(.train, .branch, .bike, .vendor) {
  filter: brightness(0.56) saturate(0.8);
}
.pan[data-time='night'] .window-light {
  background: radial-gradient(ellipse, #ffcc799e, transparent 70%);
}
.pan[data-time='dawn'] .cloud {
  opacity: 0.22;
}
.pan[data-time='night'] .light {
  opacity: 0.12;
  animation: none;
}
.pan[data-time='quiet'] :is(.light, .window-light) {
  animation: none;
}
.pan[data-time='dawn'] .light {
  inset: 0;
  width: 100%;
  height: 100%;
  background: linear-gradient(#fff3d226, #ffd58b32 46%, transparent 75%);
}
.pan[data-time='clear'] .near {
  left: 0;
  opacity: 0.72;
}
.pan[data-time='clear'] .light {
  background: radial-gradient(#ffffe8, transparent 63%);
}
.pan[data-time='rain'] .cloud {
  opacity: 0.19;
}
.pan[data-time='rain'] :is(.branch, .vendor, .bike) {
  filter: saturate(0.67) brightness(0.8);
}
.pan[data-time='rain'] .near {
  width: 105%;
  left: -7%;
  height: 70%;
  top: -18%;
}
.pan[data-time='rain'] .light {
  background: radial-gradient(ellipse, #fff9, transparent 60%);
}
.rain {
  inset: -30% -8%;
  background: repeating-linear-gradient(
    105deg,
    transparent 0 17px,
    #ddf8ff85 18px,
    transparent 19px
  );
  mask-image: repeating-linear-gradient(8deg, #000, transparent 2%, transparent 5%);
  opacity: 0.67;
  animation: var(--pan-motion-rain, shower) calc(1s / var(--rate)) infinite linear;
}
.drops {
  inset: 0;
  background:
    radial-gradient(ellipse 3px 5px at 20% 25%, #abcdde55, #fff9 65%, transparent),
    radial-gradient(ellipse 2px 4px at 60% 62%, #78a9ce88, #fff8 65%, transparent);
  background-size:
    67px 119px,
    83px 63px;
  background-repeat: repeat;
  mask-image: linear-gradient(90deg, #000, transparent 21% 77%, #000);
}
.ripple {
  width: 6%;
  height: 1%;
  left: 7%;
  bottom: 12%;
  border-radius: 50%;
  border: 1px solid #fff;
  animation: var(--pan-motion-rain, ripple) calc(3s / var(--rate)) infinite;
}
.still *,
.still *::after,
.paused *::after,
.paused * {
  animation-play-state: paused !important;
}
.still *,
.still *::after {
  animation-name: none !important;
}
@container (width < 850px) {
  .caption {
    font-size: calc(3cqw * var(--pan-size));
  }
  .building {
    right: calc(-18% - var(--pan-position) * 100%);
  }
  .birds,
  .leaf {
    display: none;
  }
}
@keyframes advection {
  to {
    translate: 6cqw 0;
  }
}
@keyframes gleam {
  to {
    opacity: 0.56;
  }
}
@keyframes swing {
  from {
    transform: rotate(-5deg);
  }
  to {
    transform: rotate(9deg);
  }
}
@keyframes sway {
  to {
    transform: skewX(2deg) rotate(1deg);
  }
}
@keyframes shine {
  from {
    opacity: 0.12;
  }
  to {
    translate: 5px 1px;
    opacity: 0.48;
  }
}
@keyframes fall {
  0% {
    transform: translate(0, -6cqh);
  }
  25% {
    transform: translate(4cqw, 43cqh) rotate(155deg);
  }
  60%,
  100% {
    transform: translate(-2cqw, 110cqh) rotate(440deg);
  }
}
@keyframes pass {
  0% {
    transform: translate(-4cqw, 0);
  }
  16%,
  100% {
    transform: translate(106cqw, -11cqh);
  }
}
@keyframes shower {
  to {
    translate: -1.32% 5%;
  }
}
@keyframes ripple {
  from {
    scale: 0.1;
  }
  to {
    scale: 1.4;
    opacity: 0;
  }
}
</style>
