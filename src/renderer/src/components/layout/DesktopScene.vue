<script setup lang="ts">
import { computed } from 'vue'
import { desktopSettings, destinations, navLabel } from '@renderer/utils/desktop'
const props = defineProps<{
  packId: string
  preset: string
  visible: boolean
  preview: boolean
  sceneStyle: Record<string, string | number>
}>()
const { options: o, image } = desktopSettings(props.packId)
const links = computed(() => destinations.filter(([path]) => o.value.links.includes(path)))
const focus = computed(() => props.preset === 'focus')
const background = computed(() => {
  const { brightness, saturation, opacity, zoom, fit, x, y } = o.value
  return {
    backgroundImage: image.value ? 'url("' + image.value + '")' : 'var(--scene-subject)',
    backgroundPosition: x + '% ' + y + '%',
    backgroundSize: {
      center: 'auto',
      stretch: '100% 100%',
      tile: 'auto',
      cover: 'cover',
      contain: 'contain'
    }[fit],
    backgroundRepeat: fit === 'tile' ? 'repeat' : 'no-repeat',
    filter:
      'brightness(' +
      brightness * (focus.value ? 0.006 : 0.01) +
      ') saturate(' +
      saturation * (props.preset === 'silver' ? 0.5 : 1) +
      '%)',
    opacity: 'calc(var(--scene-intensity) * ' + opacity / 100 + ')',
    transform: 'scale(' + zoom / 100 + ')',
    transformOrigin: x + '% ' + y + '%'
  }
})
</script>
<template>
  <div
    aria-hidden="true"
    class="theme-scene desktop-scene"
    :class="{ 'theme-scene-preview': preview }"
    :data-preset="preset"
    :style="sceneStyle"
    :data-testid="preview ? 'theme-scene-preview' : 'theme-scene'"
  >
    <div v-if="visible" class="desk-wall" :style="background" />
    <template v-if="visible && !focus">
      <div v-if="o.bubbles" class="desk-bubbles" :style="{ '--speed': o.speed / 100 }">
        <i v-for="i in 6" :key="i" :style="{ '--n': i }" />
      </div>
      <div
        v-if="o.brand"
        class="desk-brand"
        :style="{
          left: o.brandX + '%',
          top: o.brandY + '%',
          transform: 'translate(-' + o.brandX + '%,-' + o.brandY + '%) scale(var(--scene-scale))'
        }"
      >
        <i class="desk-app" />Pi-Harness<small>{{
          o.welcome || $t('settings.desktop.welcome')
        }}</small>
      </div>
    </template>
  </div>
  <div v-if="!preview && visible && !focus && o.shortcuts && links.length" class="desk-margin">
    <nav
      :aria-label="$t('settings.desktop.shortcuts')"
      :style="{
        top: o.offset + '%',
        transform: 'translateY(-' + o.offset + '%)',
        '--icon': o.icons + 'px',
        textShadow: o.shadow ? undefined : 'none'
      }"
    >
      <RouterLink v-for="[path, icon] in links" :key="path" :to="'/' + path"
        ><i :class="'desk-' + icon" />{{ $t(navLabel(path)) }}</RouterLink
      >
    </nav>
  </div>
</template>
