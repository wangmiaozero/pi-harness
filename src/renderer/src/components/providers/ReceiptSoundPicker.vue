<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import {
  AudioLines,
  Bubbles,
  Camera,
  Check,
  ChevronDown,
  Feather,
  Keyboard,
  Play,
  Printer,
  Square,
  Volume2,
  VolumeX
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import soft from '@renderer/assets/thermal-printer.mp3'
import paper from '@renderer/assets/thermal-printer-paper.mp3'
import typewriter from '@renderer/assets/thermal-printer-typewriter.mp3'
import instant from '@renderer/assets/thermal-printer-instant.mp3'
import bubbles from '@renderer/assets/thermal-printer-bubbles.mp3'

const sounds = [
  { id: 'soft', src: soft, icon: Printer },
  { id: 'paper', src: paper, icon: Feather },
  { id: 'typewriter', src: typewriter, icon: Keyboard },
  { id: 'instant', src: instant, icon: Camera },
  { id: 'bubbles', src: bubbles, icon: Bubbles }
] as const
type Sound = (typeof sounds)[number]
const enabledKey = 'pi-harness.receipt-sound.v1'
const choiceKey = 'pi-harness.receipt-sound-choice.v1'
const { t } = useI18n()
const label = (sound: Sound) => t(`tokenUsage.sounds.${sound.id}`)
const enabled = ref(true)
const selected = shallowRef<Sound>(sounds[0])
const open = ref(false)
const previewing = ref<Sound['id']>()
const audio = ref<HTMLAudioElement>()
let playback = 0

try {
  enabled.value = localStorage.getItem(enabledKey) !== 'false'
  const saved = localStorage.getItem(choiceKey)
  selected.value = sounds.find((sound) => sound.id === saved) ?? sounds[0]
} catch {
  // The printer also works when storage is unavailable.
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Keep the selection for this receipt.
  }
}

function stop() {
  playback++
  previewing.value = undefined
  audio.value?.pause()
}

function toggle() {
  enabled.value = !enabled.value
  if (!enabled.value) stop()
  remember(enabledKey, String(enabled.value))
}

function choose(sound: Sound) {
  if (sound !== selected.value) {
    stop()
    selected.value = sound
    remember(choiceKey, sound.id)
  }
  open.value = false
}

// Share a single player. A preview never changes the chosen sound or the mute preference.
async function play(preview?: Sound) {
  const player = audio.value
  if (!player || (!preview && !enabled.value)) return
  if (preview && previewing.value === preview.id) return stop()
  const current = ++playback
  const sound = preview ?? selected.value
  previewing.value = preview?.id
  try {
    if (player.getAttribute('src') !== sound.src) player.src = sound.src
    else player.currentTime = 0
    player.volume = 0.65
    await player.play()
  } catch {
    // Changing sources interrupts pending play() calls.
    if (current !== playback) return
    previewing.value = undefined
    if (preview) toast.error(t('common.failed'))
  }
}

watch(open, (visible) => {
  if (!visible && previewing.value) stop()
})
onBeforeUnmount(stop)
defineExpose({ play: () => play() })
</script>

<template>
  <audio ref="audio" hidden data-testid="receipt-audio" @ended="previewing = undefined" />
  <PopoverRoot v-model:open="open">
    <PopoverTrigger
      class="sound-trigger"
      :aria-label="t('tokenUsage.chooseSound', { name: label(selected) })"
      data-testid="receipt-sound-picker"
    >
      <AudioLines :size="14" aria-hidden="true" />
      <span class="truncate">{{ label(selected) }}</span>
      <ChevronDown :size="12" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        class="receipt-sound-menu"
        :aria-label="t('tokenUsage.printerSound')"
        align="end"
        :side-offset="6"
        :collision-padding="12"
        data-testid="receipt-sound-menu"
      >
        <header>
          <span>{{ t('tokenUsage.printerSound') }}</span>
          <span>{{ t('tokenUsage.listen') }}</span>
        </header>
        <div
          v-for="sound in sounds"
          :key="sound.id"
          class="sound-row"
          :class="{ chosen: selected === sound }"
        >
          <button
            type="button"
            class="sound-choice"
            :aria-pressed="selected === sound"
            @click="choose(sound)"
          >
            <component :is="sound.icon" :size="15" aria-hidden="true" />
            <span>{{ label(sound) }}</span>
            <Check v-if="selected === sound" :size="14" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="sound-preview"
            :aria-label="
              t(previewing === sound.id ? 'tokenUsage.stopSound' : 'tokenUsage.previewSound', {
                name: label(sound)
              })
            "
            :class="{ playing: previewing === sound.id }"
            @click="play(sound)"
          >
            <component
              :is="previewing === sound.id ? Square : Play"
              :size="11"
              fill="currentColor"
              aria-hidden="true"
            />
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <button
    type="button"
    class="grid size-6 place-items-center rounded text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    :aria-pressed="enabled"
    :aria-label="t('tokenUsage.printerSound')"
    :title="t('tokenUsage.printerSound')"
    @click="toggle"
  >
    <component :is="enabled ? Volume2 : VolumeX" :size="15" aria-hidden="true" />
  </button>
</template>

<style scoped>
.sound-trigger,
.sound-choice {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.sound-trigger {
  max-width: min(38vw, 152px);
  height: 26px;
  padding: 0 8px;
  background: var(--bg-hover);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
}
.sound-trigger :deep(svg),
.sound-choice :deep(svg) {
  flex: none;
}
.sound-trigger :deep(svg:first-child),
.sound-trigger:hover,
.sound-trigger[data-state='open'] {
  color: var(--accent);
}
:global(.receipt-sound-menu) {
  z-index: 112;
  width: min(244px, 90vw);
  max-height: var(--reka-popover-content-available-height);
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--border-default);
  border-radius: var(--menu-radius);
  color: var(--text-primary);
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-popover);
  backdrop-filter: blur(24px);
}
.receipt-sound-menu header,
.sound-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.receipt-sound-menu header {
  color: var(--text-secondary);
  font-size: 11px;
  padding: 4px 8px 7px 10px;
}
.sound-row {
  padding-right: 7px;
  border-radius: var(--radius-sm);
}
.sound-row:hover {
  background: var(--bg-hover);
}
.sound-row.chosen {
  background: var(--accent-tint);
  color: var(--accent);
  font-weight: 600;
}
.sound-choice {
  flex: 1;
  gap: 9px;
  min-height: 38px;
  padding: 5px 10px;
  text-align: left;
  border-radius: inherit;
}
.sound-choice span {
  flex: 1;
}
.sound-preview {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--text-secondary);
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
}
.sound-preview:hover,
.sound-preview.playing {
  background: var(--accent-solid);
  border-color: transparent;
  color: white;
}
.sound-trigger:focus-visible,
.receipt-sound-menu button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>
