<script setup lang="ts">
import { computed, inject } from 'vue'
import { panoramaMotion } from '@renderer/utils/panorama'
import { muralStyle, type MuralOptions } from '@renderer/utils/mural'

const props = defineProps<{
  options: MuralOptions
  texture: boolean
  visible: boolean
  preview: boolean
}>()
const motion = inject(panoramaMotion, null)
const s = computed(() => props.options.switches)
const v = computed(() => props.options.values)
const style = computed(() => muralStyle(props.options, props.texture, props.visible))
const still = computed(
  () => props.preview || !motion?.value.enabled || s.value.static || s.value.focus
)
const caption = computed(() => props.options.quote?.text ?? props.options.caption)
</script>
<template>
  <div
    class="mural"
    :style="style"
    :class="{
      still,
      paused: !motion?.focused,
      quiet: s.reduce,
      focus: s.focus,
      night: s.night,
      preview
    }"
    aria-hidden="true"
  >
    <div class="art"></div>
    <div v-if="v.tint" class="wash"></div>
    <div v-if="!s.focus" class="panels">
      <div v-if="s.sun" class="solar" :class="{ halo: s.halo }">
        <i v-if="s.rays" />
      </div>
      <template v-if="s.clouds"> <i class="cloud near" /><i class="cloud far" /> </template>
      <div v-if="s.monument" class="monument" :class="[options.finish, { shade: !s.sunlit }]" />
      <div v-if="s.wind" class="power">
        <i v-for="n in 3" :key="n"><b :class="{ stop: !s.rotate }"></b></i>
      </div>
      <div v-if="s.lights" class="lights"></div>
      <template v-if="s.airship">
        <div
          v-for="n in v.airCount"
          :key="n"
          class="airship"
          :class="['air-' + n, { stop: !s.flight }]"
        />
      </template>
      <div v-if="s.ship" class="ship" />
      <div v-if="s.train" class="viaduct">
        <span v-for="n in 5" :key="n" class="pier" :style="{ left: n * 21 - 12 + '%' }" />
        <div class="track">
          <div class="train" :class="{ stop: !s.travel, lit: s.windows }"></div>
        </div>
      </div>
      <div v-if="s.reflection" class="reflection"></div>
      <div v-if="s.fountain" class="fountain">
        <i
          v-for="n in 9"
          :key="n"
          :style="{
            '--jet': n - 5,
            '--height': 1 - Math.abs(n - 5) * 0.15,
            animationDelay: -n * 0.65 + 's'
          }"
        />
      </div>
      <div v-if="s.robot" class="robot"></div>
      <div v-if="s.birds" class="flock">
        <div
          v-for="n in v.flock"
          :key="n"
          class="bird"
          :style="{ '--index': n, top: ((n * 41) % 65) + '%', width: 2 + (n % 3) * 0.55 + 'cqw' }"
        >
          <i /><b />
        </div>
      </div>
      <div v-if="visible && s.right" class="cast" :class="options.cast" />
      <div v-if="s.plum" class="plum"></div>
      <div v-if="s.wheat" class="wheat" :class="{ stop: !s.breeze }"></div>
      <template v-if="s.flowers">
        <div class="flowers" :class="{ stop: !s.sway }"></div>
        <div class="flowers second" :class="{ stop: !s.sway }"></div>
      </template>
      <template v-if="!s.reduce && !still && (s.dust || s.petals)">
        <i
          v-for="n in v.density"
          :key="n"
          class="speck"
          :class="{ petal: s.petals && (!s.dust || n % 3 === 0) }"
          :style="{
            left: ((n * 41) % 97) + '%',
            top: ((n * 31) % 84) + 12 + '%',
            animationDelay: -n * 3.87 + 's',
            animationDuration: 'calc(var(--beat) * ' + (13 + (n % 7)) + ')'
          }"
        />
      </template>
    </div>
    <div v-if="s.flag" class="flag" :class="{ stop: !s.flutter }"><i /><b /></div>
    <div class="veil"></div>
    <div v-if="texture" class="grain"></div>
    <div class="title" :class="{ 'ink-shadow': s.shadow, 'ink-outline': s.outline }">
      <div class="headline">
        <i v-if="s.crest" class="crest" />
        <strong v-if="s.heading">{{ options.title }}</strong>
      </div>
      <div v-if="s.subheading" class="subtitle">{{ options.subtitle }}</div>
    </div>
    <div
      v-if="s.ribbon"
      class="ribbon"
      :class="{ stop: !s.undulate, cited: s.source && options.quote?.source }"
    >
      <div v-if="s.inscription" class="inscription">
        <span>{{ caption }}</span>
        <small v-if="s.source && options.quote?.source">——{{ options.quote.source }}</small>
      </div>
    </div>
  </div>
</template>
<style scoped>
.mural {
  --beat: calc(1s / var(--m-speed));
  --unit: min(1cqw, 1.44cqh);
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  background: #fff2dc;
}
.mural * {
  pointer-events: none;
}
.art,
.panels,
.wash,
.veil,
.grain,
.panels > *,
.flag,
.flag > *,
.ribbon,
.title {
  position: absolute;
  background-repeat: no-repeat;
  background-size: 100% 100%;
}
.art,
.panels,
.wash,
.veil,
.grain {
  inset: 0;
}
.art {
  background-image: var(--scene-subject);
  filter: var(--m-filter);
  opacity: var(--scene-intensity);
}
.panels {
  opacity: var(--m-strength);
}
.wash {
  background: var(--m-wash);
  opacity: calc(abs(var(--m-tint)) * 0.34);
}
.veil {
  background: #fff0d6;
  opacity: var(--m-mask);
}
.grain {
  background: var(--scene-texture) repeat center/420px;
  opacity: calc(var(--m-grain) * 0.13);
  mix-blend-mode: multiply;
}
.night {
  background: #131e36;
}
.night .veil {
  background: #11203c;
  opacity: max(0.13, var(--m-mask));
}
.focus .art {
  opacity: calc(0.36 * var(--scene-intensity));
}
.solar {
  top: 17.3%;
  left: 8%;
  width: calc(6 * var(--unit));
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, #fffef1 25%, #fff6be 65%, #ffc345);
}
.solar.halo {
  box-shadow:
    0 0 3cqw 1cqw #fff4aa,
    0 0 10cqw 6cqw #ffb74480;
}
.solar i {
  position: absolute;
  inset: -350%;
  border-radius: 50%;
  background: repeating-conic-gradient(#fff3b67a 0 3deg, transparent 7deg 18deg);
  mask-image: radial-gradient(#000, transparent 65%);
  animation: sunlight calc(12 * var(--beat)) ease-in-out infinite alternate;
}
.cloud {
  background-image: var(--market-skin-cloud);
  aspect-ratio: 3.4;
  opacity: 0.8;
  animation: drift calc(92 * var(--beat)) ease-in-out infinite alternate;
}
.near {
  top: 19%;
  left: 7%;
  width: 22%;
}
.far {
  top: 7%;
  left: 38%;
  width: 20%;
  opacity: 0.52;
  animation-duration: calc(143 * var(--beat));
  animation-delay: calc(-55 * var(--beat));
}
.monument {
  width: calc(var(--unit) * 23 * var(--m-scale));
  aspect-ratio: 1.5;
  right: calc(-1% - 100% * var(--m-x));
  top: calc(1% + 100% * var(--m-y));
  background-image: var(--market-skin-stone);
  opacity: var(--m-opacity);
  mask-image: linear-gradient(166deg, #000 66%, transparent 83%);
  filter: var(--finish, sepia(0.1)) brightness(var(--light, 1.07));
}
.granite {
  --finish: grayscale(0.85);
}
.bronze {
  --finish: sepia(0.55) saturate(1.36) contrast(1.24) brightness(0.72);
}
.shade {
  --light: 0.8;
}
.power {
  left: 67%;
  top: 20%;
  width: 12%;
  height: 15%;
}
.power i {
  position: absolute;
  left: 50%;
  top: 27%;
  width: 2%;
  height: 68%;
  background: linear-gradient(90deg, #fffce7 40%, #808b96);
  transform-origin: bottom;
}
.power i:first-child {
  left: 19%;
  scale: 0.68;
}
.power i:last-child {
  left: 84%;
  scale: 0.84;
}
.power b {
  position: absolute;
  width: 2700%;
  left: 50%;
  translate: -50% -50%;
  aspect-ratio: 1;
  animation: spin calc(var(--beat) * 16 / var(--m-rotation)) linear infinite;
  background: #fffcf4;
  clip-path: polygon(48% 50%, 45% 34%, 50% 0, 53% 48%, 70% 55%, 96% 76%, 50% 53%, 36% 66%, 5% 76%);
  filter: drop-shadow(1px 1px #42526f);
}
.power i:nth-child(2) b {
  animation-delay: -4s;
}
.airship {
  background-image: var(--market-skin-airship);
  width: calc(15 * var(--unit));
  aspect-ratio: 4.25;
  left: 61%;
  top: calc(2% + 100% * var(--m-altitude));
  rotate: -14deg;
  animation: cruise calc(var(--beat) * 65 / var(--m-airSpeed)) ease-in-out infinite alternate;
}
.air-2 {
  left: 51%;
  width: calc(8 * var(--unit));
  top: calc(10% + 100% * var(--m-altitude));
  opacity: 0.88;
  animation-duration: calc(var(--beat) * 87 / var(--m-airSpeed));
}
.air-3 {
  left: 38%;
  width: calc(5 * var(--unit));
  top: calc(5% + 100% * var(--m-altitude));
  opacity: 0.8;
}
.ship {
  left: 54%;
  top: 21%;
  width: 8%;
  aspect-ratio: 1;
  background-image: var(--market-skin-ship);
  animation: launch calc(60 * var(--beat)) ease-in-out infinite alternate;
}
.lights {
  inset: 35% 1% 38% 62%;
  background:
    radial-gradient(circle, #fff9c5 0 5%, transparent 12%) 0 0/4.1cqw 2cqw,
    radial-gradient(circle, #ffcd6a 2%, transparent 12%) 3cqw 0.85cqw/3cqw 2cqw;
  mask-image: linear-gradient(transparent, black, transparent);
  animation: gleam calc(5 * var(--beat)) ease-in-out infinite alternate;
}
/* Track, deck and cars share one projection and a clipped, horizontal coordinate system. */
.viaduct {
  right: -2%;
  top: 30%;
  width: 38%;
  height: 2.1%;
  transform: skewY(-17deg);
  transform-origin: right;
  background: linear-gradient(
    #453c34 8%,
    #fff9df 10% 28%,
    #d4ac80 31%,
    #f6e1b8 68%,
    #917057 70%,
    #6c5544
  );
  box-shadow: 0 0.24cqw 0.45cqw #52281060;
}
.track {
  position: absolute;
  bottom: 93%;
  width: 100%;
  height: 350%;
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 18%);
}
.pier {
  position: absolute;
  top: 95%;
  width: 10%;
  height: calc(12 * var(--unit));
  background: linear-gradient(90deg, #c49976, #ffedc5 25% 49%, #9d785c 50%, #e0b58c 70%, #826048);
  clip-path: polygon(0 0, 100% 0, 70% 16%, 65% 100%, 29% 100%, 27% 17%);
  mask-image: linear-gradient(black 55%, transparent);
}
.train {
  position: absolute;
  right: 2%;
  bottom: -2%;
  width: 75%;
  height: min(3.1cqw, 90%);
  background: var(--market-skin-train) center/100% 100% no-repeat;
  animation: rail calc(var(--beat) * var(--m-period)) linear(0, 1 var(--m-end), 1)
    calc(var(--beat) * var(--m-pass) * -0.45) infinite;
}
.train.lit::after {
  content: '';
  position: absolute;
  inset: 36% 13% 37%;
  background: repeating-linear-gradient(90deg, #ffd18877 0 2.1%, transparent 2.1% 2.5%);
  mix-blend-mode: screen;
}
.fountain {
  left: 54%;
  top: 67%;
  width: 12%;
  height: 9%;
  translate: -50% -100%;
}
.fountain i {
  position: absolute;
  bottom: 0;
  left: calc(50% + 8% * var(--jet));
  width: 4%;
  height: calc(100% * var(--height));
  background: linear-gradient(90deg, transparent, #fffbea, transparent);
  transform-origin: bottom;
  rotate: calc(3deg * var(--jet));
  border-radius: 50%;
  animation: spray calc(1.9 * var(--beat)) ease-in-out infinite alternate;
}
.reflection {
  left: 28%;
  bottom: 16%;
  width: 42%;
  height: 10%;
  background: repeating-linear-gradient(176deg, transparent 0 4px, #fffac5aa 5px, transparent 7px);
  mask-image: radial-gradient(ellipse, #000, transparent 68%);
  animation: ripple calc(7 * var(--beat)) ease-in-out infinite alternate;
}
.robot {
  bottom: 10%;
  right: 5%;
  width: calc(13 * var(--unit));
  aspect-ratio: 1;
  background-image: var(--market-skin-robot);
}
.flock {
  inset: 7% 22% auto 42%;
  height: 12%;
  animation: glide calc(51 * var(--beat) / var(--m-birdSpeed)) linear infinite;
}
.bird {
  position: absolute;
  left: calc(12% * var(--index));
  aspect-ratio: 1;
}
.bird > * {
  position: absolute;
  inset: 0;
  background: var(--market-skin-dove) center/contain no-repeat;
  clip-path: inset(54% 0 0);
}
.bird b {
  clip-path: inset(0 0 45%);
  transform-origin: 50% 55%;
  animation: beat calc(0.8 * var(--beat) / var(--m-birdSpeed)) ease-in-out infinite alternate;
  animation-delay: calc(-0.34s * var(--index));
}
.cast {
  bottom: 1%;
  right: 0;
  width: calc(37 * var(--unit) * var(--scene-scale));
  aspect-ratio: 1;
  translate: calc(100cqw * var(--m-castX)) calc(100cqh * var(--m-castY));
  background-image: var(--market-skin-group);
  mask-image: linear-gradient(#000 91%, transparent);
}
.cast.horizon {
  background-image: var(--market-skin-horizon);
  scale: -1 1;
}
.cast.readers {
  background-image: var(--market-skin-readers);
}
.flowers,
.plum,
.wheat {
  bottom: -4%;
  left: 1%;
  width: calc(10 * var(--unit));
  aspect-ratio: 0.54;
  transform-origin: bottom;
  animation: sway calc(6 * var(--beat)) ease-in-out infinite alternate;
  background-image: var(--market-skin-flowers);
}
.second {
  left: 11%;
  width: calc(7 * var(--unit));
  animation-delay: -4s;
  scale: -1 1;
}
.wheat {
  left: 7%;
  width: calc(11 * var(--unit));
  background-image: var(--market-skin-wheat);
  animation-duration: calc(4.8 * var(--beat));
  rotate: 19deg;
}
.plum {
  left: -2%;
  bottom: 3%;
  aspect-ratio: 0.38;
  background-image: var(--market-skin-plum);
  animation-duration: calc(8 * var(--beat));
}
.speck {
  width: 0.38cqw;
  aspect-ratio: 1;
  border-radius: 50%;
  background: #fff8ad;
  box-shadow: 0 0 0.4cqw #ffcb51;
  animation: float linear infinite;
}
.speck.petal {
  background: linear-gradient(40deg, #cf160e, #ffdcc8);
  width: 0.66cqw;
  aspect-ratio: 1.5;
  border-radius: 70% 15%;
  animation-name: fall;
  box-shadow: none;
}
.flag {
  left: calc(-4% + var(--m-flagX) * 100%);
  top: calc(-2% + var(--m-flagY) * 100%);
  width: calc(43% * var(--m-flagSize));
  height: calc(9% * var(--m-flagSize));
  opacity: calc(var(--m-flagOpacity) * var(--m-strength));
  --wind: calc(7 * var(--beat) / var(--m-flagSpeed));
}
.flag i,
.flag b {
  inset: 0;
  background-image: var(--market-skin-flag);
  transform-origin: top left;
  animation: billow var(--wind) ease-in-out infinite alternate;
}
.flag i {
  mask-image: linear-gradient(100deg, black 34%, transparent 55%);
}
.flag b {
  mask-image: linear-gradient(100deg, transparent 30%, black 52%);
  animation-delay: calc(-0.55 * var(--wind));
  animation-duration: calc(0.86 * var(--wind));
}
.flag b::before {
  content: '';
  position: absolute;
  inset: 0;
  mask: var(--market-skin-flag) center/100% 100%;
  background: linear-gradient(115deg, transparent 28%, #fff4ad55, transparent 62%);
  animation: gleam var(--wind) ease-in-out infinite alternate;
}
.title,
.ribbon {
  font-family: var(--m-font);
  line-height: var(--m-leading);
  letter-spacing: calc(1em * var(--m-spacing));
  text-align: center;
}
.title {
  top: calc(3.7% + 100% * var(--m-textY));
  left: calc(3% + 100% * var(--m-textX));
  font-size: calc(3.85 * var(--unit) * var(--m-fontSize));
  font-weight: 1000;
  color: var(--m-ink);
  opacity: var(--m-textOpacity);
  max-width: 63%;
  transform: skew(-8deg) rotate(-1deg);
}
.headline {
  display: flex;
  align-items: center;
  gap: 0.27em;
  justify-content: center;
}
.crest {
  width: 1.23em;
  aspect-ratio: 1;
  flex: none;
  background: var(--market-skin-crest) center/contain no-repeat;
  filter: drop-shadow(0 0 0.16em #fff5cc);
}
strong,
.subtitle,
.inscription span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 900;
}
strong {
  padding: 0 0.18em 0.12em 0;
}
.ink-outline {
  paint-order: stroke fill;
  -webkit-text-stroke: 0.055em var(--m-trim);
}
.ink-shadow {
  text-shadow:
    0.018em 0.003em var(--m-ink),
    0 0.045em #70210d6e,
    0 0 0.22em #ffe5a3,
    0 0 0.55em #fff6da;
}
.subtitle {
  -webkit-text-stroke-width: 0.08em;
  font-size: 0.392em;
  letter-spacing: calc(0.065em + 1em * var(--m-spacing));
}
.subtitle::before,
.subtitle::after {
  content: '';
  display: inline-block;
  width: 1.9em;
  height: 0.11em;
  vertical-align: middle;
  margin: 0 0.6em;
  background: linear-gradient(90deg, var(--m-rule), currentColor, var(--m-rule));
}
.ribbon {
  width: 55%;
  height: 7.5%;
  bottom: -0.25%;
  right: -3%;
  background: var(--market-skin-ribbon) center/100% 100% no-repeat;
  rotate: -3.8deg;
  mask-image: linear-gradient(90deg, transparent, #000 18%);
  animation: ribbon calc(10 * var(--beat)) ease-in-out infinite alternate;
  opacity: var(--m-strength);
  display: grid;
  align-items: center;
  padding: 0 5% 0 12%;
}
.inscription {
  font-size: calc(1.52 * var(--unit) * var(--m-fontSize));
  color: #fff1b0;
  transform: translateY(5%);
  opacity: var(--m-textOpacity);
  font-weight: 800;
  text-shadow: 0 1px 2px #651300;
  min-width: 0;
}
.inscription span,
small {
  display: block;
}
.cited .inscription {
  font-size: calc(1.16 * var(--unit) * var(--m-fontSize));
  transform: none;
  text-align: right;
}
small {
  font-size: 0.76em;
}
.quiet :is(.flock, .bird b, .cloud, .train, .airship, .power b, .ship, .fountain i),
.stop,
.stop *,
.stop b::before,
.still *,
.still *::before {
  animation: none !important;
}
.paused *,
.paused *::before {
  animation-play-state: paused !important;
}
.focus .flag {
  width: calc(20% * var(--m-flagSize));
  height: calc(6% * var(--m-flagSize));
}
.focus .ribbon:not(:has(.inscription)) {
  display: none;
}
@keyframes drift {
  to {
    transform: translate(63%, -6%);
  }
}
@keyframes cruise {
  to {
    transform: translate(-128%, 10%);
  }
}
@keyframes launch {
  to {
    transform: translate(130%, -170%);
  }
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes rail {
  from {
    transform: translateX(110%);
  }
  to {
    transform: translateX(-134%);
  }
}
@keyframes sunlight {
  to {
    opacity: 0.42;
    transform: rotate(7deg);
  }
}
@keyframes spray {
  from {
    opacity: 0.45;
    transform: scaleY(0.65);
  }
  to {
    opacity: 0.93;
    transform: scaleY(1.12);
  }
}
@keyframes gleam {
  from {
    opacity: 0.12;
  }
  to {
    opacity: 0.95;
  }
}
@keyframes ripple {
  to {
    opacity: 0.25;
    transform: scaleX(0.81) translateX(-5%);
  }
}
@keyframes glide {
  0%,
  60%,
  100% {
    opacity: 0;
  }
  10%,
  46% {
    opacity: 0.95;
  }
  0% {
    transform: translate(37%, 10%);
  }
  60%,
  100% {
    transform: translate(-108%, -58%);
  }
}
@keyframes beat {
  to {
    transform: rotateX(121deg) rotateZ(6deg);
  }
}
@keyframes sway {
  from {
    transform: rotate(-2deg);
  }
  to {
    transform: rotate(2deg);
  }
}
@keyframes float {
  0%,
  100% {
    opacity: 0;
  }
  30%,
  78% {
    opacity: 0.85;
  }
  to {
    transform: translate(5cqw, -19cqh);
  }
}
@keyframes fall {
  0%,
  100% {
    opacity: 0;
  }
  23%,
  66% {
    opacity: 0.8;
  }
  to {
    transform: translate(12cqw, 37cqh) rotate(310deg);
  }
}
@keyframes billow {
  from {
    transform: translateY(calc(-5% * var(--m-amplitude))) rotate(calc(-0.4deg * var(--m-amplitude)));
  }
  to {
    transform: translateY(calc(6% * var(--m-amplitude))) rotate(calc(0.7deg * var(--m-amplitude)));
  }
}
@keyframes ribbon {
  to {
    transform: translateY(-2%) rotate(0.4deg);
  }
}
@container (width < 1100px) {
  .mural:not(.preview) .ribbon {
    height: 6%;
    width: 47%;
    padding-left: 7%;
    bottom: -0.65%;
    rotate: -2deg;
  }
  .mural:not(.preview) .inscription {
    font-size: calc(1.38 * var(--unit) * var(--m-fontSize));
  }
}
@container (width < 900px) {
  .mural:not(.preview)
    :is(.air-2, .air-3, .bird:nth-child(n + 3), .subtitle, .robot, .power, .plum) {
    display: none;
  }
  .mural:not(.preview) .cast {
    width: calc(24 * var(--unit) * var(--scene-scale));
  }
  .mural:not(.preview) .title {
    font-size: calc(4.2cqw * var(--m-fontSize));
  }
}
@container (width < 540px) {
  .mural:not(.preview)
    :is(.cast, .monument, .flock, .viaduct, .airship, .flowers, .wheat, .ship, .ribbon) {
    display: none;
  }
}
</style>
