<script setup lang="ts">
import {
  navLabel,
  desktopSettings,
  desktopError,
  destinations,
  fits
} from '@renderer/utils/desktop'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
const props = defineProps<{ packId: string }>()
const { t } = useI18n()
const { options: o, save, image } = desktopSettings(props.packId)
const checks = [
  'bar',
  'start',
  'task',
  'tray',
  'clock',
  'date',
  'hour12',
  'brand',
  'shadow',
  'shortcuts',
  'bubbles',
  'font'
] as const
const sliders = [
  ['height', 32, 54],
  ['icons', 30, 60],
  ['offset', 0, 100],
  ['brandX', 0, 100],
  ['brandY', 0, 100],
  ['brightness', 20, 180],
  ['saturation', 0, 200],
  ['opacity', 0, 100],
  ['zoom', 50, 200],
  ['x', 0, 100],
  ['y', 0, 100],
  ['speed', 25, 200]
] as const
const labels = computed<Record<string, string>>(() => ({
  hour12: '12 h',
  offset: '↕ ' + t('settings.desktop.shortcuts'),
  brandX: '↔ Pi-Harness',
  brandY: '↕ Pi-Harness',
  x: '↔ ' + t('settings.desktop.wallpaper'),
  y: '↕ ' + t('settings.desktop.wallpaper'),
  font: 'Tahoma'
}))
async function load(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  try {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024) throw Error()
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    canvas.width = bitmap.width * ratio
    canvas.height = bitmap.height * ratio
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const url = canvas.toDataURL('image/webp', 0.88)
    if (!url.startsWith('data:image/webp;')) throw Error()
    save({}, url)
  } catch {
    desktopError.value = true
  }
}
</script>
<template>
  <div class="desktop-options">
    <label v-for="k in checks" :key="k"
      ><input type="checkbox" :checked="o[k]" @change="save({ [k]: !o[k] })" />{{
        labels[k] ?? t(`settings.desktop.${k}`)
      }}</label
    >
    <fieldset>
      <legend>{{ t('settings.desktop.shortcuts') }}</legend>
      <label v-for="[path] of destinations.slice(1)" :key="path"
        ><input
          type="checkbox"
          :checked="o.links.includes(path)"
          @change="
            save({
              links: o.links.includes(path) ? o.links.filter((x) => x !== path) : [...o.links, path]
            })
          "
        />{{ t(navLabel(path)) }}</label
      >
    </fieldset>
    <label class="full"
      >{{ t('settings.desktop.brand')
      }}<input
        type="text"
        maxlength="48"
        :placeholder="t('settings.desktop.welcome')"
        :value="o.welcome"
        @input="save({ welcome: ($event.target as HTMLInputElement).value })"
    /></label>
    <label class="full"
      >{{ t('settings.desktop.wallpaper')
      }}<input type="file" accept="image/png,image/jpeg,image/webp" @change="load" />
      <select
        :value="o.fit"
        @change="save({ fit: ($event.target as HTMLSelectElement).value as typeof o.fit })"
      >
        <option v-for="k in fits" :key="k" :value="k">{{ t(`settings.desktop.${k}`) }}</option>
      </select></label
    >
    <button v-if="image" type="button" @click="save({}, '')">
      {{ t('settings.desktop.reset') }}
    </button>
    <label v-for="[k, min, max] of sliders" :key="k"
      >{{ labels[k] ?? t(`settings.desktop.${k}`)
      }}<input
        type="range"
        :min="min"
        :max="max"
        :value="o[k]"
        @input="save({ [k]: ($event.target as HTMLInputElement).valueAsNumber })"
      />{{ o[k] }}</label
    >
    <p v-if="desktopError" role="alert">{{ t('settings.desktop.error') }}</p>
  </div>
</template>
<style scoped>
.desktop-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 10px;
  padding: 14px;
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
}
label,
fieldset {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
fieldset,
.full {
  grid-column: 1/-1;
}
input[type='range'] {
  width: 86px;
  margin-left: auto;
}
input[type='text'] {
  flex: 1;
}
input {
  min-width: 0;
}
</style>
