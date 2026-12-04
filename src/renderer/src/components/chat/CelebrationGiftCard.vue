<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { BookmarkCheck, Brain, LoaderCircle, X } from '@lucide/vue'
import { callApi, getApi } from '@renderer/composables/useApi'
import Button from '@renderer/components/ui/Button.vue'
import { resolveAppLocale } from '@shared/constants/language'
import type {
  GiftCollectible,
  GiftGreeting,
  GenerateGiftInput,
  GiftOccasion
} from '@shared/workspace/celebration-gift'
import GiftBoxArt from './GiftBoxArt.vue'
import { GIFT_FIREWORK_PALETTES, GIFT_UNBOX_BURST_MS, playFireworks } from './gift-fireworks'

const props = defineProps<{ occasion: GiftOccasion; message: string; model?: GenerateGiftInput['model'] }>()
defineEmits<{ dismiss: [] }>()
const { t, locale } = useI18n()
const textKey = computed(() => `celebrationGift.${props.occasion}`)
const heading = ref<HTMLElement | null>(null)
type GiftState =
  | { phase: 'checking' | 'preparing' | 'failed' }
  | { phase: 'sealed'; greeting: GiftGreeting }
  | { phase: 'opened'; greeting: GiftGreeting; collected?: GiftCollectible }
const gift = ref<GiftState>({ phase: 'checking' })
const opened = computed(() => (gift.value.phase === 'opened' ? gift.value : null))
const saving = ref(false)
const saveFailed = ref(false)
const unboxing = ref(false)
const fireworks = ref(false)
const fireworksCanvas = ref<HTMLCanvasElement | null>(null)
const burstDelay = `${GIFT_UNBOX_BURST_MS}ms`
let stopFireworks: (() => void) | undefined

onMounted(prepare)
onBeforeUnmount(() => stopFireworks?.())

async function prepare() {
  gift.value = { phase: 'checking' }
  const selectedModel = props.model ? { ...props.model } : undefined
  const { occasion, message } = props
  const language = resolveAppLocale('auto', locale.value)
  try {
    const collected = await callApi(() => getApi().celebrationGift.get(occasion))
    if (collected) {
      gift.value = { phase: 'opened', greeting: collected, collected }
      return
    }
    gift.value = { phase: 'preparing' }
    const greeting = await callApi(() =>
      getApi().celebrationGift.generate({ occasion, locale: language, model: selectedModel, message })
    )
    gift.value = greeting ? { phase: 'sealed', greeting } : { phase: 'failed' }
  } catch {
    gift.value = { phase: 'failed' }
  }
}

async function open() {
  if (gift.value.phase !== 'sealed') return
  const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  gift.value = { phase: 'opened', greeting: gift.value.greeting }
  unboxing.value = animate
  fireworks.value = animate
  await nextTick()
  heading.value?.focus({ preventScroll: true })
  if (!fireworksCanvas.value) return
  stopFireworks = playFireworks(fireworksCanvas.value, GIFT_FIREWORK_PALETTES[props.occasion], {
    startDelay: GIFT_UNBOX_BURST_MS,
    onDone: () => {
      stopFireworks = undefined
      fireworks.value = false
    }
  })
}

async function save() {
  const value = opened.value
  if (!value || value.collected || saving.value) return
  saving.value = true
  saveFailed.value = false
  try {
    const { title, note } = value.greeting
    const collected = await callApi(() => getApi().celebrationGift.save(props.occasion, { title, note }))
    gift.value = { phase: 'opened', greeting: collected, collected }
  } catch {
    saveFailed.value = true
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <p
    v-if="gift.phase === 'preparing'"
    role="status"
    data-testid="celebration-gift-thinking"
    class="my-3 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]"
  >
    <Brain aria-hidden="true" class="size-4 motion-safe:animate-pulse" />
    {{ t(`${textKey}.thinking`) }}
  </p>
  <div v-else-if="gift.phase === 'failed'" class="my-3 space-y-2">
    <p
      role="alert"
      data-testid="celebration-gift-generation-error"
      class="text-[13px] text-[var(--danger)]"
    >
      {{ t(`${textKey}.generationFailed`) }}
    </p>
    <Button size="sm" data-testid="celebration-gift-retry" @click="prepare">
      {{ t('celebrationGift.retry') }}
    </Button>
  </div>
  <article
    v-else-if="gift.phase !== 'checking'"
    class="celebration-gift"
    data-testid="celebration-gift"
    :data-occasion="occasion"
    :data-unboxing="unboxing"
    :style="{ '--gift-burst-delay': burstDelay }"
  >
    <div class="gift-scene" data-testid="celebration-gift-scene" :data-open="Boolean(opened)">
      <p class="gift-brand">Pi-Harness</p>
      <button
        class="gift-dismiss"
        type="button"
        :aria-label="t('common.close')"
        @click="$emit('dismiss')"
      >
        <X aria-hidden="true" :size="17" />
      </button>
      <GiftBoxArt :occasion="occasion" :open="Boolean(opened)" :unboxing="unboxing" />
      <canvas
        v-if="fireworks"
        ref="fireworksCanvas"
        class="gift-fireworks"
        aria-hidden="true"
        data-testid="celebration-gift-fireworks"
      />
      <p class="gift-date">{{ t(`${textKey}.date`) }}</p>
    </div>
    <div class="gift-content">
      <h3
        ref="heading"
        tabindex="-1"
        class="gift-title gift-reveal"
        style="--reveal-order: 0"
        data-testid="celebration-gift-title"
      >
        {{ opened?.greeting.title ?? t(`${textKey}.title`) }}
      </h3>
      <template v-if="opened">
        <p class="gift-edition gift-reveal" style="--reveal-order: 1">
          {{ t(`${textKey}.keepsake`) }}
          <span v-if="opened.collected" class="gift-number">{{ opened.collected.id }}</span>
        </p>
        <p class="gift-note gift-reveal" style="--reveal-order: 2" data-testid="celebration-gift-note">
          {{ opened.greeting.note }}
        </p>
      </template>
      <button
        v-if="!opened"
        class="gift-action gift-action-open"
        type="button"
        data-testid="celebration-gift-open"
        @click="open"
      >
        {{ t('celebrationGift.open') }}
      </button>
      <button
        v-else-if="!opened.collected"
        class="gift-action gift-action-collect gift-reveal"
        style="--reveal-order: 3"
        type="button"
        data-testid="celebration-gift-save"
        :disabled="saving"
        :aria-busy="saving"
        @click="save"
      >
        <LoaderCircle
          v-if="saving"
          aria-hidden="true"
          class="size-4 animate-spin motion-reduce:animate-none"
        />
        {{ t(saving ? 'celebrationGift.saving' : `${textKey}.save`) }}
      </button>
      <p v-else role="status" class="gift-saved" data-testid="celebration-gift-collected">
        <BookmarkCheck aria-hidden="true" class="size-4" />
        {{ t('celebrationGift.saved') }}
      </p>
      <p v-if="saveFailed" role="alert" class="gift-save-error">
        {{ t('celebrationGift.saveFailed') }}
      </p>
    </div>
  </article>
</template>

<style scoped>
.celebration-gift {
  --gift-surface: #211b2b;
  --gift-scene: #1a1340;
  --gift-border: #524056;
  --gift-scene-border: #4a3d61;
  --gift-muted: #d7c4dd;
  --gift-note: #eee1ed;
  --gift-hover: #3b2c3d;
  container-type: inline-size;
  margin-block: 0.85rem;
  padding: clamp(0.65rem, 2vw, 0.95rem);
  border: 1px solid var(--gift-border);
  border-radius: 1.3rem;
  background: var(--gift-surface);
  color: #fff5e9;
  box-shadow: 0 0.5rem 1.5rem #1a0c241f;
  animation: gift-card-in 560ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

.celebration-gift[data-occasion='christmas'] {
  --gift-surface: #17261f;
  --gift-scene: #0c2519;
  --gift-border: #43584a;
  --gift-scene-border: #43584a;
  --gift-muted: #c5d4c8;
  --gift-note: #ecf0e7;
  --gift-hover: #2a3d30;
}

.gift-scene {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid var(--gift-scene-border);
  border-radius: 1rem;
  color: #f8dcaa;
  background: var(--gift-scene);
}

.gift-brand,
.gift-date {
  position: absolute;
  z-index: 1;
  inset-inline: 2.7rem;
  text-align: center;
  line-height: 1.3;
  text-shadow: 0 1px 6px #10091f;
}

.gift-brand {
  top: clamp(0.8rem, 3.2cqi, 1.55rem);
  font-size: clamp(0.7rem, 2.7cqi, 1.15rem);
  font-weight: 650;
  letter-spacing: 0.22em;
  text-transform: uppercase;
}

.gift-date {
  bottom: clamp(0.45rem, 2cqi, 0.95rem);
  font-size: clamp(0.66rem, 2.3cqi, 0.93rem);
  font-weight: 550;
  letter-spacing: 0.15em;
}

.gift-dismiss {
  position: absolute;
  z-index: 1;
  top: 0.5rem;
  inset-inline-end: 0.5rem;
  display: grid;
  width: 2rem;
  height: 2rem;
  place-items: center;
  border-radius: 50%;
}

.gift-dismiss:hover {
  background: #f8dcaa26;
}

.gift-dismiss:focus-visible,
.gift-action:focus-visible {
  outline: 2px solid #f8dcaa;
  outline-offset: 2px;
}

.gift-fireworks {
  position: absolute;
  z-index: 0;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.gift-content {
  display: grid;
  gap: 0.75rem;
  padding-block-start: 0.9rem;
}

.gift-title {
  font-size: clamp(1.05rem, 3.4cqi, 1.35rem);
  font-weight: 650;
  line-height: 1.35;
  text-align: center;
  overflow-wrap: anywhere;
}

.gift-edition {
  color: var(--gift-muted);
  font-size: 0.84rem;
  text-align: center;
}

.gift-number {
  display: inline-block;
  margin-inline-start: 0.45rem;
  color: #f8dcaa;
  font-family: var(--font-mono), monospace;
}

.gift-note {
  margin-block-start: 0.3rem;
  padding: 1rem 0.3rem 0.25rem;
  border-top: 1px solid var(--gift-border);
  color: var(--gift-note);
  font-size: 0.95rem;
  line-height: 1.7;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.celebration-gift[data-unboxing='true'] .gift-reveal {
  animation: gift-reveal 560ms cubic-bezier(0.2, 0.8, 0.2, 1)
    calc(var(--gift-burst-delay) * 0.5 + var(--reveal-order, 0) * 110ms) both;
}

.gift-action,
.gift-saved {
  display: flex;
  width: 100%;
  min-height: 2.5rem;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.45rem 0.9rem;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 0.9rem;
  font-weight: 650;
  text-align: center;
}

.gift-action-open {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  background: #fae5c2;
  color: #2e1d27;
  transition:
    background-color 150ms ease,
    transform 150ms ease;
  animation: gift-pop-in 480ms cubic-bezier(0.2, 1.3, 0.4, 1) 620ms both;
}

.gift-action-open::after {
  position: absolute;
  z-index: -1;
  inset: 0;
  background: linear-gradient(110deg, transparent 35%, #ffffffb3 50%, transparent 65%);
  content: '';
  transform: translateX(-120%);
  animation: gift-shimmer 3.2s ease-in-out 1.4s infinite;
}

.gift-action-open:hover:enabled {
  background: #fff1d9;
  transform: translateY(-1px);
}

.gift-action-collect {
  border-color: #97795d;
  color: #fae5c2;
}

.gift-action-collect:hover:enabled {
  background: var(--gift-hover);
}

.gift-action:disabled {
  opacity: 0.7;
}

.gift-saved {
  color: #f8dcaa;
  animation: gift-stamp 520ms cubic-bezier(0.2, 1.4, 0.4, 1) both;
}

.gift-save-error {
  color: #ffb5b7;
  font-size: 0.84rem;
  text-align: center;
}

@keyframes gift-card-in {
  from {
    opacity: 0;
    transform: translateY(18px) scale(0.97);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes gift-reveal {
  from {
    opacity: 0;
    transform: translateY(12px);
    filter: blur(6px);
  }

  to {
    opacity: 1;
    transform: none;
    filter: none;
  }
}

@keyframes gift-pop-in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes gift-shimmer {
  0% {
    transform: translateX(-120%);
  }

  45%,
  100% {
    transform: translateX(120%);
  }
}

@keyframes gift-stamp {
  0% {
    opacity: 0;
    transform: scale(1.5) rotate(-6deg);
  }

  60% {
    opacity: 1;
    transform: scale(0.95);
  }

  100% {
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .celebration-gift,
  .celebration-gift *,
  .celebration-gift *::after {
    animation: none !important;
    transition: none !important;
  }
}
</style>
