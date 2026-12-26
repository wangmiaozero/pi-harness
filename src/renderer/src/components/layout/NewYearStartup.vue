<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BRIEF_FLOW } from '@renderer/cinematic-flow-startup/config'
import { doorCouplets } from '@renderer/i18n/festival'
import { lanternCharacter, springAnimal, useSpringFestival } from '@renderer/utils/spring-festival'

const props = defineProps<{ ready: boolean }>()
const emit = defineEmits(['initialized', 'finish', 'fallback'])
const { t, locale } = useI18n()
const { greeting } = useSpringFestival()
const knocker = computed(() => {
  const image = new URL(`../../assets/new-year-knockers/${springAnimal.value}.webp`, import.meta.url)
  return `url("${image.href}")`
})
const index = Math.floor(Math.random() * doorCouplets.length)
const pair = doorCouplets[index]!
const traditional = computed(() => locale.value === 'zh-TW')
const lines = computed(() => (traditional.value ? pair.traditional : [pair.upper, pair.lower]))
const wish = computed(() => t(`festival.wishes[${index}]`))
const phrases = computed(() => wish.value.split('，'))
const title = computed(() => t('festival.newYear'))
const revealMs = 2150
const opening = ref(false)
const greetingRead = ref(false)
let timer: ReturnType<typeof setTimeout>
let motion: MediaQueryList

// Keep the short startup's total duration, including the turn of the doors.
watch([greetingRead, () => props.ready], ([elapsed, ready]) => {
  if (elapsed && ready) opening.value = true
})

function skip() {
  // The parent keeps the service checks visible if the app isn't ready yet.
  emit('fallback')
}

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' && event.code !== 'Space') return
  event.preventDefault()
  event.stopImmediatePropagation()
  skip()
}

onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (motion.matches) return skip()
  emit('initialized')
  motion.addEventListener('change', skip)
  window.addEventListener('keydown', onKey, true)
  timer = setTimeout(() => (greetingRead.value = true), BRIEF_FLOW.end - revealMs)
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  motion.removeEventListener('change', skip)
  window.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <div
    class="new-year"
    data-testid="startup-animation"
    :data-flow-stage="opening ? 'opening' : 'greeting'"
    :style="{ '--reveal': revealMs + 'ms', '--knocker': knocker }"
    @click="skip"
  >
    <div class="light" aria-hidden="true" @animationend.self="emit('finish')" />
    <div class="doorway">
      <div class="gate" aria-hidden="true">
        <div v-for="(line, i) in lines" :key="i" class="leaf" :class="i ? 'left' : 'right'">
          <div class="panel">
            <div class="nails"><i v-for="n in 12" :key="n" /></div>
            <div class="verse" :lang="traditional ? 'zh-Hant' : 'zh-Hans'">
              <span v-for="(letter, j) in line" :key="j" :style="{ '--order': j }">{{
                letter
              }}</span>
            </div>
            <div class="knocker" />
          </div>
        </div>
      </div>
      <div class="lintel">
        <div class="arch" aria-hidden="true" />
        <div class="plaque">
          <h1 :class="{ calligraphy: title.length === 4 }">{{ title }}</h1>
        </div>
      </div>
      <div
        v-for="side in ['left', 'right']"
        :key="side"
        class="corner"
        :class="side"
        aria-hidden="true"
      >
        <div class="lantern" :data-sign="lanternCharacter" />
        <div class="roof" />
        <div class="plum" />
      </div>
      <div class="threshold"><slot /></div>
    </div>
    <div class="air" aria-hidden="true">
      <i
        v-for="n in 26"
        :key="n"
        :style="{
          left: ((n * 61) % 100) + '%',
          animationDelay: -((n * 37) % 80) / 10 + 's',
          animationDuration: 5 + (n % 5) + 's'
        }"
      />
    </div>
    <div class="greeting" role="status">
      <div class="year-blessing">{{ greeting }}</div>
      <p v-if="phrases.length === 2" class="auspicious">
        <span>{{ phrases[0] }}</span><i>，</i><span>{{ phrases[1] }}</span>
      </p>
      <p v-else>{{ wish }}</p>
      <div class="signature"><i aria-hidden="true" />Pi-Harness</div>
    </div>
  </div>
</template>

<style scoped src="./new-year-startup.css"></style>
