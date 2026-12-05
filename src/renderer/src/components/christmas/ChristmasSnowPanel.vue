<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Snowflake, X } from '@lucide/vue'
import Button from '@renderer/components/ui/Button.vue'
import RangeSlider from '@renderer/components/ui/RangeSlider.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import { PLOW_LIVERIES } from './snow/snow-renderer'
import {
  EFFECT_LIMITS,
  LIGHT_PALETTES,
  requestChristmasAction,
  resetChristmasEffects,
  useChristmasEffects,
  type ChristmasEffectAction
} from './snow/snow-settings'

const { t } = useI18n()
const settings = useChristmasEffects()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const viewport = ref({ width: window.innerWidth, height: window.innerHeight })
const position = ref<{ x: number; y: number } | null>(null)
const dragging = ref(false)
const BUTTON_SIZE = 34
const EDGE = 12
const GAP = 10
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value))

const anchor = computed(() => {
  const { width, height } = viewport.value
  return {
    x: clamp(position.value?.x ?? width - BUTTON_SIZE - 16, EDGE, width - BUTTON_SIZE - EDGE),
    y: clamp(position.value?.y ?? (height - BUTTON_SIZE) / 2, EDGE, height - BUTTON_SIZE - EDGE)
  }
})
const anchorStyle = computed(() => ({ left: `${anchor.value.x}px`, top: `${anchor.value.y}px` }))
const cardStyle = computed(() => {
  const { width, height } = viewport.value
  const { x, y } = anchor.value
  const cardWidth = Math.min(300, width - 2 * EDGE)
  const cardHeight = Math.min(600, height * 0.78)
  const left = x - GAP - cardWidth >= EDGE ? x - GAP - cardWidth : x + BUTTON_SIZE + GAP
  const center = clamp(y + BUTTON_SIZE / 2, EDGE + cardHeight / 2, height - EDGE - cardHeight / 2)
  return { left: `${clamp(left, EDGE, width - cardWidth - EDGE) - x}px`, top: `${center - y}px`, width: `${cardWidth}px` }
})
let drag: { pointerId: number; startX: number; startY: number; x: number; y: number } | null = null
let suppressClick = false

const actions: Array<{ id: ChristmasEffectAction; label: string }> = [
  { id: 'santa', label: 'actionSanta' },
  { id: 'snowman', label: 'actionSnowman' },
  { id: 'burst', label: 'actionBurst' },
  { id: 'shake', label: 'actionShake' },
  { id: 'plow', label: 'actionPlow' },
  { id: 'clear', label: 'actionClear' }
]

const percent = (value: number): string => `${Math.round(value * 100)}%`

function onTogglePointerDown(event: PointerEvent): void {
  if (!event.isPrimary || event.button !== 0) return
  suppressClick = false
  drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, ...anchor.value }
  const button = event.currentTarget as HTMLButtonElement
  button.setPointerCapture(event.pointerId)
}

function onTogglePointerMove(event: PointerEvent): void {
  if (drag?.pointerId !== event.pointerId) return
  const dx = event.clientX - drag.startX
  const dy = event.clientY - drag.startY
  if (!dragging.value && Math.hypot(dx, dy) < 5) return
  dragging.value = true
  position.value = {
    x: clamp(drag.x + dx, EDGE, viewport.value.width - BUTTON_SIZE - EDGE),
    y: clamp(drag.y + dy, EDGE, viewport.value.height - BUTTON_SIZE - EDGE)
  }
}

function onTogglePointerEnd(event: PointerEvent): void {
  if (drag?.pointerId !== event.pointerId) return
  suppressClick = dragging.value
  dragging.value = false
  drag = null
}

function onToggleClick(event: MouseEvent): void {
  if (suppressClick && event.detail > 0) {
    suppressClick = false
    return
  }
  open.value = !open.value
}

function onResize(): void {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}

function onDocumentPointer(event: PointerEvent): void {
  if (open.value && root.value && !root.value.contains(event.target as Node)) open.value = false
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) open.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointer)
  document.addEventListener('keydown', onKey)
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointer)
  document.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div
    ref="root"
    class="xmas-snow-panel no-drag"
    data-snow-control
    data-testid="christmas-snow-panel"
    :style="anchorStyle"
  >
    <button
      type="button"
      class="xmas-snow-panel__toggle"
      data-testid="christmas-snow-panel-toggle"
      :aria-label="t('christmasEffects.open')"
      :title="t('christmasEffects.open')"
      :aria-expanded="open"
      :data-dragging="dragging"
      @pointerdown="onTogglePointerDown"
      @pointermove="onTogglePointerMove"
      @pointerup="onTogglePointerEnd"
      @pointercancel="onTogglePointerEnd"
      @lostpointercapture="onTogglePointerEnd"
      @click="onToggleClick"
    >
      <Snowflake class="size-[18px]" :stroke-width="1.8" aria-hidden="true" />
    </button>
    <section
      v-if="open"
      class="xmas-snow-panel__card"
      role="dialog"
      :aria-label="t('christmasEffects.title')"
      data-testid="christmas-snow-panel-card"
      :style="cardStyle"
    >
      <header class="xmas-snow-panel__header">
        <h2>{{ t('christmasEffects.title') }}</h2>
        <button
          type="button"
          class="xmas-snow-panel__close"
          :aria-label="t('christmasEffects.close')"
          @click="open = false"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </header>

      <h3>{{ t('christmasEffects.sectionSnow') }}</h3>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.snowfall') }}</span>
        <Switch v-model="settings.snowfall" :label="t('christmasEffects.snowfall')" />
      </label>
      <div class="xmas-slider">
        <span>{{ t('christmasEffects.intensity') }}</span>
        <RangeSlider
          v-model="settings.intensity"
          :label="t('christmasEffects.intensity')"
          :min="EFFECT_LIMITS.intensity[0]"
          :max="EFFECT_LIMITS.intensity[1]"
          :step="10"
          :disabled="!settings.snowfall"
        />
      </div>
      <div class="xmas-slider">
        <span>{{ t('christmasEffects.flakeSize') }}</span>
        <RangeSlider
          v-model="settings.flakeSize"
          :label="t('christmasEffects.flakeSize')"
          :min="EFFECT_LIMITS.flakeSize[0]"
          :max="EFFECT_LIMITS.flakeSize[1]"
          :step="0.05"
          :value-text="percent(settings.flakeSize)"
        />
      </div>
      <div class="xmas-slider">
        <span>{{ t('christmasEffects.wind') }}</span>
        <RangeSlider
          v-model="settings.wind"
          :label="t('christmasEffects.wind')"
          :min="EFFECT_LIMITS.wind[0]"
          :max="EFFECT_LIMITS.wind[1]"
          :step="0.05"
          :value-text="percent(settings.wind)"
        />
      </div>
      <div class="xmas-slider">
        <span>{{ t('christmasEffects.driftDepth') }}</span>
        <RangeSlider
          v-model="settings.driftDepth"
          :label="t('christmasEffects.driftDepth')"
          :min="EFFECT_LIMITS.driftDepth[0]"
          :max="EFFECT_LIMITS.driftDepth[1]"
          :step="1"
          :value-text="`${Math.round(settings.driftDepth)} px`"
        />
      </div>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.snowOnPanels') }}</span>
        <Switch v-model="settings.snowOnPanels" :label="t('christmasEffects.snowOnPanels')" />
      </label>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.snowballs') }}</span>
        <Switch v-model="settings.snowballs" :label="t('christmasEffects.snowballs')" />
      </label>

      <h3>{{ t('christmasEffects.sectionFestive') }}</h3>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.lights') }}</span>
        <Switch v-model="settings.lights" :label="t('christmasEffects.lights')" />
      </label>
      <div class="xmas-row">
        <span>{{ t('christmasEffects.lightPalette') }}</span>
        <div class="xmas-swatches" role="radiogroup" :aria-label="t('christmasEffects.lightPalette')">
          <button
            v-for="(palette, index) in LIGHT_PALETTES"
            :key="index"
            type="button"
            role="radio"
            class="xmas-swatch"
            :aria-checked="settings.lightPalette === index"
            :aria-label="t(`christmasEffects.palette${index}`)"
            :title="t(`christmasEffects.palette${index}`)"
            :style="{ background: `conic-gradient(${palette.join(', ')}, ${palette[0]})` }"
            @click="settings.lightPalette = index"
          >
            <Check
              v-if="settings.lightPalette === index"
              aria-hidden="true"
              class="xmas-swatch__check"
              data-testid="christmas-swatch-selected"
            />
          </button>
        </div>
      </div>
      <div class="xmas-slider">
        <span>{{ t('christmasEffects.twinkle') }}</span>
        <RangeSlider
          v-model="settings.twinkle"
          :label="t('christmasEffects.twinkle')"
          :min="EFFECT_LIMITS.twinkle[0]"
          :max="EFFECT_LIMITS.twinkle[1]"
          :step="0.05"
          :value-text="percent(settings.twinkle)"
          :disabled="!settings.lights"
        />
      </div>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.trees') }}</span>
        <Switch v-model="settings.trees" :label="t('christmasEffects.trees')" />
      </label>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.santa') }}</span>
        <Switch v-model="settings.santa" :label="t('christmasEffects.santa')" />
      </label>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.sleighBells') }}</span>
        <Switch v-model="settings.sleighBells" :label="t('christmasEffects.sleighBells')" />
      </label>
      <label class="xmas-row">
        <span>{{ t('christmasEffects.autoPlow') }}</span>
        <Switch v-model="settings.autoPlow" :label="t('christmasEffects.autoPlow')" />
      </label>
      <div class="xmas-row">
        <span>{{ t('christmasEffects.plowLivery') }}</span>
        <div class="xmas-swatches" role="radiogroup" :aria-label="t('christmasEffects.plowLivery')">
          <button
            v-for="(livery, index) in PLOW_LIVERIES"
            :key="index"
            type="button"
            role="radio"
            class="xmas-swatch"
            :aria-checked="settings.plowLivery === index"
            :aria-label="t(`christmasEffects.livery${index}`)"
            :title="t(`christmasEffects.livery${index}`)"
            :style="{ background: `linear-gradient(135deg, ${livery.body} 55%, ${livery.blade} 55%)` }"
            @click="settings.plowLivery = index"
          >
            <Check
              v-if="settings.plowLivery === index"
              aria-hidden="true"
              class="xmas-swatch__check"
              data-testid="christmas-swatch-selected"
            />
          </button>
        </div>
      </div>

      <h3>{{ t('christmasEffects.sectionActions') }}</h3>
      <div class="xmas-actions">
        <Button
          v-for="action in actions"
          :key="action.id"
          size="sm"
          :data-testid="`christmas-action-${action.id}`"
          @click="requestChristmasAction(action.id)"
        >
          {{ t(`christmasEffects.${action.label}`) }}
        </Button>
      </div>
      <p class="xmas-hint">{{ t('christmasEffects.hint') }}</p>
      <footer class="xmas-footer">
        <Button size="sm" variant="ghost" @click="resetChristmasEffects()">
          {{ t('christmasEffects.reset') }}
        </Button>
        <span>{{ t('christmasEffects.credit') }}</span>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.xmas-snow-panel {
  position: absolute;
  z-index: 47;
}

.xmas-snow-panel__toggle {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid rgb(246 196 83 / 0.38);
  border-radius: 999px;
  color: #f4f8ff;
  background: radial-gradient(circle at 35% 30%, rgb(66 118 196 / 0.95), rgb(10 28 64 / 0.92));
  box-shadow:
    0 6px 18px rgb(0 6 22 / 0.4),
    0 0 14px rgb(160 210 255 / 0.25);
  opacity: 0.78;
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-fast) var(--ease-out);
}

.xmas-snow-panel__toggle:hover,
.xmas-snow-panel__toggle[aria-expanded='true'] {
  opacity: 1;
  transform: rotate(30deg);
}

.xmas-snow-panel__toggle[data-dragging='true'] {
  cursor: grabbing;
}

.xmas-snow-panel__toggle:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.xmas-snow-panel__card {
  position: absolute;
  max-height: min(600px, 78vh);
  overflow-y: auto;
  padding: 12px 14px 12px;
  border: 1px solid rgb(246 196 83 / 0.22);
  border-radius: 14px;
  color: var(--text-primary);
  background: linear-gradient(180deg, rgb(10 24 52 / 0.96), rgb(6 16 36 / 0.97));
  box-shadow: 0 18px 48px rgb(0 4 16 / 0.5);
  transform: translateY(-50%);
  backdrop-filter: blur(14px);
}

.xmas-snow-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.xmas-snow-panel__header h2 {
  font-size: 14px;
  font-weight: 600;
}

.xmas-snow-panel__close {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  color: var(--text-secondary);
}

.xmas-snow-panel__close:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

h3 {
  margin: 12px 0 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #f6c453;
}

.xmas-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 30px;
  font-size: 12.5px;
}

.xmas-slider {
  display: grid;
  font-size: 12.5px;
}

.xmas-slider > span {
  margin-top: 4px;
}

.xmas-swatches {
  display: flex;
  gap: 6px;
}

.xmas-swatch {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 2px solid transparent;
  border-radius: 999px;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.25);
}

.xmas-swatch[aria-checked='true'] {
  border-color: #f6c453;
  box-shadow: 0 0 0 2px #0a1833, 0 0 0 3px #f6c453;
}

.xmas-swatch__check {
  width: 13px;
  height: 13px;
  padding: 1px;
  border-radius: 50%;
  background: #0a1833;
  color: #fff;
  stroke-width: 3px;
}

.xmas-swatch:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.xmas-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.xmas-hint {
  margin-top: 10px;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--text-secondary);
}

.xmas-footer {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-top: 8px;
  font-size: 11px;
  color: var(--text-tertiary, var(--text-secondary));
}
</style>
