<script setup lang="ts">
import { computed, inject } from 'vue'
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
  visible: boolean
  preview: boolean
}>()
const p = computed(() => panoramaOptions(props.packId, props.preset, props.config))
const motion = inject(panoramaMotion, null)
</script>
<template>
  <div
    class="poster"
    :data-time="preset"
    :class="{
      clear: p.hidden.includes('skyline') && ['sunset', 'quiet'].includes(preset),
      still: preview || !motion?.enabled,
      paused: !motion?.focused
    }"
    :style="{ ...panoramaStyle(p), '--tube': p.neonColor, '--outline': p.stroke }"
  >
    <div class="plate">
      <div class="sky"></div>
      <div class="water"></div>
      <div class="city"></div>
    </div>
    <div class="sun"><i /></div>
    <div class="clouds"></div>
    <div class="boat"></div>
    <div class="air"><i /></div>
    <svg class="birds" viewBox="0 0 100 36" fill="none" stroke="#361631" stroke-width="2">
      <path d="M2 9q11 -6 18 6Q25 4 36 4M42 25q7 -6 14 2q6 -10 14 -8M74 8q5 -3 10 2q4 -6 10 -5" />
    </svg>
    <div class="palms"></div>
    <div class="palms distant"></div>
    <div class="hotel">
      <strong>{{ p.sign }}</strong>
    </div>
    <div v-if="visible" class="cast">
      <div class="right"></div>
      <div class="left"></div>
    </div>
    <div v-if="!p.hidden.includes('coupe')" class="coupe"><i /><b /><em /></div>
    <div v-if="preset === 'rain'" class="rain"></div>
    <div class="caption">
      <b>{{ p.title }}</b><span>{{ p.subtitle }}</span>
    </div>
    <div class="stars">☆ ☆ ☆ ☆ ☆</div>
    <svg class="map" viewBox="0 0 100 100">
      <rect width="100" height="100" fill="#239dcc" />
      <path fill="#492057" d="M0 0H60L43 44L80 100H0" />
      <path
        stroke="#ce92ce"
        stroke-width="3"
        fill="none"
        d="M0 14H54M0 31H48M18 0V100M34 0V55L65 100M0 57H52L100 43M0 80H53"
      />
      <circle cx="34" cy="31" r="6" fill="#ff319d" />
    </svg>
    <i
      v-for="n in p.values.count"
      :key="n"
      class="spark"
      :style="{
        left: ((n * 37) % 100) + '%',
        top: ((n * 29) % 95) + '%',
        animationDelay: -n + 's'
      }"
    ></i>
  </div>
</template>
<style scoped>
.poster,
.poster * {
  position: absolute;
  pointer-events: none;
}
.poster,
.sky {
  inset: 0;
}
.poster {
  --view: var(--scene-subject);
  --sec: calc(1s / var(--pan-speed));
  --unit: min(1cqw, 1.42cqh);
  overflow: hidden;
}
.plate {
  inset: 0;
  opacity: var(--pan-backdropOpacity);
}
.poster.clear {
  --view: var(--market-skin-openwater);
}
.clear .city {
  display: none;
}
.sky {
  background: var(--view) center/100% 100%;
  filter: var(--pan-filter, none);
}
.sun {
  display: var(--pan-show-sun, block);
  left: calc(57% + 100% * var(--pan-sunX));
  top: calc(69% + 100% * var(--pan-sunY));
  width: calc(9cqh * var(--pan-sun));
  aspect-ratio: 1;
  translate: -50% -50%;
  border-radius: 100%;
  background: linear-gradient(#fffedf, #ffde71);
  filter: brightness(var(--pan-sunLight));
  box-shadow: 0 0 4cqw #ffbb33;
}
.sun i {
  display: var(--pan-show-glow, block);
  inset: -150%;
  background: radial-gradient(#ffb73855, transparent 70%);
  box-shadow: 6cqw -5cqw 2cqw -7cqw #ff8db577;
  border-radius: 50%;
}
.clouds {
  display: var(--pan-show-clouds, block);
  height: 5%;
  width: 40%;
  top: 66%;
  left: 27%;
  background:
    radial-gradient(ellipse 50% 8%, #ff9265bb, transparent),
    radial-gradient(ellipse 35% 10% at 64% 70%, #ffbc7ac9, transparent);
  animation: var(--pan-motion-clouds, drift) calc(37 * var(--sec)) ease-in-out infinite alternate;
}
.water {
  inset: 77% 0 0;
  background: var(--view) center bottom/100% 435%;
  mask: repeating-linear-gradient(174deg, #0008 0, transparent 3px, #0005 7px);
  animation: var(--pan-motion-water, ripple) calc(3 * var(--sec)) infinite alternate ease-in-out;
}
.city {
  inset: 72% 0 22%;
  background: radial-gradient(#fff4aa 1px, transparent 2px) 0 0/41px 13px;
  mask: linear-gradient(90deg, #000, transparent 35%, transparent 70%, #000);
  opacity: 0.64;
  animation: var(--pan-motion-shimmer, shine) calc(4 * var(--sec)) infinite alternate;
}
.boat {
  display: var(--pan-show-boat, block);
  width: 12%;
  aspect-ratio: 2.2;
  top: 73%;
  left: 4%;
  background: var(--market-skin-boat) center/contain no-repeat;
  animation: var(--pan-motion-boat, sail) calc(92 * var(--sec)) linear infinite;
}
[data-time='beach'] .boat {
  top: 61%;
}
.air {
  display: var(--pan-show-air, block);
  width: 13%;
  aspect-ratio: 2.43;
  top: 5%;
  left: 64%;
  background: var(--market-skin-air) center/contain no-repeat;
  animation: var(--pan-motion-air, fly) calc(65 * var(--sec)) linear infinite;
}
.air i {
  left: 2%;
  top: 27%;
  width: 75%;
  height: 4%;
  border-radius: 50%;
  background: #28143670;
  animation: var(--pan-motion-air, rotor) calc(0.45 * var(--sec)) ease infinite alternate;
}
.birds {
  display: var(--pan-show-birds, block);
  width: 7%;
  top: 27%;
  left: 30%;
  animation: var(--pan-motion-birds, fly) calc(85 * var(--sec)) infinite linear;
}
.palms {
  display: var(--pan-show-palms, block);
  width: 55%;
  aspect-ratio: 1;
  left: -28%;
  top: -21%;
  mask-image: linear-gradient(black 43%, transparent 64%);
  background: var(--market-skin-palms) center/contain no-repeat;
  transform-origin: bottom;
  animation: var(--pan-motion-palms, breeze) calc(8 * var(--sec) / var(--pan-wind)) infinite
    alternate ease-in-out;
}
.distant {
  left: 76%;
  width: 28%;
  top: -3%;
  mask-image: linear-gradient(black 60%, transparent 100%);
  scale: -1 1;
  animation-delay: -5s;
}
.hotel {
  display: var(--pan-show-hotel, block);
  right: -3%;
  top: 11%;
  width: 34%;
  height: 65%;
  background: var(--market-skin-hotel) center/100% 100% no-repeat;
}
.hotel::before {
  content: '';
  position: absolute;
  inset: 0;
  background: inherit;
  mix-blend-mode: screen;
  opacity: 0.22;
  mask: linear-gradient(90deg, transparent, black);
  animation: var(--pan-motion-sign, facade) calc(6 * var(--sec)) infinite alternate;
}
@keyframes facade {
  to {
    opacity: 0.04;
  }
}
.hotel strong,
.caption span {
  font:
    italic 3cqw/0.97 'SignPainter',
    'Brush Script MT',
    'Segoe Script',
    cursive;
  color: white;
  text-shadow:
    0 0 2px var(--tube),
    0 0 calc(1cqw * var(--pan-halo)) var(--tube),
    0 0 0.35cqw var(--tube);
  filter: brightness(var(--pan-neon));
  animation: var(--pan-motion-sign, shine) calc(4 * var(--sec)) infinite alternate ease-in-out;
}
.hotel strong {
  display: var(--pan-show-sign, block);
  width: 34%;
  top: 5%;
  right: 9%;
  rotate: -26deg;
  text-align: center;
  font-size: 2.5cqw;
  overflow-wrap: anywhere;
  background: #571044aa;
  border-radius: 30%;
}
.cast {
  bottom: 11%;
  right: -1%;
  width: calc(33 * var(--unit));
  aspect-ratio: 0.82;
  transform-origin: bottom right;
  scale: calc(var(--scene-scale) * 1.05);
  translate: calc(100cqw * var(--pan-castX)) calc(100cqh * var(--pan-castY));
  opacity: var(--pan-castOpacity);
  filter: brightness(var(--pan-castLight));
}
.right {
  display: var(--pan-show-right, block);
  inset: 0 -6% 0 auto;
  width: 78%;
  background: var(--market-skin-right) right bottom/contain no-repeat;
}
.left {
  display: var(--pan-show-left, block);
  inset: 9% auto 0 2%;
  width: 51%;
  background: var(--market-skin-left) left bottom/contain no-repeat;
}
.coupe {
  display: var(--pan-show-coupe, block);
  right: -16%;
  bottom: -7%;
  width: calc(49 * var(--unit));
  aspect-ratio: 2;
  scale: var(--pan-coupe);
  translate: calc(100cqw * var(--pan-carX)) calc(100cqh * var(--pan-carY));
}
.coupe i {
  inset: 0;
  background: var(--market-skin-coupe) center/contain no-repeat;
  filter: hue-rotate(calc(var(--pan-paint) * 100deg));
}
.coupe b,
.coupe em {
  display: var(--pan-show-lights, block);
  inset: 0;
  background:
    radial-gradient(circle at 7% 55%, #ffffdf 0.6%, #ffad35aa 3%, transparent 7%),
    radial-gradient(circle at 12% 55%, #ffffdf 0.6%, #ffad35aa 3%, transparent 7%),
    radial-gradient(circle at 46% 57%, #ffffdf 0.6%, #ffad35aa 3%, transparent 7%),
    radial-gradient(circle at 51% 57%, #ffffdf 0.6%, #ffad35aa 3%, transparent 7%);
  opacity: var(--pan-lights);
  filter: brightness(var(--pan-lights));
  animation: var(--pan-motion-lights, headlight) calc(3 * var(--sec)) infinite alternate;
}
.coupe em {
  display: var(--pan-show-reflection, block);
  inset: 32% 46% 54% 15%;
  background: linear-gradient(165deg, transparent 32%, #ff42bb88, transparent 70%);
  mask: none;
  filter: none;
  animation-name: var(--pan-motion-lights, shine);
}
.caption {
  top: calc(1.6% + var(--pan-y) * 100%);
  left: calc(5% + var(--pan-x) * 100%);
  display: flex;
  align-items: center;
  gap: 1.4cqw;
  scale: var(--pan-size);
  transform-origin: left top;
  opacity: var(--pan-opacity);
}
.caption b,
.caption span {
  position: relative;
  max-width: 26cqw;
  overflow-wrap: anywhere;
}
.caption b {
  display: var(--pan-show-title, block);
  width: 10cqw;
  font:
    1000 4.4cqw/0.83 Impact,
    'Arial Black',
    sans-serif;
  letter-spacing: -0.18cqw;
  color: var(--pan-ink);
  -webkit-text-stroke: 0.6cqw var(--outline);
  paint-order: stroke fill;
  text-shadow: 0.15cqw 0.35cqw var(--outline);
}
.caption span {
  display: var(--pan-show-subtitle, block);
  rotate: -9deg;
  border-bottom: 0.14cqw solid white;
}
.map,
.stars {
  left: calc(var(--pan-mapX) * 100%);
  bottom: calc(var(--pan-mapY) * 100%);
  scale: var(--pan-mapSize);
  transform-origin: bottom left;
  opacity: calc(var(--scene-intensity) * var(--pan-mapOpacity));
}
.map {
  display: var(--pan-show-map, block);
  width: 10%;
  border-radius: 50%;
  border: 2px solid white;
}
.stars {
  display: var(--pan-show-stars, block);
  bottom: calc(17% + var(--pan-mapY) * 100%);
  color: #ffeb99;
  font-size: 2cqw;
}
.spark {
  background: #fffcb7;
  border-radius: 50%;
  width: calc(3px * var(--pan-petalsSize));
  aspect-ratio: 1;
  box-shadow: 0 0 7px gold;
  opacity: calc(var(--scene-intensity) * var(--pan-petalsOpacity));
  animation: var(--pan-motion-petals, float) calc(11 * var(--sec) / var(--pan-wind)) infinite
    ease-in-out;
}
.rain {
  inset: -10%;
  background: repeating-linear-gradient(
    104deg,
    transparent 0 16px,
    #ffedff35 17px,
    transparent 18px 45px
  );
  mask: repeating-linear-gradient(#000, transparent 28px);
  animation: var(--pan-motion-rain, drop) calc(0.85 * var(--sec)) linear infinite;
}
.poster :is(.palms, .hotel, .boat, .air, .birds, .clouds) {
  opacity: var(--scene-intensity);
}
.poster:not(:has(.coupe)) .cast {
  bottom: 0;
}
.city,
.water {
  filter: var(--pan-filter, none);
}
.poster.still * {
  animation: none;
}
.poster.paused * {
  animation-play-state: paused;
}
@keyframes drop {
  to {
    transform: translate(-11.25px, 45px);
  }
}
@keyframes float {
  0%,
  100% {
    opacity: 0;
  }
  75% {
    transform: translate(calc(var(--pan-windX) * 14cqw), -12cqh);
  }
}
@keyframes ripple {
  to {
    transform: translate(3px, 2px) scale(1.01);
    opacity: 0.52;
  }
}
@keyframes drift {
  to {
    transform: translateX(22cqw);
  }
}
@keyframes breeze {
  to {
    transform: skewX(1.8deg);
  }
}
@keyframes headlight {
  to {
    opacity: calc(0.75 * var(--pan-lights));
  }
}
@keyframes shine {
  to {
    opacity: 0.65;
  }
}
@keyframes sail {
  0% {
    transform: translateX(0);
  }
  86% {
    transform: translate(99cqw, -0.5cqh);
    opacity: 1;
  }
  87%,
  88% {
    opacity: 0;
  }
  88% {
    transform: translateX(-17cqw);
  }
}
@keyframes fly {
  0% {
    transform: translate(0);
  }
  64% {
    transform: translate(-78cqw, 4cqh);
    opacity: 1;
  }
  65%,
  66% {
    opacity: 0;
  }
  66% {
    transform: translate(80cqw, -1cqh);
  }
}
@keyframes rotor {
  to {
    transform: scaleX(0.68) rotate(5deg);
  }
}
</style>
