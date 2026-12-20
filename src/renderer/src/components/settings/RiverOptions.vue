<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { flags, ranges, riverOptions, type River } from '@renderer/utils/river'
const props = defineProps<{ config: River; pack: string }>()
const o = riverOptions(props.pack)
const { locale } = useI18n()
const label = (k: string) =>
  props.config.labels[k]?.[locale.value] ?? props.config.labels[k]?.['en-US'] ?? k
const typography = ['size', 'line', 'spacing', 'alpha', 'shift'] as const
</script>
<template>
  <div class="river-options">
    <h4>{{ label('decor') }}</h4>
    <label v-for="k in flags" :key="k"
      ><input v-model="o[k]" type="checkbox" :data-river-control="k" />{{ label(k) }}</label
    >
    <label v-for="k in ranges" :key="k"
      >{{ label(k) }}<input v-model.number="o[k]" type="range"
    /></label>
    <h4>{{ label('poem') }}</h4>
    <label
      >{{ label('poem')
      }}<select v-model.number="o.poem">
        <option :value="-2">{{ label('preset') }}</option>
        <option :value="-1">{{ label('custom') }}</option>
        <optgroup
          v-for="modern in [false, true]"
          :key="String(modern)"
          :label="label(modern ? 'modern' : 'poem')"
        >
          <template v-for="(v, i) in config.verses" :key="i"
            ><option v-if="!v.author === modern" :value="i">
              {{ v.text.slice(0, 12) }}
            </option></template
          >
        </optgroup>
      </select></label
    >
    <label><input v-model="o.daily" type="checkbox" />{{ label('daily') }}</label>
    <label><input v-model="o.vertical" type="checkbox" />{{ label('vertical') }}</label>
    <label
      >{{ label('seal') }}<input v-model="o.seal" maxlength="6" :placeholder="config.seal"
    /></label>
    <template v-if="o.poem === -1">
      <label>{{ label('custom') }}<textarea v-model="o.custom" maxlength="128" /></label>
      <label>{{ label('author') }}<input v-model="o.author" maxlength="32" /></label>
      <label>{{ label('work') }}<input v-model="o.work" maxlength="32" /></label>
    </template>
    <label>{{ label('ink') }}<input v-model="o.ink" type="color" /></label>
    <label
      >{{ label('font')
      }}<select v-model="o.font">
        <option>KaiTi</option>
        <option>serif</option>
        <option>sans-serif</option>
      </select></label
    >
    <label v-for="k in typography" :key="k"
      >{{ label(k) }}<input v-model.number="o[k]" type="range"
    /></label>
  </div>
</template>
<style scoped>
.river-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(182px, 1fr));
  gap: 10px;
  font-size: 13px;
  margin: 14px 0;
}
label {
  display: flex;
  gap: 7px;
  align-items: center;
}
h4 {
  font-size: 14px;
  font-weight: 600;
  border-top: 1px solid var(--border-subtle);
  padding-top: 12px;
  grid-column: 1/-1;
}
input,
select,
textarea {
  appearance: auto;
  accent-color: var(--accent);
  min-width: 0;
}
input:not([type='checkbox']),
select,
textarea {
  flex: 1;
  background: var(--control-bg);
  border-radius: 6px;
  padding: 4px;
}
</style>
