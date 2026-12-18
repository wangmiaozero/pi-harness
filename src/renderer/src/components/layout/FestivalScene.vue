<script setup lang="ts">
import { computed } from 'vue'
import type { FestivalPreferences, Verse } from '@shared/market/festival'
import FestivalSnow from './FestivalSnow.vue'

const props = defineProps<{
  options: FestivalPreferences
  verse: Verse
  subject?: string
  preview: boolean
  intensity: number
}>()
const length = computed(() =>
  Math.max(5, Array.from(props.verse.upper).length, Array.from(props.verse.lower).length)
)
const sides = ['upper', 'lower'] as const
// Randomize once per mount. CSS owns playback so there are no frame callbacks or timers.
const bursts = [22, 56, 67].map((x, i) => ({
  left: x + Math.random() * 5 + '%',
  animationDuration: 8 + Math.random() * 5 + 's',
  animationDelay: -0.3 - i * 0.4 + 's'
}))
</script>

<template>
  <div
    class="festival-scene"
    :data-frame="options.style"
    :data-font="options.font"
    :data-mode="options.mode"
    :data-motion="options.swing"
    :data-glow="options.glow"
    :data-preview="preview"
    :style="{
      '--lines': length,
      '--ink': options.color,
      '--letter': options.fontSize / 100,
      '--scale': options.scale / 100,
      '--heading-length': Math.max(4, Array.from(verse.banner).length)
    }"
  >
    <Teleport to=".app-shell" :disabled="preview">
      <div class="festival-sky" aria-hidden="true" :style="{ '--sky-strength': intensity }">
        <template v-if="options.fireworks">
          <i v-for="(burst, index) in bursts" :key="index" class="festival-burst" :style="burst" />
        </template>
        <i v-if="options.roof" class="sky-eave" />
        <i v-if="options.plum" class="sky-spray" />
      </div>
    </Teleport>

    <div v-if="options.mountains" class="festival-hills">
      <i class="festival-town" />
    </div>
    <div v-if="options.roof" class="festival-gate">
      <i class="pillar" />
      <i class="eave east" /><i class="eave west" />
    </div>
    <template v-if="options.plum">
      <i class="plum high" /><i class="plum side" /><i class="plum foot" />
    </template>
    <div v-if="options.lanterns" class="festival-lights">
      <div class="left-light"><i class="lantern" /></div>
      <div class="main-light"><i class="lantern" /></div>
      <div v-if="options.mode !== 'elegant'" class="small-light"><i class="lantern" /></div>
    </div>
    <div v-if="options.banner" class="festival-plaque">
      <span>{{ verse.banner }}</span>
    </div>
    <template v-if="options.couplets">
      <div
        v-for="side in sides"
        :key="side"
        class="festival-couplet"
        :class="side"
        :data-verse="side"
      >
        <span class="scroll-face">
          <b v-for="(letter, i) in Array.from(verse[side])" :key="i">{{ letter }}</b>
        </span>
      </div>
    </template>

    <div class="festival-beam" />
    <div v-if="subject || options.mountains" class="festival-corner">
      <i class="snow-bank" />
      <i v-if="options.mode !== 'elegant' && subject" class="treasures" />
      <i
        v-if="subject"
        class="festival-subject"
        :data-scene-subject="subject"
        :data-breath="options.breathe"
      />
    </div>
    <template v-if="options.waves">
      <i class="festival-wave wave-left" /><i class="festival-wave wave-right" />
      <i class="festival-cloud" />
    </template>
    <template v-if="options.petals && options.plum">
      <i v-for="n in 4" :key="n" class="festival-petal" :style="{ '--index': n }" />
    </template>
    <FestivalSnow v-if="options.snow" :options="options" :preview="preview" />
  </div>
</template>
