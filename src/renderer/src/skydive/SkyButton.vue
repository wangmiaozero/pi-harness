<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Badge, MousePointer2 } from '@lucide/vue'
import NavigationTooltip from '@renderer/components/layout/NavigationTooltip.vue'
import type { Status } from '@shared/skydive'
const { t, locale } = useI18n()
const state = ref<Status>()
const api = window.piSwitch?.skydive
const label = computed(() => t(state.value?.active ? 'sky.close' : 'sky.open'))
let off: (() => void) | undefined
let observer: MutationObserver | undefined
let lastStyle = ''
function style() {
  if (!state.value?.active) return
  const root = getComputedStyle(document.documentElement)
  const keys = [
    '--accent',
    '--accent-tint',
    '--text-primary',
    '--text-secondary',
    '--text-tertiary',
    '--permission-warning',
    '--bg-surface',
    '--bg-surface-raised',
    '--bg-sidebar',
    '--border-subtle',
    '--border-default',
    '--bg-hover',
    '--font-sans',
    '--font-size-base',
    '--success'
  ]
  const tokens = Object.fromEntries(
    keys.map((k) => [k, root.getPropertyValue(k)]).filter(([, v]) => v && v.length < 160)
  )
  const style = { op: 'style' as const, tokens, language: locale.value, zoom: 1 }
  const signature = JSON.stringify(style)
  if (signature === lastStyle) return
  lastStyle = signature
  void api?.request(style)
}
watch([() => state.value?.active, () => state.value?.phase === 'starting', locale], () => {
  observer?.disconnect()
  lastStyle = ''
  if (state.value?.active) {
    style()
    observer = new MutationObserver(style)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'data-theme', 'data-visual-skin']
    })
  }
})
onMounted(() => {
  if (!api) return
  off = api.subscribe((s) => (state.value = s))
  void api.request({ op: 'status' }).then((s) => (state.value = s))
})
onBeforeUnmount(() => {
  off?.()
  observer?.disconnect()
})
</script>
<template>
  <NavigationTooltip :label="label">
    <button
      type="button"
      data-testid="skydive-trigger"
      class="sky-button no-drag"
      :aria-label="label"
      :aria-pressed="state?.active ?? false"
      :data-phase="state?.phase ?? 'closed'"
      :disabled="!api || state?.phase === 'starting'"
      @click="api?.request({ op: 'toggle' })"
    >
      <Badge :size="26" :stroke-width="1.3" /><MousePointer2
        class="sky-pointer"
        :size="13"
        :stroke-width="2.5"
      />
    </button>
  </NavigationTooltip>
</template>
<style scoped>
.sky-button {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  position: relative;
  color: color-mix(in srgb, var(--accent) 35%, #47a9ff);
  transition: background 0.15s;
}
.sky-button svg {
  grid-area: 1/1;
  fill: color-mix(in srgb, currentColor 36%, #e3f7ff);
}
.sky-button .sky-pointer {
  transform: rotate(-15deg);
  color: color-mix(in srgb, var(--accent) 35%, #003972);
  fill: currentColor;
  filter: drop-shadow(0 1px 3px #109bff);
}
.sky-button:hover {
  background: var(--bg-hover);
}
.sky-button:focus-visible {
  outline: 2px solid var(--accent);
}
.sky-button:disabled {
  opacity: 0.55;
}
.sky-button:active,
.sky-button[aria-pressed='true'] {
  background: var(--accent-tint);
}
.sky-button:is([aria-pressed='true'], [data-phase='error'])::after {
  content: '';
  position: absolute;
  bottom: 3px;
  right: 2px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--bg-sidebar);
}
.sky-button[data-phase='listening']::after {
  background: var(--success);
}
.sky-button[data-phase='working']::after {
  background: #0888ea;
}
.sky-button[data-phase='paused']::after {
  background: #ec9b21;
}
.sky-button[data-phase='error']::after {
  background: var(--danger, #ed4747);
}
</style>
