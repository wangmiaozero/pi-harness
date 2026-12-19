<script setup lang="ts">
import { computed, watchEffect, ref } from 'vue'
import { riverOptions, type River } from '@renderer/utils/river'
const props = defineProps<{
  preset?: string
  config: River
  pack: string
  art: boolean
  heading: string
  subtitle: string
}>()
const r = riverOptions(props.pack)
const now = ref(new Date())
watchEffect((clean) => {
  if (!r.daily) return
  now.value = new Date()
  const timer = setInterval(() => (now.value = new Date()), 60000)
  clean(() => clearInterval(timer))
})
const verse = computed(() => {
  const d = now.value
  const list = props.config.verses
  const i = r.daily
    ? Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) % list.length
    : r.poem === -2
      ? (props.config.presets?.[props.preset ?? '']?.verse ?? 0)
      : r.poem
  return i === -1 ? { text: r.custom, work: r.work, author: r.author } : (list[i] ?? list[0]!)
})
</script>
<template>
  <div
    v-if="!r.quiet"
    class="river-verse"
    aria-hidden="true"
    :style="{
      marginLeft: r.shift * 0.15 + '%',
      opacity: r.alpha / 100,
      color: r.ink,
      fontFamily: r.font === 'KaiTi' ? 'Kaiti SC, STKaiti, KaiTi, serif' : r.font
    }"
  >
    <div class="calligraphy">
      <strong :class="{ brush: art }">{{ heading }}</strong><b>{{ r.seal || config.seal }}</b
      ><i v-if="r.cloud" /><small>{{ subtitle }}</small>
    </div>
    <div
      v-if="r.show"
      class="verse"
      :style="{
        writingMode: r.vertical ? 'vertical-rl' : 'horizontal-tb',
        fontSize: (12 + r.size * 0.16) * (verse.text.length > 40 ? 0.73 : 1) + 'px',
        lineHeight: 1.1 + r.line * 0.008,
        letterSpacing: r.spacing * 0.04 + 'px'
      }"
    >
      {{ verse.text
      }}<small v-if="r.signature && (verse.author || verse.work)"
        >——{{ verse.author }}{{ verse.work ? '《' + verse.work + '》' : '' }}</small
      >
    </div>
  </div>
</template>
<style scoped>
.river-verse {
  display: flex;
  align-items: center;
  gap: 2vw;
  pointer-events: none;
  text-shadow:
    0 1px 4px #fff,
    0 0 14px #fff;
  max-width: 67%;
  overflow: hidden;
  max-height: 155px;
}
.calligraphy {
  position: relative;
  white-space: nowrap;
  padding-bottom: 16px;
}
.calligraphy i {
  position: absolute;
  width: 62%;
  height: 32px;
  bottom: -4px;
  left: 10%;
  background: var(--market-skin-cloud) center/100% 100% no-repeat;
  filter: brightness(0.6);
  opacity: 0.7;
}
strong.brush {
  width: clamp(168px, 17vw, 340px);
  aspect-ratio: 3.1;
  background: currentColor;
  mask: var(--market-skin-title) center/contain no-repeat;
  font-size: 0;
  vertical-align: middle;
  transform: none;
}
strong {
  font-size: clamp(30px, 3.8vw, 70px);
  letter-spacing: -0.07em;
  white-space: nowrap;
  display: inline-block;
  transform: skew(-6deg);
}
b {
  display: inline-block;
  writing-mode: vertical-rl;
  border-radius: 35% 20%;
  background: #a52b1f;
  color: #fff3d6;
  text-shadow: none;
  font: 16px serif;
  padding: 4px 2px;
  margin-left: 12px;
  box-shadow: inset 0 0 0 2px #bf5246;
}
small {
  display: block;
  font-size: 13px;
  letter-spacing: 1px;
}
.verse {
  white-space: pre-line;
  max-height: 150px;
  overflow: hidden;
}
@container (max-width:800px) {
  .river-verse {
    display: none;
  }
}
</style>
