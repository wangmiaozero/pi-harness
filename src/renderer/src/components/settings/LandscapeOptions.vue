<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  landscapeOptions,
  saveLandscape,
  motions,
  ornaments,
  ranges,
  type LandscapeOptions
} from '@renderer/utils/landscape'
const props = defineProps<{ packId: string; preset: string }>()
const { t } = useI18n()
const options = computed(() => landscapeOptions(props.packId, props.preset)!)
function update(patch: Partial<LandscapeOptions>) {
  saveLandscape(props.packId, props.preset, { ...options.value, ...patch })
}
function label(k: string): string {
  if (k === 'x' || k === 'y') return k.toUpperCase()
  if (k === 'second') return label('verse') + ' 2'
  if (k.startsWith('map') && k.length > 3) return label('map') + ' · ' + label(k.slice(3))
  return t(`settings.landscape${k[0]!.toUpperCase()}${k.slice(1)}`)
}
function toggle<T>(list: T[], key: T) {
  return list.includes(key) ? list.filter((x) => x !== key) : [...list, key]
}
</script>
<template>
  <div class="landscape-controls">
    <div>
      <label v-for="k in ornaments" :key="k"
        ><input
          type="checkbox"
          :checked="!options.hidden.includes(k)"
          @change="update({ hidden: toggle(options.hidden, k) })"
        />{{ label(k) }}</label
      >
    </div>
    <div>
      <strong>{{ label('motion') }}</strong>
      <label v-for="k in motions" :key="k"
        ><input
          type="checkbox"
          :checked="!options.stopped.includes(k)"
          @change="update({ stopped: toggle(options.stopped, k) })"
        />{{ label(k) }}</label
      >
    </div>
    <div>
      <label v-for="k in ['title', 'verse', 'second', 'seal', 'ink'] as const" :key="k"
        >{{ label(k)
        }}<input
          :type="k === 'ink' ? 'color' : 'text'"
          :maxlength="k === 'seal' ? 4 : k === 'title' ? 10 : 8"
          :value="options[k]"
          @input="update({ [k]: ($event.target as HTMLInputElement).value })"
      /></label>
    </div>
    <section>
      <label v-for="([min, max, initial], k) in ranges" :key="k"
        >{{ label(k)
        }}<input
          type="range"
          :min="min"
          :max="max"
          :value="options.values[k] ?? initial"
          @input="
            update({
              values: { ...options.values, [k]: ($event.target as HTMLInputElement).valueAsNumber }
            })
          "
        /><output>{{ options.values[k] ?? initial }}%</output></label
      >
    </section>
  </div>
</template>
<style scoped>
.landscape-controls {
  display: grid;
  gap: 12px;
  margin-block: 14px;
}
.landscape-controls div,
label {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.landscape-controls div {
  gap: 10px;
}
section {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 8px 22px;
}
input[type='checkbox'],
input[type='color'] {
  appearance: auto;
  width: 16px;
  height: 16px;
  cursor: pointer;
}
input[type='color'] {
  width: 34px;
  height: 24px;
}
input {
  accent-color: var(--accent);
}
input[type='text'] {
  width: 8em;
  border: 1px solid var(--control-border);
  border-radius: 5px;
  background: var(--control-bg);
  padding: 4px;
}
input[type='range'] {
  min-width: 60px;
  width: 0;
  flex: 1;
}
output {
  min-width: 4ch;
  text-align: right;
}
</style>
