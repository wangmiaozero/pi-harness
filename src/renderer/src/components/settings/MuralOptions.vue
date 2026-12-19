<script setup lang="ts">
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  casts,
  finishes,
  muralFonts,
  muralGroups,
  muralRanges,
  type Mural,
  type MuralEdits,
  type MuralRange
} from '@shared/market/mural'
import { muralOptions } from '@renderer/utils/mural'
const props = defineProps<{ config: Mural; preset: string; edits?: MuralEdits }>()
const emit = defineEmits<{ change: [edits: MuralEdits] }>()
const { t } = useI18n()
const label = (key: string) => t(`settings.mural.${key}`)
const p = computed(() => muralOptions(props.config, props.preset, props.edits))
const ranges = {
  frame: ['flagSize', 'flagX', 'flagY', 'flagSpeed', 'amplitude', 'flagOpacity'],
  figures: ['scale', 'x', 'y', 'opacity', 'castX', 'castY', 'leftSize', 'leftX', 'leftY'],
  transit: ['velocity', 'interval', 'airCount', 'airSpeed', 'altitude', 'rotation'],
  garden: ['flock', 'birdSpeed'],
  lettering: ['fontSize', 'spacing', 'leading', 'textX', 'textY', 'textOpacity'],
  display: [
    'brightness',
    'saturation',
    'mask',
    'panel',
    'tint',
    'grain',
    'strength',
    'speed',
    'density'
  ]
} as const satisfies Record<keyof typeof muralGroups, readonly MuralRange[]>
const expanded = reactive(new Set<string>(['lettering']))
function rememberSection(section: string, event: Event) {
  if ((event.currentTarget as HTMLDetailsElement).open) expanded.add(section)
  else expanded.delete(section)
}
const choices = { cast: casts, finish: finishes, font: muralFonts }
const fields = ['title', 'subtitle', 'caption'] as const
const colors = ['ink', 'trim'] as const
function change(patch: MuralEdits) {
  emit('change', { ...props.edits, ...patch })
}
</script>
<template>
  <div class="mural-options">
    <details
      v-for="(keys, section) in muralGroups"
      :key="section"
      :data-section="section"
      :open="expanded.has(section)"
      @toggle="rememberSection(section, $event)"
    >
      <summary>{{ label(section) }}</summary>
      <div class="fields">
        <template v-if="section === 'lettering'">
          <label v-for="field in fields" :key="field" class="wide"
            >{{ label(field) }}
            <input
              type="text"
              :data-field="field"
              :maxlength="field === 'title' ? 40 : 96"
              :value="p[field]"
              @input="
                change({
                  [field]: ($event.target as HTMLInputElement).value.replace(
                    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
                    ''
                  ),
                  ...(field === 'caption' ? { line: -1 } : {})
                })
              "
            />
          </label>
          <label class="wide"
            >{{ label('lines') }}
            <select
              data-field="line"
              :value="p.line"
              @change="change({ line: Number(($event.target as HTMLSelectElement).value) })"
            >
              <option value="-1">{{ label('caption') }}</option>
              <optgroup
                v-for="classic in [true, false]"
                :key="String(classic)"
                :label="label(classic ? 'classic' : 'original')"
              >
                <template v-for="(item, i) in config.lines" :key="i">
                  <option v-if="!!item.source === classic" :value="i">
                    {{ item.text }} {{ item.source }}
                  </option>
                </template>
              </optgroup>
            </select>
          </label>
          <label v-for="field in colors" :key="field"
            >{{ label(field)
            }}<input
              type="color"
              :value="p[field]"
              @input="change({ [field]: ($event.target as HTMLInputElement).value })"
          /></label>
        </template>
        <template v-for="(items, field) in choices" :key="field">
          <label v-if="section === (field === 'font' ? 'lettering' : 'figures')"
            >{{ label(field) }}
            <select
              :data-field="field"
              :value="p[field]"
              @change="change({ [field]: ($event.target as HTMLSelectElement).value })"
            >
              <option v-for="item in items" :key="item" :value="item">{{ label(item) }}</option>
            </select>
          </label>
        </template>
        <label v-for="key in keys" :key="key">
          <input
            type="checkbox"
            :checked="p.switches[key]"
            :data-control="key"
            @change="change({ switches: { ...edits?.switches, [key]: !p.switches[key] } })"
          />
          {{ label(key) }}
        </label>
        <label v-for="key in ranges[section]" :key="key" class="range">
          <span>{{ label(key) }}</span>
          <input
            type="range"
            :data-control="key"
            :value="p.values[key]"
            :min="muralRanges[key][0]"
            :max="muralRanges[key][1]"
            @input="
              change({
                values: {
                  ...edits?.values,
                  [key]: ($event.target as HTMLInputElement).valueAsNumber
                }
              })
            "
          />
          <output>{{ p.values[key] }}</output>
        </label>
      </div>
    </details>
  </div>
</template>
<style scoped>
details {
  border-top: 1px solid var(--border-default);
}
summary {
  padding: 12px 4px;
  cursor: pointer;
  font-weight: 650;
  color: var(--accent);
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 245px), 1fr));
  gap: 12px 24px;
  padding: 4px 5px 18px;
}
label {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.wide {
  grid-column: 1/-1;
}
select,
input[type='text'] {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--control-border);
  border-radius: 6px;
  background: var(--control-bg);
  padding: 6px;
}
input,
select {
  appearance: auto;
  accent-color: var(--accent);
}
input[type='checkbox'] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}
input[type='color'] {
  width: 36px;
  height: 24px;
}
input[type='range'] {
  min-width: 40px;
  flex: 1;
  width: 80px;
}
output {
  width: 32px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
