<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useSessionStore } from '@renderer/stores/sessions'
import { useAgentStore } from '@renderer/stores/agent'
import { desktopSettings, destinations, navLabel } from '@renderer/utils/desktop'
import DesktopClock from './DesktopClock.vue'
const props = defineProps<{ packId: string }>()
const { options: o } = desktopSettings(props.packId)
const sessions = useSessionStore()
const agent = useAgentStore()
const menu = ref<HTMLElement>()
const start = ref<HTMLButtonElement>()
const route = useRoute()
watch(
  () => route.fullPath,
  () => menu.value?.hidePopover()
)
function navigate(event: KeyboardEvent) {
  const links = Array.from(menu.value!.querySelectorAll('a'))
  const index = links.indexOf(document.activeElement as HTMLAnchorElement)
  const move: Record<string, number> = {
    ArrowUp: -1,
    ArrowDown: 1,
    ArrowLeft: -4,
    ArrowRight: 4,
    Home: -index,
    End: 7 - index
  }
  if (event.key === 'Escape') {
    menu.value?.hidePopover()
    start.value?.focus()
    event.preventDefault()
  } else if (Object.hasOwn(move, event.key)) {
    event.preventDefault()
    links[(index + move[event.key] + links.length) % links.length].focus()
  }
}
</script>
<template>
  <footer v-if="o.bar" class="desktop-bar" :style="{ height: o.height + 'px' }">
    <template v-if="o.start">
      <button ref="start" class="desktop-start" type="button" popovertarget="desktop-launcher">
        <i class="desk-app" />{{ $t('settings.desktop.start') }}
      </button>
      <nav
        id="desktop-launcher"
        ref="menu"
        popover="auto"
        :aria-label="$t('settings.desktop.start')"
        :style="{ bottom: o.height + 'px' }"
        @keydown="navigate"
        @toggle="menu?.matches(':popover-open') && menu.querySelector('a')?.focus()"
      >
        <strong><i class="desk-app" />Pi-Harness</strong>
        <div>
          <RouterLink
            v-for="[path, icon] in destinations"
            :key="path"
            :to="'/' + path"
            @click="menu?.hidePopover()"
            ><i :class="'desk-' + icon" />{{ $t(navLabel(path)) }}</RouterLink
          >
        </div>
      </nav>
    </template>
    <RouterLink v-if="o.task" class="desk-task" to="/workspace"
      ><i class="desk-app" /><span class="truncate"
        >Pi-Harness {{ sessions.current?.name ? ' · ' + sessions.current.name : '' }}</span
      ><span v-if="agent.runningIds.length">▶ {{ agent.runningIds.length }}</span></RouterLink
    >
    <div v-if="o.tray || o.clock" class="desk-tray">
      <RouterLink v-if="o.tray" to="/settings" :aria-label="$t('nav.settings')"
        ><i class="desk-panel" /></RouterLink
      ><DesktopClock v-if="o.clock" :date="o.date" :hour12="o.hour12" />
    </div>
  </footer>
</template>
