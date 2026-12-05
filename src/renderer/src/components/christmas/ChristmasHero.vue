<script setup lang="ts">
import { computed } from 'vue'
import { installedThemeImage } from '@renderer/utils/visual-skin'

const props = withDefaults(defineProps<{ animated?: boolean }>(), { animated: true })
const source = computed(() => {
  const url = installedThemeImage('--market-christmas-hero')
  return url && !props.animated ? `${url}#still` : url
})
</script>

<template>
  <img v-if="source" :src="source" class="xmas-hero" alt="" draggable="false" />
</template>

<style scoped>
.xmas-hero {
  display: block;
}
</style>
