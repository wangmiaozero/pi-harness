<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
defineProps<{ date: boolean; hour12: boolean }>()
const { locale } = useI18n()
const now = ref(new Date())
let timer: number
function sync() {
  window.clearTimeout(timer)
  if (document.hidden) return
  now.value = new Date()
  timer = window.setTimeout(sync, 60000 - (Date.now() % 60000))
}
onMounted(() => {
  document.addEventListener('visibilitychange', sync)
  sync()
})
onUnmounted(() => {
  window.clearTimeout(timer)
  document.removeEventListener('visibilitychange', sync)
})
</script>
<template>
  <time :title="now.toLocaleDateString(locale, { dateStyle: 'full' })"
    >{{ date ? now.toLocaleDateString(locale) : '' }}
    {{ now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12 }) }}</time
  >
</template>
