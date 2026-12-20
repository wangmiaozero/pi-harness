<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  journalOptions,
  saveJournal,
  scrollLayers,
  scrollEffects,
  scrollRanges,
  ranges,
  layers,
  effects,
  fields,
  modes,
  rotation,
  type Journal,
  type Preferences
} from '@renderer/utils/journal'
const props = defineProps<{ packId: string; config: Journal; season: string }>()
const { t } = useI18n()
const scene = computed(() => journalOptions(props.packId, props.config, props.season))
const p = computed(() => scene.value.prefs)
function change(patch: Partial<Preferences>) {
  saveJournal(props.packId, { ...p.value, ...patch })
}
const label = (k: string) => {
  if (scene.value.scroll) {
    const units: Record<string, string> = {
      moonSize: 'sun size',
      moonLight: 'sun brightness',
      moonOpacity: 'sun opacity',
      moonX: 'sun X',
      moonY: 'sun Y',
      branchSize: 'plum size',
      leafSize: 'leaf size',
      leafOpacity: 'leaf opacity',
      petal: 'leaf ink'
    }
    const names = [
      'sun',
      'village',
      'pine',
      'plum',
      'stamp',
      'leaf',
      'wind',
      ...scrollLayers,
      ...scrollEffects
    ]
    return (units[k] ?? k)
      .split(' ')
      .map((word) =>
        names.includes(word)
          ? t(`settings.scroll.${word}`)
          : ['X', 'Y'].includes(word)
            ? word
            : ['size', 'opacity', 'brightness', 'ink'].includes(word) && units[k]
              ? t(`settings.landscape${word[0]!.toUpperCase() + word.slice(1)}`)
              : t(`settings.journal.${word}`)
      )
      .join(' ')
  }
  return t(`settings.journal.${k}`)
}
const controls = computed(() =>
  scene.value.scroll ? [...layers.filter((k) => k !== 'map'), ...scrollLayers] : layers
)
const sliders = computed(() => (scene.value.scroll ? { ...ranges, ...scrollRanges } : ranges))
</script>
<template>
  <div class="journal-options">
    <section>
      <label
        >{{ label('mode')
        }}<select
          data-testid="journal-mode"
          :value="p.mode"
          @change="
            change({
              mode: ($event.target as HTMLSelectElement).value as Preferences['mode'],
              values: {},
              motion: {},
              visible: {}
            })
          "
        >
          <option v-for="item in modes" :key="item" :value="item">
            {{ label(item === 'ink' ? 'inkMode' : item) }}
          </option>
        </select></label
      >
      <label
        >{{ label('rotation')
        }}<select
          data-testid="journal-rotation"
          :value="p.rotation"
          @change="
            change({
              rotation: ($event.target as HTMLSelectElement).value as Preferences['rotation']
            })
          "
        >
          <option v-for="item in rotation" :key="item" :value="item">{{ label(item) }}</option>
        </select></label
      >
      <label class="source"
        >{{ label('verse')
        }}<select
          data-testid="journal-verse"
          :value="p.index"
          @change="
            change({ index: Number(($event.target as HTMLSelectElement).value), rotation: 'fixed' })
          "
        >
          <option v-for="(item, i) in config.verses" :key="i" :value="i">
            {{ item.author }} · {{ item.work }} — {{ item.text }}
          </option>
        </select></label
      >
    </section>
    <section>
      <template v-if="scene.scroll"
        ><label v-for="k in ['lantern', 'stamp'] as const" :key="k"
          >{{ label(k)
          }}<input
            type="text"
            :maxlength="k === 'lantern' ? 3 : 6"
            :value="p[k]"
            @input="change({ [k]: ($event.target as HTMLInputElement).value })" /></label
      ></template>
      <template v-for="(max, k) in fields" :key="k">
        <label v-if="p.rotation === 'custom' || ['title', 'seal', 'motto'].includes(k)"
          >{{ label(k)
          }}<textarea
            v-if="k === 'text'"
            :maxlength="max"
            :value="p[k]"
            @input="change({ [k]: ($event.target as HTMLTextAreaElement).value })" /><input
            v-else
            type="text"
            :maxlength="max"
            :value="p[k]"
            @input="change({ [k]: ($event.target as HTMLInputElement).value })"
        /></label>
      </template>
      <label v-for="k in ['ink', 'petal'] as const" :key="k"
        >{{ label(k)
        }}<input
          type="color"
          :value="p[k]"
          @input="change({ [k]: ($event.target as HTMLInputElement).value })"
      /></label>
    </section>
    <section>
      <label v-for="k in ['vertical', 'serif'] as const" :key="k"
        ><input type="checkbox" :checked="p[k]" @change="change({ [k]: !p[k] })" />{{
          label(k)
        }}</label
      >
      <label v-for="k in controls" :key="k"
        ><input
          type="checkbox"
          :checked="scene.show(k)"
          @change="change({ visible: { ...p.visible, [k]: !scene.show(k) } })"
        />{{ label(k) }}</label
      >
    </section>
    <section>
      <strong>{{ t('settings.landscapeMotion') }}</strong>
      <label v-for="k in scene.scroll ? [...effects, ...scrollEffects] : effects" :key="k"
        ><input
          type="checkbox"
          :checked="scene.run(k)"
          @change="change({ motion: { ...p.motion, [k]: !scene.run(k) } })"
        />{{ label(k) }}</label
      >
    </section>
    <section class="sliders">
      <label
        v-for="([min, max], k) in sliders"
        v-show="!scene.scroll || !String(k).startsWith('map')"
        :key="k"
        >{{ label(k)
        }}<input
          type="range"
          :data-journal-range="k"
          :min="min"
          :max="max"
          :value="scene.values[k]"
          @input="
            change({
              values: { ...p.values, [k]: ($event.target as HTMLInputElement).valueAsNumber }
            })
          "
        /><output>{{ scene.values[k] }}</output></label
      >
    </section>
  </div>
</template>
<style scoped>
section {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  padding: 12px 0;
  border-top: 1px solid var(--border-default);
  font-size: 12px;
}
label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
select,
textarea,
input[type='text'] {
  background: var(--control-bg);
  border: 1px solid var(--control-border);
  border-radius: 6px;
  padding: 5px;
  min-width: 0;
  max-width: 100%;
}
input {
  accent-color: var(--accent);
}
.source {
  width: 100%;
}
.sliders {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}
.sliders input {
  flex: 1;
  min-width: 60px;
  width: 80px;
}
output {
  min-width: 26px;
}
</style>
