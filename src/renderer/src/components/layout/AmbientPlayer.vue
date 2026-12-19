<script setup lang="ts">
import { inject, ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  CloudRain,
  AudioLines,
  Settings,
  Play,
  Pause,
  Volume2,
  VolumeX,
  X,
  Umbrella,
  Loader
} from '@lucide/vue'
import { ambienceKey } from '@renderer/utils/ambience'
import RiverVerse from './RiverVerse.vue'
import { riverOptions } from '@renderer/utils/river'
import AmbientOptions from '../settings/AmbientOptions.vue'
defineProps<{ preset?: string }>()
const player = inject(ambienceKey)!
const { t, locale } = useI18n()
const dialog = ref<HTMLDialogElement>()
const o = computed(() => player.value!.o)
const label = (l: Record<string, string>) => l[locale.value] ?? l['en-US']
const muted = computed(
  () =>
    o.value.muted ||
    !o.value.volume ||
    ((!player.value?.custom.value || !player.value.customGain.value) &&
      !player.value?.audio?.tracks.some(
        (t) => o.value.levels[t.id] && !o.value.silent.includes(t.id)
      ))
)
const main = computed(() => player.value?.audio?.tracks.find((t) => t.id === o.value.source))
const localError = ref(false)
function importSound(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !player.value) return
  localError.value =
    file.size > 2097152 || !file.size || file.type !== 'audio/mpeg' || !/\.mp3$/i.test(file.name)
  if (!localError.value) player.value.custom.value = file
}
function reset() {
  if (!player.value) return
  player.value.reset()
  localError.value = false
}
function toggleTrack(id: string) {
  const options = o.value
  if (!options.levels[id] || options.silent.includes(id)) {
    options.levels[id] ||= 20
    options.silent = options.silent.filter((track) => track !== id)
  } else options.silent.push(id)
}
function toggle() {
  if (player.value) player.value.requested.value = !player.value.requested.value
}
</script>
<template>
  <div v-if="player?.audio" class="sound-row" :data-mode="o.mode" :class="{ left: o.left }">
    <RiverVerse
      v-if="player.scene.weather?.river && o.title && !o.focus"
      :key="player.packId"
      :pack="player.packId"
      :preset="preset"
      :config="player.scene.weather.river"
      :art="!o.heading && locale.startsWith('zh')"
      :heading="o.heading || label(player.scene.weather.title) || ''"
      :subtitle="o.subtitle"
    />
    <div
      v-else-if="player.scene.weather && o.title && !o.focus"
      class="inscription"
      :style="{
        color: o.color,
        opacity: o.ink / 100,
        fontFamily: o.font === 'KaiTi' ? 'Kaiti SC, KaiTi, serif' : o.font,
        fontSize: 'min(4vw,' + o.fontSize + 'px)',
        marginLeft: o.position * 0.4 + '%'
      }"
    >
      {{ o.heading || label(player.scene.weather.title) }} <Umbrella :size="28" />
      <small>{{ o.subtitle || label(player.scene.weather.subtitle) }}</small>
    </div>
    <div
      v-if="o.mode !== 'hidden'"
      class="sound-card"
      :style="
        player.scene.weather?.river
          ? { opacity: 0.55 + riverOptions(player.packId).opacity * 0.0045 }
          : {}
      "
    >
      <button :aria-label="t('settings.ambientMix')" @click="dialog?.showModal()">
        <CloudRain color="#8ec6ec" :size="26" />
      </button>
      <div class="sound-name">
        {{ label(player.audio.label)
        }}<small>{{
          player.status.value === 'loading'
            ? t('settings.ambientLoading')
            : muted
              ? t('settings.ambientMute')
              : main && label(main.name)
        }}</small>
      </div>
      <button class="wave" :aria-label="t('settings.ambientMix')" @click="dialog?.showModal()">
        <AudioLines :size="19" />
      </button>
      <button
        class="start"
        data-testid="ambient-play"
        :data-status="player.status.value"
        :aria-label="
          player.requested.value ? t('settings.ambientPause') : t('settings.ambientPlay')
        "
        @click="toggle"
      >
        <component
          :is="
            player.status.value === 'loading'
              ? Loader
              : player.status.value === 'playing'
                ? Pause
                : Play
          "
          :size="16"
          fill="currentColor"
        />
      </button>
      <div class="sound-volume">
        <button
          :aria-label="t('settings.ambientMute')"
          :aria-pressed="o.muted"
          @click="o.muted = !o.muted"
        >
          <component :is="o.muted ? VolumeX : Volume2" :size="17" />
        </button>
        <input v-model.number="o.volume" :aria-label="t('settings.ambientVolume')" type="range" />
        <button
          data-testid="ambient-open"
          :aria-label="t('settings.ambientMix')"
          @click="dialog?.showModal()"
        >
          <Settings :size="16" />
        </button>
      </div>
      <div v-if="player.scene.weather?.river && o.mode === 'full' && !o.focus" class="quick-mix">
        <div v-for="track in player.audio.tracks.slice(0, 4)" :key="track.id" class="quick-channel">
          <input
            type="checkbox"
            :aria-label="label(track.name)"
            :checked="!!o.levels[track.id] && !o.silent.includes(track.id)"
            @change="toggleTrack(track.id)"
          />
          <span>{{ label(track.name) }}</span><span>{{ o.levels[track.id] ?? 0 }}%</span>
          <input v-model.number="o.levels[track.id]" type="range" :aria-label="label(track.name)" />
        </div>
        <button @click="dialog?.showModal()">{{ t('settings.ambientMix') }}</button>
      </div>
    </div>
    <dialog ref="dialog" class="mixer">
      <header>
        <strong>{{ t('settings.ambientMix') }}</strong><button
          :aria-label="
            player.requested.value ? t('settings.ambientPause') : t('settings.ambientPlay')
          "
          @click="toggle"
        >
          <component :is="player.requested.value ? Pause : Play" :size="18" /></button
        ><button :aria-label="t('common.close')" @click="dialog?.close()"><X :size="18" /></button>
      </header>
      <p v-if="player.status.value === 'error'" role="alert">{{ t('settings.ambientError') }}</p>
      <label
        >{{ t('settings.ambientSource')
        }}<select
          data-testid="ambient-source"
          :value="o.source"
          @change="player.select(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="track in player.audio.tracks" :key="track.id" :value="track.id">
            {{ label(track.name) }}
          </option>
        </select></label
      >
      <label
        >{{ t('settings.ambientVolume') }}<input v-model.number="o.volume" type="range" />{{
          o.volume
        }}%</label
      >
      <label>{{ t('settings.ambientMute') }}<input v-model="o.muted" type="checkbox" /></label>
      <label
        >{{ t('settings.ambientTimer')
        }}<input
          v-model.number="player.minutes.value"
          data-testid="ambient-minutes"
          type="number"
          min="0"
          max="1440"
          list="minutes"
      /></label>
      <datalist id="minutes">
        <option v-for="m in [0, 15, 30, 45, 60, 90, 120]" :key="m" :value="m" />
      </datalist>
      <label
        >{{ t('settings.ambientFade')
        }}<input v-model.number="o.fade" type="range" min=".1" max="5" step=".1" />{{
          o.fade
        }}</label
      >
      <label>{{ t('settings.ambientAuto') }}<input v-model="o.auto" type="checkbox" /></label>
      <label
        >{{ t('settings.ambientBackground') }}<input v-model="o.background" type="checkbox"
      /></label>
      <label
        v-if="player.scene.weather?.river && player.audio.tracks.some((track) => track.interval)"
      >
        {{ label(player.scene.weather.river.labels.interval ?? {}) }}
        <input v-model.number="o.interval" type="range" min="30" max="71" />{{ o.interval }}
      </label>
      <AmbientOptions :scene="player.scene" :pack="player.packId" mini />
      <div v-if="player.audio.mixes" class="presets">
        <button
          v-for="mix in player.audio.mixes"
          :key="mix.name['en-US']"
          @click="player.preset(mix.levels)"
        >
          {{ label(mix.name) }}
        </button>
      </div>
      <label
        >{{ t('settings.ambientLocal')
        }}<input type="file" accept="audio/mpeg,.mp3" @change="importSound"
      /></label>
      <div v-if="player.custom.value" class="channel">
        <label
          >{{ player.custom.value.name
          }}<input v-model.number="player.customGain.value" type="range" /></label
        ><button :aria-label="t('common.close')" @click="player.custom.value = undefined">
          <X :size="16" />
        </button>
      </div>
      <p v-if="localError" role="alert">{{ t('settings.ambientError') }}</p>
      <hr />
      <div v-for="track in player.audio.tracks" :key="track.id" class="channel">
        <button
          :aria-pressed="o.silent.includes(track.id)"
          :aria-label="label(track.name) + ' ' + t('settings.ambientMute')"
          @click="
            o.silent = o.silent.includes(track.id)
              ? o.silent.filter((id) => id !== track.id)
              : [...o.silent, track.id]
          "
        >
          <component :is="o.silent.includes(track.id) ? VolumeX : Volume2" :size="15" />
        </button>
        <label
          >{{ label(track.name)
          }}<input v-model.number="o.levels[track.id]" type="range" :data-track="track.id" />{{
            o.levels[track.id] || 0
          }}%</label
        >
      </div>
      <button @click="reset">
        {{ t('settings.sceneReset') }}
      </button>
    </dialog>
    <span v-if="player.status.value === 'error'" role="alert">{{
      t('settings.ambientError')
    }}</span>
  </div>
</template>
<style scoped>
.sound-row {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 22px 4px;
  container-type: inline-size;
}
.inscription {
  font:
    clamp(23px, 3.1vw, 50px) 'Kaiti SC',
    KaiTi,
    serif;
  color: #fff6e8;
  text-shadow:
    0 1px 6px #150c05,
    0 1px 15px black;
  margin-left: 6%;
  max-width: 46%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.inscription svg {
  display: inline;
  vertical-align: top;
  transform: rotate(18deg);
}
small {
  display: block;
  font-size: 12px;
  opacity: 0.85;
}
.inscription small {
  font-size: 16px;
  letter-spacing: 2px;
  margin-top: 4px;
}
.sound-card,
.mixer {
  background: linear-gradient(125deg, #392b20eb, #151618e6);
  border: 1px solid #e4ae68ac;
  color: #fff4e5;
  border-radius: 21px;
  box-shadow:
    inset 0 0 18px #ffbc6926,
    0 6px 22px #13090057;
  backdrop-filter: blur(14px);
}
.sound-card {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 14px;
  flex-wrap: wrap;
  width: 280px;
  font-size: 14px;
}
.left .sound-card {
  order: -1;
  margin: 0 auto 0 0;
}
.sound-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
button {
  display: grid;
  place-items: center;
  min-width: 28px;
  height: 28px;
  border-radius: 8px;
  cursor: pointer;
}
button:hover,
.wave {
  background: #ffd99721;
}
.start {
  background: #ffc775;
  color: #281703;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  box-shadow: 0 0 16px #ffbb6666;
}
.start:hover {
  background: #ffdb91;
}
.sound-volume,
header,
label,
.channel {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
}
.sound-volume {
  width: 100%;
}
input {
  appearance: auto;
  accent-color: #ffcd87;
  min-width: 0;
}
input[type='range'] {
  flex: 1;
  height: 15px;
  cursor: pointer;
}
.sound-volume input {
  appearance: auto;
  accent-color: #fff6ec;
}
.mixer {
  margin: auto;
  width: min(460px, 94vw);
  max-height: 85vh;
  padding: 20px;
  background: #29231ff7;
  font-size: 13px;
}
.mixer::backdrop {
  background: #16100c63;
}
.mixer label {
  margin: 9px 0;
}
header {
  position: sticky;
  top: -20px;
  background: #29231f;
  z-index: 1;
  padding: 10px 0;
  border-bottom: 1px solid #ffdeb538;
}
header strong,
.channel label {
  flex: 1;
}
.channel input[type='range'] {
  flex: 0 1 52%;
  margin-left: auto;
}
select,
input[type='number'] {
  background: #4a3b2d;
  border-radius: 7px;
  padding: 5px 9px;
  max-width: 55%;
}
input[type='number'] {
  width: 80px;
}
.presets {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 12px 0;
}
.presets button {
  background: #ffddaa1f;
  color: #ffdc9d;
  padding: 4px 8px;
}
input[type='file'] {
  max-width: 42%;
}
.channel {
  overflow-wrap: anywhere;
}
hr {
  margin: 14px 0;
  border-color: #ffffff25;
}
[data-mode='compact'] .sound-card {
  width: auto;
}
[data-mode='compact'] :is(.sound-volume, .sound-name),
[data-mode='icon'] .sound-card > :not(:first-child) {
  display: none;
}
[data-mode='icon'] .sound-card {
  width: auto;
  padding: 6px;
}
@container (max-width:750px) {
  .sound-card > :not(:first-child),
  .inscription {
    display: none;
  }
  .sound-card {
    width: auto;
    padding: 5px;
  }
}
@media (max-width: 1100px) {
  .sound-card > :not(:first-child),
  .inscription {
    display: none;
  }
  .sound-card {
    width: auto;
    padding: 5px;
  }
}
</style>
