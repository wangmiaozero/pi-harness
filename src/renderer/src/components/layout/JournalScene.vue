<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { journalOptions, journalStyle, verseNumber, type Journal } from '@renderer/utils/journal'
import { panoramaMotion } from '@renderer/utils/panorama'
import ChristmasSnowfall from '../christmas/ChristmasSnowfall.vue'
const props = defineProps<{
  config: Journal
  packId: string
  season: string
  visible: boolean
  preview: boolean
}>()
const scene = computed(() => journalOptions(props.packId, props.config, props.season))
const p = computed(() => scene.value.prefs)
const v = computed(() => scene.value.values)
const motion = inject(panoramaMotion, null)
const animate = computed(() => !props.preview && !!motion?.value.enabled)
const active = computed(() => animate.value && motion?.value.focused)
const step = ref(0)
const now = ref(new Date())
watch(
  () => p.value.rotation,
  (mode) => {
    step.value = mode === 'random' ? Math.floor(Math.random() * props.config.verses.length) : 0
  },
  { immediate: true }
)
watch(
  [() => p.value.rotation, () => v.value.seconds, active, () => scene.value.show('verse')],
  ([mode, seconds, on, visible], _, cleanup) => {
    if (!on || !visible || !['timer', 'random', 'daily'].includes(mode)) return
    let timer: number
    function schedule() {
      const date = new Date()
      now.value = date
      const delay =
        mode === 'daily'
          ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() -
            date.getTime()
          : seconds * 1000
      timer = window.setTimeout(() => {
        step.value +=
          mode === 'random' ? 1 + Math.floor(Math.random() * (props.config.verses.length - 1)) : 1
        schedule()
      }, delay)
    }
    schedule()
    cleanup(() => window.clearTimeout(timer))
  },
  { immediate: true }
)
const verse = computed(() =>
  p.value.rotation === 'custom'
    ? p.value
    : props.config.verses[verseNumber(p.value, props.config.verses.length, step.value, now.value)]!
)
const boat = ref<HTMLElement>()
const drift = ref<Animation>()
watch(
  [
    boat,
    animate,
    () => scene.value.run('boat'),
    () => v.value.boatSpeed,
    () => v.value.interval,
    () => v.value.speed
  ],
  ([node, on, move, speed, interval, rate], _, cleanup) => {
    if (!node || !on || !move) return
    const travel = (20 * 100) / speed
    const end = travel / interval
    const a = node.animate(
      [
        { opacity: 0, transform: 'translateX(-8cqw)' },
        { opacity: 1, offset: end * 0.12 },
        { opacity: 1, offset: end * 0.88 },
        { opacity: 0, transform: 'translateX(8cqw)', offset: end },
        { opacity: 0 }
      ],
      {
        iterations: Infinity,
        duration: (interval * 100000) / rate,
        delay: (-travel * 50000) / rate
      }
    )
    drift.value = a
    cleanup(() => {
      a.cancel()
      drift.value = undefined
    })
  }
)
watch([active, drift], ([on, a]) => (on ? a?.play() : a?.pause()))
</script>
<template>
  <div
    :key="season"
    class="journal"
    :style="journalStyle(scene)"
    :data-season="season"
    :data-mode="p.mode"
    :class="{ serif: p.serif, still: !animate, paused: !active }"
  >
    <div class="valley" />
    <div class="atlas" />
    <div class="land">
      <div class="sunrise" />
      <div class="falls" />
      <div class="falls far" />
      <div class="cloud" />
      <div class="cloud near" />
      <div class="hamlet" />
      <div v-if="scene.run('shimmer')" class="ripples" />
      <div v-if="scene.show('boat')" ref="boat" class="boat"><i /></div>
      <div class="pine" />
      <div class="plum" />
      <div v-if="scene.run('birds')" class="flock"><i v-for="n in 3" :key="n" /></div>
      <template v-if="animate">
        <ChristmasSnowfall
          v-if="scene.run('snow')"
          :count="v.count * 3"
          :speed="v.speed / 100"
          :size="0.66"
          :opacity="0.85"
        />
        <template v-for="kind in ['rain', 'petals'] as const" :key="kind">
          <i
            v-for="n in scene.run(kind) ? v.count * (kind === 'rain' ? 3 : 1) : 0"
            :key="n"
            :class="kind"
            :style="{
              left:
                (kind === 'rain' ? (n * 37) % 100 : n % 2 ? (n * 7) % 17 : 85 + ((n * 5) % 15)) +
                '%',
              animationDelay: -n * 3.79 + 's',
              '--duration': (kind === 'rain' ? 1.6 + (n % 4) * 0.24 : 10 + (n % 7)) + 's'
            }"
          />
        </template>
      </template>
    </div>
    <template v-if="scene.scroll">
      <div class="ridge" />
      <div class="canopy" />
      <div v-if="animate && scene.run('flash')" class="glint" />
      <template v-for="kind in ['dust', 'sand'] as const" :key="kind">
        <i
          v-for="n in animate && scene.run(kind) ? 12 : 0"
          :key="n"
          :class="kind"
          :style="{
            left: ((n * 29) % 100) + '%',
            top: ((n * 43) % 99) + '%',
            animationDelay: -n * 2.63 + 's'
          }"
        />
      </template>
    </template>
    <div v-if="visible" class="traveler">
      <template v-if="scene.scroll"
        ><i class="cloak" /><i class="ribbons" /><i class="hem"
      /></template>
    </div>
    <div class="inscription">
      <b>{{ p.title }}</b><span v-if="p.seal">{{ p.seal }}</span
      ><strong v-if="p.motto">{{ p.motto }}</strong>
    </div>
    <div :key="verse.text" class="poem" :class="{ vertical: p.vertical, changed: step > 0 }">
      {{ verse.text }}<small>{{ verse.author }} {{ verse.work }}</small>
    </div>
  </div>
</template>
<style scoped>
.journal,
.journal div,
.journal i {
  position: absolute;
  pointer-events: none;
  background-repeat: no-repeat;
  background-size: contain;
}
.journal {
  inset: 0;
  overflow: hidden;
  --s: calc(1s / var(--j-speed));
  font-family: 'Kaiti SC', STKaiti, KaiTi, serif;
  font-weight: bold;
  color: var(--j-ink);
}
.journal.serif {
  font-family: 'Songti SC', SimSun, serif;
}
.valley {
  inset: 0;
  background-image: var(--scene-subject);
  background-size: 100% 100% !important;
  opacity: var(--j-background);
  filter: brightness(var(--j-brightness)) saturate(var(--j-saturation));
}
[data-mode='wind'] .valley {
  transform: scale(1.12);
  transform-origin: 50% 80%;
}
.atlas {
  display: var(--j-show-map, block);
  top: calc(var(--j-mapY) * 100%);
  left: calc(var(--j-mapX) * 100%);
  width: calc(26% * var(--j-mapSize));
  aspect-ratio: 2;
  background-image: var(--market-skin-map);
  opacity: var(--j-mapOpacity);
}
.land {
  inset: 0;
  opacity: var(--scene-intensity);
}
[data-mode='ink'] .land,
[data-mode='ink'] .traveler {
  filter: grayscale(0.92);
}
.sunrise {
  display: var(--j-show-sun, block);
  left: 54%;
  top: 65%;
  width: 3.5%;
  aspect-ratio: 1;
  background: #fffae9;
  border-radius: 50%;
  box-shadow:
    0 0 3cqw 1cqw #ffc165,
    0 0 7cqw 3cqw #ffd491b8;
  animation: var(--j-motion-sun, j-glow) calc(6 * var(--s)) infinite alternate;
}
.cloud {
  display: var(--j-show-clouds, block);
  top: 29%;
  left: -10%;
  width: 85%;
  height: 24%;
  background-image: var(--market-skin-mist);
  background-size: 100% 100% !important;
  animation: var(--j-motion-clouds, j-drift) calc(36 * var(--s) / var(--j-cloudSpeed)) ease-in-out
    infinite alternate;
}
.cloud.near {
  top: 55%;
  left: 14%;
  height: 30%;
  animation-duration: calc(21 * var(--s) / var(--j-cloudSpeed));
  animation-direction: alternate-reverse;
}
[data-mode='wind'] .cloud,
[data-mode='mist'] .cloud {
  height: 41%;
}
.falls {
  display: var(--j-show-falls, block);
  left: 12%;
  top: 48%;
  width: 4%;
  height: 27%;
  background: var(--market-skin-falls) center/100% 100% !important;
  transform: rotate(-4deg);
  mask-image: linear-gradient(transparent, #000 8%, #000 82%, transparent);
}
.falls.far {
  left: 77%;
  top: 51%;
  height: 18%;
  width: 2%;
  transform: rotate(6deg);
}
.falls::before,
.falls::after {
  content: '';
  position: absolute;
}
.falls::before {
  inset: 6% 27% 22% 42%;
  background: repeating-linear-gradient(175deg, transparent, #fff 12%, transparent 25%);
  animation: var(--j-motion-falls, j-flow) calc(2 * var(--s)) linear infinite;
}
.falls::after {
  inset: 70% -60% 0;
  background: radial-gradient(ellipse, #fff, transparent 68%);
  animation: var(--j-motion-falls, j-glow) calc(3 * var(--s)) infinite alternate;
}
.hamlet {
  display: var(--j-show-village, block);
  left: -1%;
  bottom: 18%;
  width: 17%;
  aspect-ratio: 1;
  background-image: var(--scene-horizon);
  mask-image: radial-gradient(ellipse at 25% 54%, black 32%, transparent 74%);
}
.ripples {
  left: 32%;
  top: 78%;
  width: 42%;
  height: 9%;
  background: repeating-linear-gradient(178deg, transparent 0 5px, #fff9 6px, transparent 7px 11px);
  mask-image: radial-gradient(ellipse, black, transparent 68%);
  animation: j-glow calc(4 * var(--s)) infinite alternate;
}
.boat {
  left: 50%;
  bottom: 17%;
  width: 7%;
  aspect-ratio: 1.85;
}
.boat i {
  inset: 0;
  background-image: var(--scene-sun);
  animation: var(--j-motion-boat, j-bob) calc(3 * var(--s)) infinite alternate;
}
.pine {
  display: var(--j-show-pine, block);
  right: -1%;
  top: -7%;
  width: 37%;
  aspect-ratio: 1.66;
  background-image: var(--scene-right);
  transform-origin: right center;
  animation: var(--j-motion-pine, j-sway) calc(7 * var(--s)) ease-in-out infinite alternate;
}
.plum {
  display: var(--j-show-plum, block);
  left: -2%;
  bottom: 12%;
  width: 21%;
  aspect-ratio: 1.6;
  background-image: var(--scene-left);
}
.traveler {
  right: calc((var(--j-x) - 0.025) * 100%);
  bottom: calc(var(--j-y) * 100%);
  width: calc(min(34cqw, 46cqh) * var(--scene-scale));
  height: 90%;
  background-image: var(--scene-base);
  background-position: right bottom;
  opacity: var(--j-opacity);
}
.flock {
  top: 25%;
  left: 18%;
  width: 6%;
  animation: var(--j-motion-birds, j-flight) calc(52 * var(--s)) linear infinite;
}
.flock i {
  position: relative;
  display: inline-block;
  width: 1.4cqw;
  height: 0.55cqw;
  transform: rotate(-12deg);
}
.flock i:nth-child(2) {
  top: -1cqw;
  scale: 0.8;
}
.flock i:nth-child(3) {
  top: -0.6cqw;
  scale: 0.6;
}
.flock i::before,
.flock i::after {
  content: '';
  position: absolute;
  inset: 0 45% 0 0;
  border-top: 2px solid #423827;
  border-radius: 50%;
  transform: rotate(25deg);
}
.flock i::after {
  inset: 0 0 0 45%;
  transform: rotate(-25deg);
}
.petals,
.rain {
  top: -3%;
  width: 0.7cqw;
  height: 0.44cqw;
  border-radius: 80% 5%;
  background: var(--j-petal);
  animation: j-fall calc(var(--duration) / var(--j-speed) / var(--j-fallSpeed)) linear infinite;
}
[data-season='autumn'] .petals:nth-child(even) {
  background: #b55320;
  border-radius: 0 80%;
  width: 1cqw;
}
.rain {
  background: #fff9;
  width: 1px;
  height: 3cqh;
  animation-name: j-rain;
}
.inscription,
.poem {
  opacity: var(--j-inkOpacity);
  text-shadow:
    0 0 5px #ffefda,
    0 0 9px #fff4df;
}
.inscription {
  top: calc(var(--j-textY) * 100%);
  left: calc(var(--j-textX) * 100%);
  display: flex;
  align-items: center;
  gap: 1cqw;
  line-height: 1.08;
  transform: rotate(-2deg);
  font-size: calc(5.6cqw * var(--j-size));
}
.inscription b {
  display: var(--j-show-title, block);
  max-width: 29cqw;
}
.inscription span {
  display: var(--j-show-seal, block);
  writing-mode: vertical-rl;
  font-size: 0.34em;
  background: #a62c22;
  color: #fff5dc;
  border-radius: 20% 13% 19% 15%;
  padding: 0.22em 0.12em;
  text-shadow: none;
  box-shadow: inset 0 0 0.18em #f8bba0;
}
.inscription strong {
  display: var(--j-show-motto, block);
  font-size: 0.45em;
  margin-left: 2cqw;
  max-width: 42cqw;
  overflow-wrap: anywhere;
}
.inscription strong::after {
  content: '';
  display: block;
  background: #a62c22;
  height: 0.21em;
  clip-path: polygon(0 66%, 9% 30%, 50% 42%, 35% 20%, 94% 0, 100% 50%, 64% 53%, 3% 100%);
}
.poem {
  display: var(--j-show-verse, block);
  right: calc(var(--j-verseX) * 100%);
  top: calc(var(--j-verseY) * 100%);
  font-size: calc(1.8cqw * var(--j-size));
  line-height: 1.36;
  white-space: pre-line;
  max-width: 20cqw;
  overflow-wrap: anywhere;
}
.poem.changed {
  animation: var(--j-motion-wash, j-wash) 1.3s ease-out;
}
.vertical {
  writing-mode: vertical-rl;
  max-height: 28cqh;
}
.poem small {
  display: var(--j-show-author, block);
  font-size: 0.62em;
  color: #892e1a;
}
@container (width < 900px) {
  .traveler {
    max-width: 29%;
  }
  .poem {
    font-size: calc(1.65cqw * var(--j-size));
  }
}
.still *,
.still *::before,
.still *::after {
  animation: none !important;
}
.paused *,
.paused *::before,
.paused *::after,
.paused :deep(.xmas-flake) {
  animation-play-state: paused !important;
}
</style>
<!-- Keep keyframe names stable when referenced through CSS variable fallbacks. -->
<style>
@keyframes j-fall {
  to {
    transform: translate(4cqw, 110cqh) rotate(470deg);
  }
}
@keyframes j-rain {
  to {
    transform: translate(-8cqw, 110cqh);
  }
}
@keyframes j-flight {
  0%,
  39%,
  100% {
    opacity: 0;
  }
  8%,
  31% {
    opacity: 0.85;
  }
  40%,
  100% {
    transform: translate(48cqw, -9cqh);
  }
}
@keyframes j-glow {
  to {
    opacity: 0.55;
    transform: scale(0.93);
  }
}
@keyframes j-flow {
  to {
    transform: translateY(25%);
  }
}
@keyframes j-bob {
  to {
    transform: translateY(4%) rotate(1deg);
  }
}
@keyframes j-drift {
  to {
    transform: translateX(23%);
    opacity: 0.58;
  }
}
@keyframes j-sway {
  to {
    transform: skewY(0.7deg);
  }
}
@keyframes j-wash {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
}
</style>
