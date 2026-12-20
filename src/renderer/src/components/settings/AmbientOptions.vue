<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { preferences } from '@renderer/utils/ambience'
import type { ThemeScene } from '@shared/market/theme-scene'
const props = defineProps<{ scene: ThemeScene; pack: string; mini?: boolean }>()
const o = preferences(props.pack, props.scene)
const { t, locale } = useI18n()
const label = (key: string) => t(`settings.ambient${key[0]!.toUpperCase()}${key.slice(1)}`)
const sliders = [
  'density',
  'speed',
  'length',
  'wind',
  'brightness',
  'saturation',
  'glass',
  'blur',
  'glow'
] as const
const flags = [
  'beads',
  'trails',
  'mist',
  'leaves',
  'steam',
  'flame',
  'flash',
  'still',
  'focus',
  'title'
] as const
</script>
<template>
  <div class="ambient-options">
    <label v-if="scene.audio"
      >{{ label('mode')
      }}<select v-model="o.mode" data-testid="ambient-mode">
        <option v-for="key in ['full', 'compact', 'icon', 'hidden']" :key="key" :value="key">
          {{ label(key) }}
        </option>
      </select></label
    >
    <label v-if="scene.audio"><input v-model="o.left" type="checkbox" />{{ label('left') }}</label>
    <template v-if="scene.weather">
      <label
        >{{ label('weather')
        }}<select v-model="o.weather" data-testid="ambient-weather">
          <option
            v-for="key in scene.weather.river
              ? ['light', 'medium', 'spring', 'heavy', 'storm']
              : ['light', 'medium', 'heavy', 'storm']"
            :key="key"
            :value="key"
          >
            {{
              scene.weather.river?.labels[key]?.[locale] ??
              scene.weather.river?.labels[key]?.['en-US'] ??
              label(key)
            }}
          </option>
        </select></label
      >
      <label v-if="scene.audio"
        ><input v-model="o.link" type="checkbox" />{{ label('link') }}</label
      >
      <template v-if="!mini">
        <label v-for="r in scene.weather.regions" :key="r.id"
          ><input
            :checked="!o.hidden.includes(r.id)"
            type="checkbox"
            :data-object="r.id"
            @change="
              o.hidden = o.hidden.includes(r.id)
                ? o.hidden.filter((id) => id !== r.id)
                : [...o.hidden, r.id]
            "
          />{{ r.name[locale] ?? r.name['en-US'] }}</label
        >
        <template v-for="r in scene.weather.regions" :key="'move-' + r.id">
          <template v-if="r.outline">
            <label
              >{{ r.name[locale] ?? r.name['en-US'] }} ↔<input
                v-model.number="o.offset"
                min="-12"
                max="1"
                type="range"
            /></label>
            <label
              >{{ r.name[locale] ?? r.name['en-US'] }} ↕<input
                v-model.number="o.vertical"
                min="-1"
                max="6"
                type="range"
            /></label>
          </template>
        </template>
        <template v-if="!scene.weather.river">
          <label v-for="key in ['rainOpacity', 'warmth'] as const" :key="key">
            {{ label(key) }}<input v-model.number="o[key]" type="range" />{{ o[key] }}
          </label>
        </template>
        <label v-for="key in sliders" :key="key"
          >{{ label(key) }}<input v-model.number="o[key]" type="range" />{{ o[key] }}</label
        >
        <label
          v-for="key in flags.filter(
            (k) => !scene.weather?.river || !['beads', 'trails', 'steam'].includes(k)
          )"
          :key="key"
          ><input v-model="o[key]" type="checkbox" :data-testid="'ambient-' + key" />{{
            label(key)
          }}</label
        >
        <label>{{ label('heading') }}<input v-model="o.heading" maxlength="32" /></label>
        <template v-if="!scene.weather.river">
          <label
            v-if="
              scene.items.some((i) => i.id === 'day') && scene.items.some((i) => i.id === 'night')
            "
            ><input v-model="o.clock" type="checkbox" />{{ label('clock') }}</label
          >
          <label><input v-model="o.quiet" type="checkbox" />{{ label('quiet') }}</label>
          <label>{{ label('opacity') }}<input v-model.number="o.opacity" type="range" /></label>
          <label>{{ label('heading') }} ↔<input v-model.number="o.position" type="range" /></label>
          <label>{{ label('heading') }} α<input v-model.number="o.ink" type="range" /></label>
          <label
            >{{ label('heading') }} Aa<input
              v-model.number="o.fontSize"
              type="range"
              min="18"
              max="58"
          /></label>
          <label
            >{{ label('heading') }}<input v-model="o.color" type="color" /><select v-model="o.font">
              <option v-for="font in ['KaiTi', 'serif', 'sans-serif', 'monospace']" :key="font">
                {{ font }}
              </option>
            </select></label
          >
        </template>
        <label>{{ label('subtitle') }}<input v-model="o.subtitle" maxlength="64" /></label>
      </template>
    </template>
  </div>
</template>
<style scoped>
.ambient-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 10px;
  font-size: 13px;
}
label {
  display: flex;
  gap: 8px;
  align-items: center;
}
input,
select {
  appearance: auto;
  min-width: 0;
  accent-color: var(--accent);
}
select,
input:not([type]) {
  background: var(--control-bg);
  border-radius: 6px;
  padding: 4px 6px;
}
input:not([type='checkbox']) {
  flex: 1;
}
</style>
