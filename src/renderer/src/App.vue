<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import LiveVoiceHost from '@renderer/features/agent-settings/LiveVoiceHost.vue'
import '@renderer/features/agent-settings/voice.css'
import AppShell from '@renderer/components/layout/AppShell.vue'
import StartupAnimation from '@renderer/components/layout/StartupAnimation.vue'
import CommandPalette from '@renderer/components/common/CommandPalette.vue'
import ConflictDialog from '@renderer/components/common/ConflictDialog.vue'
import ConfirmDialog from '@renderer/components/common/ConfirmDialog.vue'
import PiMaintenanceDialog from '@renderer/components/common/PiMaintenanceDialog.vue'
import UpdateReminderDialog from '@renderer/components/common/UpdateReminderDialog.vue'
import IntelMacNotice from '@renderer/components/common/IntelMacNotice.vue'
import { startupAnimationVisible } from '@renderer/startup'
import SeasonalThemeOffer from '@renderer/components/common/SeasonalThemeOffer.vue'
import AgentAuraGlow from '@renderer/components/ui/AgentAuraGlow.vue'
import { Toaster } from 'vue-sonner'
import { useSettingsStore } from '@renderer/stores/settings'
import { useAgentStore } from '@renderer/stores/agent'
import { applyTheme } from '@renderer/utils/theme'
import { themeAppearance } from '@shared/constants/theme'
import { installShortcutListener, registerShortcut } from '@renderer/composables/shortcuts'
import {
  agentAuraKindForThinking,
  shouldActivateAgentAuraFrame
} from '@renderer/composables/useAgentAuraFrame'
import { getApi, isBridgeAvailable } from '@renderer/composables/useApi'
import { usesDeepseekVideoSkin } from '@renderer/bigfish-startup/gate'
import {
  applyVisualSkin,
  getActiveVisualSkin,
  installRevision,
  themePackInstalled
} from '@renderer/utils/visual-skin'

const settings = useSettingsStore()
const agent = useAgentStore()
const router = useRouter()
const paletteOpen = ref(false)
let uninstallUiCommand: (() => void) | null = null

const agentMotionActive = computed(() =>
  shouldActivateAgentAuraFrame({
    sending: agent.sending,
    runningAgentCount: agent.runningIds.length,
    streaming: agent.streaming.isStreaming,
    promptRunning: agent.state?.isPromptRunning === true
  })
)

const windowMotionActive = computed(
  () => agentMotionActive.value && settings.settings?.windowMotionEnabled === true
)

const screenMotionActive = computed(
  () => agentMotionActive.value && settings.settings?.screenMotionEnabled === true
)

const auraKind = computed(() => agentAuraKindForThinking(agent.thinkingLevel))

const toasterTheme = computed(() => {
  return (
    getActiveVisualSkin(settings.settings)?.appearance ??
    themeAppearance(settings.settings?.theme ?? 'soft-light')
  )
})

watch(
  () => [
    settings.settings?.theme,
    settings.settings?.mascotStyle,
    settings.settings?.mascotUnlocked,
    settings.settings?.customSkinId,
    installRevision.value
  ],
  () => {
    applyVisualSkin(settings.settings)
    if (settings.settings) applyTheme(settings.settings.theme)
    const videoSkin =
      themePackInstalled(settings.settings?.mascotStyle) &&
      usesDeepseekVideoSkin(settings.settings, {
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches
      })
    void import('@renderer/bigfish-startup/play').then((mod) =>
      mod.syncDeepseekVideoSkin(videoSkin)
    )
  },
  { immediate: true }
)

watch(
  [screenMotionActive, toasterTheme, auraKind],
  ([active, theme, kind]) => {
    if (!isBridgeAvailable()) return
    void getApi()
      .agentAura.setActive({
        active,
        theme: theme === 'light' ? 'light' : 'dark',
        kind
      })
      .catch(() => undefined)
  },
  { immediate: true }
)

let uninstallShortcuts: (() => void) | null = null

onMounted(() => {
  applyVisualSkin(settings.settings)
  if (settings.settings) applyTheme(settings.settings.theme)
  uninstallShortcuts = installShortcutListener()
  uninstallUiCommand = getApi()?.on('ui-command', (payload) => {
    if (payload?.type === 'refresh-settings') void settings.fetch()
    if (payload?.type === 'open-settings') {
      void settings.fetch()
      void router.push(payload.section === 'desktop-pet' ? '/settings/desktop-pet' : '/settings')
    }
  })
  registerShortcut({
    id: 'command-palette',
    label: 'Command Palette',
    keys: ['meta+k', 'ctrl+k'],
    run: () => {
      paletteOpen.value = !paletteOpen.value
    }
  })
  registerShortcut({
    id: 'settings',
    label: 'Settings',
    keys: ['meta+,', 'ctrl+,'],
    run: () => {
      void router.push('/settings')
    }
  })
})

onBeforeUnmount(() => {
  uninstallShortcuts?.()
  uninstallUiCommand?.()
})
</script>

<template>
  <AppShell>
    <RouterView v-slot="{ Component }">
      <KeepAlive include="WorkspaceView" :max="1">
        <component :is="Component" />
      </KeepAlive>
    </RouterView>
  </AppShell>
  <LiveVoiceHost />
  <StartupAnimation />
  <CommandPalette v-model:open="paletteOpen" />
  <ConflictDialog />
  <ConfirmDialog />
  <PiMaintenanceDialog />
  <UpdateReminderDialog />
  <IntelMacNotice v-if="!startupAnimationVisible" />
  <SeasonalThemeOffer />
  <Toaster
    :theme="toasterTheme"
    :position="router.currentRoute.value.name === 'images' ? 'top-right' : 'bottom-right'"
    :toast-options="{ class: 'pi-harness-toast' }"
  />
  <div
    class="pointer-events-none fixed inset-0 z-[1000] overflow-hidden rounded-[14px]"
    aria-hidden="true"
  >
    <AgentAuraGlow
      :active="windowMotionActive"
      :kind="auraKind"
      :border-radius="14"
      :border-width="2.5"
      :glow-width="56"
      :max-pixel-ratio="1.5"
    />
  </div>
</template>
