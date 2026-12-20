<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  posterLayers,
  posterMotion,
  posterRanges,
  decorations,
  movement,
  sliders,
  panoramaOptions,
  resetPanorama,
  type Panorama,
  type Options
} from '@renderer/utils/panorama'
const props = defineProps<{ packId: string; preset: string; config: Panorama }>()
const { t } = useI18n()
const p = computed(() => panoramaOptions(props.packId, props.preset, props.config))
function change(patch: Partial<Options>) {
  resetPanorama(props.packId, props.preset, { ...p.value, ...patch })
}
function toggle<T>(keys: T[], k: T) {
  return keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k]
}
const poster = computed(() => props.config.layout === 'poster')
function label(key: string): string {
  if (poster.value) {
    const [base, suffix] = key.split(/(?=[A-Z])/)
    const names: Record<string, string> = {
      cast: 'cast',
      car: 'coupe',
      sun: 'sun',
      neon: 'neon',
      wind: 'wind',
      petals: 'petals',
      map: 'map',
      backdrop: 'backdrop'
    }
    if (suffix && names[base!])
      return (
        label(names[base!]!) +
        ' · ' +
        label(suffix === 'Light' ? 'brightness' : suffix === 'Color' ? 'ink' : suffix.toLowerCase())
      )
    if (
      'left right coupe lights reflection palms tower hotel sign sun boat air stars map blur wind cast paint neon halo stroke skyline backdrop'
        .split(' ')
        .includes(key)
    )
      return t(`settings.poster${key[0]!.toUpperCase()}${key.slice(1)}`)
  }
  if (key.length === 1) return key.toUpperCase()
  const prefix = [
    'size',
    'position',
    'opacity',
    'brightness',
    'saturation',
    'reading',
    'motion',
    'ink',
    'title',
    'clouds',
    'shimmer'
  ].includes(key)
    ? 'landscape'
    : 'panorama'
  return t(`settings.${prefix}${key[0]!.toUpperCase()}${key.slice(1)}`)
}
</script>
<template>
  <div class="pan-options">
    <section>
      <label
        v-for="k in poster
          ? posterLayers.filter(
              (layer) => layer !== 'skyline' || preset === 'sunset' || preset === 'quiet'
            )
          : decorations"
        :key="k"
        ><input
          type="checkbox"
          :data-layer="k"
          :checked="!p.hidden.includes(k)"
          @change="change({ hidden: toggle(p.hidden, k) })"
        />{{ label(k) }}</label
      >
    </section>
    <section>
      <strong>{{ label('motion') }}</strong>
      <label
        v-for="k in (poster ? posterMotion : movement).filter(
          (x) => x !== 'rain' || preset === 'rain'
        )"
        :key="k"
        ><input
          type="checkbox"
          :checked="!p.paused.includes(k)"
          @change="change({ paused: toggle(p.paused, k) })"
        />{{ label(k) }}</label
      >
      <label v-if="!poster"
        ><input type="checkbox" :checked="p.reverse" @change="change({ reverse: !p.reverse })" />{{
          label('train')
        }}
        · {{ label('reverse') }}</label
      >
    </section>
    <section>
      <label
        v-for="k in poster
          ? (['title', 'subtitle', 'sign', 'ink', 'stroke', 'neonColor'] as const)
          : (['title', 'subtitle', 'ink'] as const)"
        :key="k"
        >{{ label(k)
        }}<input
          :type="['ink', 'stroke', 'neonColor'].includes(k) ? 'color' : 'text'"
          :maxlength="k === 'subtitle' ? 64 : 32"
          :value="p[k]"
          @input="change({ [k]: ($event.target as HTMLInputElement).value })"
      /></label>
    </section>
    <div class="ranges">
      <label v-for="([min, max], k) in poster ? posterRanges : sliders" :key="k"
        >{{ label(k)
        }}{{
          k === 'train' ? ' · ' + label('speed') : k === 'flowers' ? ' · ' + label('size') : ''
        }}
        <input
          type="range"
          :min="min"
          :max="max"
          :value="p.values[k]"
          @input="
            change({
              values: { ...p.values, [k]: ($event.target as HTMLInputElement).valueAsNumber }
            })
          "
        /><output
          >{{ p.values[k]
          }}{{
            k === 'interval'
              ? 's'
              : k === 'count'
                ? ''
                : k === 'blur'
                  ? 'px'
                  : k === 'paint'
                    ? '°'
                    : '%'
          }}</output
        ></label
      >
    </div>
  </div>
</template>
<style scoped>
.pan-options {
  display: grid;
  gap: 14px;
  margin: 16px 0;
}
section,
label {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
section {
  gap: 12px;
}
.ranges {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(224px, 1fr));
  gap: 8px 24px;
}
input {
  appearance: auto;
  accent-color: var(--accent);
}
input[type='text'] {
  border: 1px solid var(--control-border);
  background: var(--control-bg);
  padding: 5px;
  border-radius: 6px;
}
input[type='range'] {
  width: 0;
  flex: 1;
  min-width: 45px;
}
output {
  min-width: 4ch;
}
</style>
