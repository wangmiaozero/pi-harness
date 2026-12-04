<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'
import type { GiftOccasion } from '@shared/workspace/celebration-gift'

defineProps<{ occasion: GiftOccasion; open: boolean; unboxing: boolean }>()

const id = useId().replace(/[^\w-]/g, '')
const url = (name: string) => `url(#${id}-${name})`
const sparkle = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`

type Star = readonly [x: number, y: number, r: number]
const STARS: Record<GiftOccasion, readonly Star[]> = {
  birthday: [
    [118, 132, 14], [212, 78, 3], [300, 186, 4], [420, 96, 3], [742, 84, 3], [860, 150, 16],
    [962, 92, 4], [1012, 226, 3], [92, 268, 3], [1044, 330, 10], [176, 392, 4], [948, 430, 3],
    [262, 520, 3], [884, 540, 4], [70, 470, 9], [1058, 508, 3]
  ],
  christmas: [
    [140, 90, 3], [260, 60, 2.5], [390, 120, 3], [470, 52, 2], [700, 70, 2.5], [820, 118, 3],
    [930, 86, 13], [1010, 170, 3], [60, 190, 2.5], [1080, 240, 2.5], [330, 210, 2], [790, 220, 2]
  ]
}

function tree(x: number, base: number, height: number) {
  const width = height * 0.62
  const tiers = [0, 1, 2].map((tier) => {
    const top = base - height + tier * height * 0.27
    return { top, bottom: top + height * 0.42, half: width * (0.28 + tier * 0.16) }
  })
  return {
    body: tiers
      .map(({ top, bottom, half }) => `M${x} ${top}L${x + half} ${bottom}L${x - half} ${bottom}Z`)
      .join(''),
    snow: tiers
      .map(({ top, bottom, half }) => {
        const y = top + (bottom - top) * 0.32
        const edge = half * 0.32
        return `M${x} ${top}L${x + edge} ${y}L${x + edge * 0.4} ${y - 3}L${x} ${y + 2}L${x - edge * 0.5} ${y - 2}L${x - edge} ${y}Z`
      })
      .join(''),
    trunk: { x: x - height * 0.04, y: base - height * 0.08, width: height * 0.08, height: height * 0.1 }
  }
}

const TREES = (
  [
    [64, 612, 170], [168, 626, 220], [268, 640, 130],
    [862, 640, 140], [968, 626, 230], [1066, 612, 170]
  ] as const
).map(([x, base, height]) => tree(x, base, height))

const SNOW = Array.from({ length: 18 }, (_, index) => ({
  x: ((index * 211) % 1100) + 11,
  r: 1.6 + (index % 3) * 0.8,
  duration: `${7 + (index % 5) * 1.3}s`,
  delay: `${-((index * 1.7) % 9)}s`
}))

const RISING = Array.from({ length: 9 }, (_, index) => ({
  x: 486 + index * 22 + ((index * 37) % 13),
  r: 5 + (index % 3) * 2.5,
  drift: `${((index % 3) - 1) * 26 + (index % 2 ? 8 : -8)}px`,
  delay: `${((index * 0.29) % 2.6).toFixed(2)}s`
}))

const root = ref<SVGSVGElement | null>(null)
const active = ref(true)
let observer: IntersectionObserver | undefined

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !root.value) return
  observer = new IntersectionObserver(([entry]) => {
    active.value = entry?.isIntersecting ?? true
  })
  observer.observe(root.value)
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <svg
    ref="root"
    class="gift-box-art"
    viewBox="0 0 1122 700"
    aria-hidden="true"
    focusable="false"
    data-testid="celebration-gift-art"
    :data-occasion="occasion"
    :data-open="open"
    :data-unboxing="unboxing"
    :data-active="active"
  >
    <defs>
      <radialGradient :id="`${id}-bg`" cx="0.5" cy="0.3" r="0.85">
        <stop offset="0" class="stop-bg-0" />
        <stop offset="0.55" class="stop-bg-1" />
        <stop offset="1" class="stop-bg-2" />
      </radialGradient>
      <radialGradient :id="`${id}-spot`" cx="0.5" cy="0" r="0.8">
        <stop offset="0" stop-color="#fff" stop-opacity="0.28" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="`${id}-haze`">
        <stop offset="0" class="stop-haze" stop-opacity="0.55" />
        <stop offset="1" class="stop-haze" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="`${id}-glow`">
        <stop offset="0" stop-color="#ffd27a" stop-opacity="0.6" />
        <stop offset="1" stop-color="#ffd27a" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="`${id}-front`" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#d32a3c" />
        <stop offset="1" stop-color="#a3192a" />
      </linearGradient>
      <linearGradient :id="`${id}-side`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#7e1322" />
        <stop offset="1" stop-color="#520a14" />
      </linearGradient>
      <linearGradient :id="`${id}-lid-front`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#e03546" />
        <stop offset="1" stop-color="#b01e2f" />
      </linearGradient>
      <linearGradient :id="`${id}-lid-top`" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" stop-color="#e9495a" />
        <stop offset="1" stop-color="#f26c78" />
      </linearGradient>
      <linearGradient :id="`${id}-lid-side`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8c1828" />
        <stop offset="1" stop-color="#62101d" />
      </linearGradient>
      <linearGradient :id="`${id}-ribbon`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fde6a6" />
        <stop offset="0.5" stop-color="#e3b65c" />
        <stop offset="1" stop-color="#b8873a" />
      </linearGradient>
      <linearGradient :id="`${id}-bow`" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#fff1c8" />
        <stop offset="0.45" stop-color="#ecc068" />
        <stop offset="1" stop-color="#b5822f" />
      </linearGradient>
      <linearGradient :id="`${id}-inside`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2c070d" />
        <stop offset="1" stop-color="#4a0d16" />
      </linearGradient>
      <linearGradient :id="`${id}-beam`" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stop-color="#ffe2a0" stop-opacity="0.85" />
        <stop offset="0.45" stop-color="#ffd27a" stop-opacity="0.3" />
        <stop offset="1" stop-color="#ffd27a" stop-opacity="0" />
      </linearGradient>
      <radialGradient :id="`${id}-flash`">
        <stop offset="0" stop-color="#fffbea" />
        <stop offset="0.3" stop-color="#ffdc8f" stop-opacity="0.55" />
        <stop offset="1" stop-color="#ffdc8f" stop-opacity="0" />
      </radialGradient>
      <linearGradient :id="`${id}-snow`" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3c6656" />
        <stop offset="1" stop-color="#183428" />
      </linearGradient>
    </defs>

    <rect width="1122" height="700" :fill="url('bg')" />
    <ellipse cx="561" cy="0" rx="300" ry="460" :fill="url('spot')" />
    <template v-if="occasion === 'birthday'">
      <ellipse cx="120" cy="600" rx="320" ry="190" :fill="url('haze')" />
      <ellipse cx="1010" cy="560" rx="300" ry="200" :fill="url('haze')" />
      <path class="gift-orbit" d="M140 300C300 170 820 160 990 280" />
      <path class="gift-orbit" d="M690 120C820 90 940 130 1010 190" />
    </template>
    <g class="gift-stars">
      <template v-for="([x, y, r], index) in STARS[occasion]" :key="index">
        <path
          v-if="r >= 8"
          class="gift-twinkle"
          :d="sparkle(x, y, r)"
          :style="{ '--twinkle-delay': `${((index * 0.37) % 2.8).toFixed(2)}s` }"
        />
        <circle
          v-else
          class="gift-twinkle"
          :cx="x"
          :cy="y"
          :r="r"
          :style="{ '--twinkle-delay': `${((index * 0.37) % 2.8).toFixed(2)}s` }"
        />
      </template>
    </g>
    <template v-if="occasion === 'christmas'">
      <g v-for="(item, index) in TREES" :key="index">
        <rect
          :x="item.trunk.x"
          :y="item.trunk.y"
          :width="item.trunk.width"
          :height="item.trunk.height"
          fill="#1a120c"
        />
        <path :d="item.body" fill="#0a2016" />
        <path :d="item.snow" fill="#dbe8e0" opacity="0.6" />
      </g>
      <path d="M0 606Q280 578 561 594T1122 588V700H0Z" :fill="url('snow')" />
    </template>
    <ellipse v-else cx="576" cy="640" rx="380" ry="60" fill="#e0a64a" opacity="0.12" />

    <ellipse class="gift-halo" cx="576" cy="470" rx="330" ry="240" :fill="url('glow')" />
    <ellipse cx="576" cy="624" rx="290" ry="34" :fill="url('glow')" />
    <ellipse cx="576" cy="622" rx="190" ry="12" fill="#000" opacity="0.35" />
    <path class="gift-beam" d="M412 376L748 366L910 0H246Z" :fill="url('beam')" />

    <g class="gift-drop">
      <g class="gift-box" data-testid="celebration-gift-box">
        <path d="M721 380L751 362V602L721 620Z" :fill="url('side')" />
        <rect x="401" y="380" width="320" height="240" :fill="url('front')" />
        <path d="M401 380H721L751 362H431Z" :fill="url('inside')" />
        <ellipse class="gift-opening-glow" cx="576" cy="371" rx="150" ry="14" :fill="url('glow')" />
        <rect x="541" y="380" width="40" height="240" :fill="url('ribbon')" />
        <rect x="401" y="380" width="320" height="10" fill="#000" opacity="0.18" />
        <g v-if="occasion === 'birthday'">
          <circle cx="561" cy="478" r="22" fill="#a3141f" stroke="#7a0c16" stroke-width="3" />
          <path :d="sparkle(561, 478, 11)" fill="#f6cf7d" />
        </g>

        <g class="gift-lid" data-testid="celebration-gift-lid">
          <g class="gift-lid-float">
            <path d="M735 336L765 318V370L735 388Z" :fill="url('lid-side')" />
            <path d="M387 336H735L765 318H417Z" :fill="url('lid-top')" />
            <rect x="387" y="336" width="348" height="52" rx="3" :fill="url('lid-front')" />
            <path d="M387 337H735" stroke="#fff" stroke-opacity="0.35" stroke-width="2" />
            <path d="M541 336H581L611 318H571Z" :fill="url('ribbon')" />
            <rect x="541" y="336" width="40" height="52" :fill="url('ribbon')" />
            <path d="M570 322L528 386L546 379L552 397L586 326Z" :fill="url('bow')" />
            <path d="M584 322L626 384L608 378L602 396L568 326Z" :fill="url('bow')" />
            <path
              d="M576 316C540 270 470 250 462 286C456 314 520 326 576 316Z"
              :fill="url('bow')"
              stroke="#a87528"
              stroke-width="2"
            />
            <path
              d="M576 316C612 270 682 250 690 286C696 314 632 326 576 316Z"
              :fill="url('bow')"
              stroke="#a87528"
              stroke-width="2"
            />
            <path d="M562 310C536 288 496 280 490 294C487 306 526 314 562 310Z" fill="#9a6a24" opacity="0.45" />
            <path d="M590 310C616 288 656 280 662 294C665 306 626 314 590 310Z" fill="#9a6a24" opacity="0.45" />
            <rect
              x="560"
              y="302"
              width="32"
              height="26"
              rx="9"
              :fill="url('ribbon')"
              stroke="#a87528"
              stroke-width="2"
            />
            <g v-if="occasion === 'christmas'">
              <path d="M574 318C556 300 528 302 516 312C532 314 548 324 574 320Z" fill="#2f7a3c" />
              <path d="M578 318C596 300 624 302 636 312C620 314 604 324 578 320Z" fill="#276b33" />
              <circle cx="568" cy="320" r="6" fill="#d8262e" />
              <circle cx="580" cy="322" r="6" fill="#c41f27" />
              <circle cx="574" cy="312" r="6" fill="#e13038" />
            </g>
          </g>
        </g>
      </g>
    </g>

    <path
      v-for="(item, index) in RISING"
      :key="index"
      class="gift-rise"
      :d="sparkle(item.x, 372, item.r)"
      :style="{ '--rise-x': item.drift, '--rise-delay': item.delay }"
    />
    <template v-if="occasion === 'christmas'">
      <circle
        v-for="(flake, index) in SNOW"
        :key="index"
        class="gift-snowflake"
        :cx="flake.x"
        cy="-10"
        :r="flake.r"
        :style="{ animationDuration: flake.duration, animationDelay: flake.delay }"
      />
    </template>
    <circle class="gift-flash" cx="576" cy="360" r="460" :fill="url('flash')" />
  </svg>
</template>

<style scoped>
.gift-box-art {
  --burst: var(--gift-burst-delay, 700ms);
  display: block;
  width: 100%;
  height: auto;
}

.gift-box-art[data-occasion='birthday'] {
  --bg-0: #3d2b86;
  --bg-1: #1f1650;
  --bg-2: #110b29;
  --haze: #7a2f7d;
  --star: #ffe2a3;
}

.gift-box-art[data-occasion='christmas'] {
  --bg-0: #1f5039;
  --bg-1: #0f2c20;
  --bg-2: #06160f;
  --haze: #2d6b4c;
  --star: #fff3cf;
}

.stop-bg-0 {
  stop-color: var(--bg-0);
}

.stop-bg-1 {
  stop-color: var(--bg-1);
}

.stop-bg-2 {
  stop-color: var(--bg-2);
}

.stop-haze {
  stop-color: var(--haze);
}

.gift-orbit {
  fill: none;
  stroke: #f4c96f;
  stroke-opacity: 0.4;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-dasharray: 1 12;
}

.gift-twinkle {
  fill: var(--star);
  transform-box: fill-box;
  transform-origin: center;
  animation: gift-twinkle 2.8s ease-in-out var(--twinkle-delay, 0s) infinite;
}

.gift-drop,
.gift-box,
.gift-lid,
.gift-lid-float,
.gift-rise,
.gift-flash {
  transform-box: fill-box;
}

.gift-drop {
  transform-origin: 50% 100%;
  animation: gift-drop 820ms cubic-bezier(0.3, 0.7, 0.3, 1) 120ms both;
}

.gift-box {
  transform-origin: 50% 100%;
}

.gift-box-art[data-open='false'] .gift-box {
  animation: gift-wiggle 3.6s ease-in-out 1.6s infinite;
}

.gift-box-art[data-unboxing='true'] .gift-box {
  animation: gift-shake var(--burst) ease-in both;
}

.gift-lid {
  transform-origin: 50% 100%;
}

.gift-box-art[data-open='true'] .gift-lid {
  transform: translate(-120px, -170px) rotate(-14deg);
}

.gift-box-art[data-unboxing='true'] .gift-lid {
  animation: gift-lid-off 900ms cubic-bezier(0.2, 0.9, 0.3, 1.15) var(--burst) both;
}

.gift-box-art[data-open='true'] .gift-lid-float {
  animation: gift-float 3.2s ease-in-out infinite;
}

.gift-box-art[data-unboxing='true'] .gift-lid-float {
  animation-delay: calc(var(--burst) + 900ms);
}

.gift-halo {
  opacity: 0.55;
}

.gift-box-art[data-open='false'] .gift-halo {
  animation: gift-halo 2.8s ease-in-out infinite;
}

.gift-beam,
.gift-opening-glow,
.gift-rise,
.gift-flash {
  opacity: 0;
}

.gift-box-art[data-open='true'] .gift-beam,
.gift-box-art[data-open='true'] .gift-opening-glow {
  opacity: 1;
}

.gift-box-art[data-unboxing='true'] .gift-beam,
.gift-box-art[data-unboxing='true'] .gift-opening-glow {
  animation: gift-fade-in 700ms ease-out var(--burst) both;
}

.gift-rise {
  fill: #ffe7a8;
  transform-origin: center;
}

.gift-box-art[data-open='true'] .gift-rise {
  animation: gift-rise 2.6s ease-out var(--rise-delay, 0s) infinite;
}

.gift-box-art[data-unboxing='true'] .gift-rise {
  animation-delay: calc(var(--burst) + var(--rise-delay, 0s));
}

.gift-flash {
  transform-origin: center;
  mix-blend-mode: screen;
}

.gift-box-art[data-unboxing='true'] .gift-flash {
  animation: gift-flash 1s ease-out calc(var(--burst) - 80ms) both;
}

.gift-snowflake {
  fill: #f2f7f4;
  opacity: 0.8;
  animation: gift-snow linear infinite;
}

.gift-box-art[data-active='false'] * {
  animation-play-state: paused;
}

@keyframes gift-twinkle {
  0%,
  100% {
    opacity: 0.3;
    transform: scale(0.7);
  }

  50% {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes gift-drop {
  0% {
    opacity: 0;
    transform: translateY(-140px);
  }

  55% {
    opacity: 1;
    transform: translateY(0) scale(1.06, 0.92);
  }

  72% {
    transform: translateY(-14px) scale(0.98, 1.03);
  }

  86% {
    transform: translateY(0) scale(1.02, 0.98);
  }

  100% {
    transform: none;
  }
}

@keyframes gift-wiggle {
  0%,
  72%,
  92%,
  100% {
    transform: none;
  }

  76% {
    transform: rotate(-2.5deg);
  }

  80% {
    transform: rotate(2.5deg);
  }

  84% {
    transform: rotate(-1.6deg);
  }

  88% {
    transform: rotate(1deg);
  }
}

@keyframes gift-shake {
  0%,
  100% {
    transform: none;
  }

  14% {
    transform: translateY(-2px) rotate(-3deg);
  }

  28% {
    transform: translateY(-3px) rotate(3.5deg);
  }

  42% {
    transform: translateY(-6px) rotate(-4deg);
  }

  56% {
    transform: translateY(-7px) rotate(4deg);
  }

  70% {
    transform: translateY(-10px) rotate(-3deg) scale(1.02);
  }

  84% {
    transform: translateY(-4px) rotate(2deg) scale(1.04, 0.97);
  }
}

@keyframes gift-lid-off {
  0% {
    transform: none;
  }

  30% {
    transform: translate(-20px, -120px) rotate(-4deg);
  }

  100% {
    transform: translate(-120px, -170px) rotate(-14deg);
  }
}

@keyframes gift-float {
  0%,
  100% {
    transform: none;
  }

  50% {
    transform: translateY(-8px);
  }
}

@keyframes gift-halo {
  0%,
  100% {
    opacity: 0.35;
  }

  50% {
    opacity: 0.75;
  }
}

@keyframes gift-fade-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes gift-rise {
  0% {
    opacity: 0;
    transform: translate(0, 0) scale(0.4);
  }

  20% {
    opacity: 1;
  }

  100% {
    opacity: 0;
    transform: translate(var(--rise-x, 0), -200px) scale(1);
  }
}

@keyframes gift-flash {
  0% {
    opacity: 0;
    transform: scale(0.4);
  }

  22% {
    opacity: 1;
  }

  100% {
    opacity: 0;
    transform: scale(1.3);
  }
}

@keyframes gift-snow {
  from {
    transform: translate(0, 0);
  }

  to {
    transform: translate(24px, 720px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .gift-box-art * {
    animation: none !important;
  }
}
</style>
