<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, Mic, MicOff, Play, Square, X } from '@lucide/vue'
import { capsule, type BarCommand, type Rect } from '@shared/skydive'
import { i18n } from '../i18n'

const t = i18n.global.t
const draft = defineModel<string>({ required: true })
const props = defineProps<{
  busy: boolean
  active: boolean
  muted: boolean
  connecting: boolean
  paused: boolean
  sharing: boolean
  replies: { id: number; text: string }[]
}>()
const emit = defineEmits<{
  request: [command: BarCommand]
  expand: []
  send: [event: KeyboardEvent]
  dismiss: [id: number]
  microphone: []
  stop: []
}>()
const host = ref<HTMLElement>()
const stream = ref<HTMLElement>()
const running = computed(() => props.busy || props.active)
const output = computed(() => running.value || props.sharing || !!props.replies.length)
// Bound the number of independent desktop regions even for very long answers.
function paragraphs(text: string) {
  const parts = text.split(/\n\s*\n/)
  return parts.length <= 4 ? parts : [...parts.slice(0, 3), parts.slice(3).join('\n\n')]
}
let observer: ResizeObserver | undefined
let lastGeometry = ''
let lastThrough: boolean | undefined
let frame = 0

// The native window follows the content, including a scrolled or dismissed reply.
// Measure in unzoomed CSS pixels. The main process applies the window zoom once.
function measure() {
  const el = host.value
  if (!el || !el.offsetWidth) return
  const root = el.getBoundingClientRect()
  const scale = root.width / el.offsetWidth
  const height = Math.min(capsule.maxHeight, Math.max(capsule.height, el.offsetHeight))
  const regions: Rect[] = []
  const viewport = stream.value?.getBoundingClientRect() ?? root
  for (const child of el.querySelectorAll<HTMLElement>('[data-output]')) {
    const box = child.getBoundingClientRect()
    const clip = stream.value?.contains(child) ? viewport : root
    const words = child.closest('.words')?.getBoundingClientRect() ?? clip
    const x = Math.max(0, Math.floor((box.left - root.left) / scale))
    const y = Math.max(0, Math.floor((Math.max(box.top, clip.top, words.top) - root.top) / scale))
    const right = Math.min(el.offsetWidth, Math.ceil((box.right - root.left) / scale))
    const bottom = Math.min(
      height,
      Math.ceil((Math.min(box.bottom, clip.bottom, words.bottom) - root.top) / scale)
    )
    if (right > x && bottom > y) regions.push({ x, y, width: right - x, height: bottom - y })
  }
  const geometry = JSON.stringify([height, regions])
  if (lastGeometry === geometry) return
  lastGeometry = geometry
  lastThrough = undefined
  emit('request', { op: 'surface', height, regions })
}
function schedule() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      measure()
    })
}
function move(event: MouseEvent) {
  if (event.buttons || !(event.target instanceof Element)) return
  const through = !event.target.closest('[data-interactive]')
  if (through === lastThrough) return
  lastThrough = through
  emit('request', { op: 'passThrough', enabled: through })
}
watch(
  () => [props.replies.at(-1)?.id, props.replies.length, running.value],
  async () => {
    await nextTick()
    if (stream.value) stream.value.scrollTop = stream.value.scrollHeight
    measure()
  }
)
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(host.value!)
  }
  window.addEventListener('mousemove', move)
  measure()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('mousemove', move)
  if (frame) cancelAnimationFrame(frame)
})
</script>

<template>
  <div ref="host" class="floating" :class="{ output }">
    <header class="glass" data-interactive data-testid="sky-capsule" :class="{ running }">
      <span v-if="sharing" class="dot"></span>
      <input
        v-model="draft"
        :placeholder="t(paused ? 'sky.pause' : 'sky.control')"
        :aria-label="t('sky.prompt')"
        :disabled="paused"
        :readonly="busy"
        maxlength="4000"
        spellcheck="false"
        @keydown.enter="emit('send', $event)"
      />
      <button
        class="title"
        :aria-label="t('sky.expand')"
        :title="t('sky.expand')"
        @click="emit('expand')"
      >
        <ChevronDown :size="14" />
      </button>
      <button
        v-if="paused"
        :aria-label="t('sky.resume')"
        @click="emit('request', { op: 'resume' })"
      >
        <Play :size="16" />
      </button>
      <button
        v-else
        :aria-label="t('sky.mic')"
        :aria-pressed="active"
        :disabled="connecting"
        @click="emit('microphone')"
      >
        <MicOff v-if="muted" :size="17" /><Mic v-else :size="17" />
      </button>
      <button v-if="running" class="halt" :aria-label="t('sky.stop')" @click="emit('stop')">
        <Square :size="11" fill="currentColor" />
      </button>
    </header>
    <!-- Keep the shared screen mask stable between inspection and desktop input. -->
    <div v-if="output" data-output class="activity">
      <svg
        v-if="running"
        viewBox="0 0 32 32"
        role="status"
        :aria-label="t(busy ? 'sky.working' : 'sky.listen')"
      >
        <path
          d="M16 3C21 -1 27 3 27 9C33 11 33 21 27 23C27 29 21 33 16 29C11 33 5 29 5 23C-1 21 -1 11 5 9C5 3 11 -1 16 3Z"
        />
      </svg>
    </div>
    <div v-if="replies.length" ref="stream" class="responses" aria-live="polite" @scroll="schedule">
      <div v-for="reply in replies" :key="reply.id" class="reply" data-testid="sky-output">
        <button
          class="dismiss"
          data-interactive
          data-output
          :aria-label="t('sky.dismiss')"
          @click="emit('dismiss', reply.id)"
        >
          <X :size="14" />
        </button>
        <div class="words" @scroll="schedule">
          <p
            v-for="(part, i) in paragraphs(reply.text)"
            :key="i"
            dir="auto"
            data-interactive
            data-output
            :class="{ lines: part.includes('\n') }"
          >
            {{ part }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.floating {
  flex: none;
  width: 274px;
  min-height: 60px;
  padding: 6px 0 18px;
  display: flex;
  align-items: center;
  flex-direction: column;
  color: #303b55;
  font-family: -apple-system, BlinkMacSystemFont, var(--font-sans, sans-serif);
}
.output {
  width: 396px;
  max-height: 464px;
}
.glass {
  flex: none;
  width: 242px;
  height: 36px;
  display: flex;
  align-items: center;
  padding: 0 5px 0 14px;
  border-radius: 99px;
  border: 1px solid rgb(255 255 255 / 58%);
  background: linear-gradient(115deg, rgb(240 238 255 / 61%), rgb(205 222 252 / 67%));
  box-shadow:
    inset 0 1px 4px #ffffff90,
    inset 0 -2px 5px #ccd7fc70,
    0 0 0 0.75px #1c2b4f52,
    0 5px 14px #17244435;
  backdrop-filter: blur(23px) saturate(140%);
  transition: box-shadow 140ms;
}
.glass:focus-within,
.glass.running {
  box-shadow:
    inset 0 1px 4px #ffffffb3,
    inset 0 -2px 4px #ccd7fc80,
    0 0 0 2px #346acddd,
    0 6px 16px #12214a45;
}
.glass input {
  min-width: 0;
  flex: 1;
  height: 24px;
  cursor: text;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  caret-color: #087fff;
  outline: none;
  box-shadow: none;
}
.glass input::placeholder {
  color: #303952;
  opacity: 0.92;
}
.glass .dot {
  margin-right: 6px;
}
.glass button {
  padding: 0;
  min-width: 24px;
  height: 24px;
  width: 24px;
  justify-content: center;
}
.glass .title {
  opacity: 0;
  transition: opacity 120ms;
}
.glass:hover .title,
.glass .title:focus-visible {
  opacity: 0.85;
}
.glass button:hover {
  background: #ffffff45;
}
.glass .halt,
.glass .halt:hover {
  background: #000;
  color: #fff;
  margin-left: 4px;
}
.activity {
  margin-top: 5px;
  flex: none;
  width: 29px;
  height: 29px;
  pointer-events: none;
}
.activity svg {
  fill: #d9e2fac7;
  stroke: #47546b99;
  stroke-width: 0.65;
  filter: drop-shadow(0 2px 3px #14234522);
  animation: thinking 3s linear infinite;
}
.responses {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  width: 100%;
  padding: 10px 22px 8px;
  overflow: auto;
  scrollbar-width: none;
}
.reply {
  flex: none;
  align-self: center;
  position: relative;
  width: fit-content;
  max-width: 100%;
  padding-top: 21px;
  animation: appear 160ms ease-out;
}
.dismiss {
  position: absolute;
  top: 0;
  left: -7px;
  color: #31364a;
  background: #e6e8f799;
  border: 0.75px solid #17234266;
  width: 21px;
  height: 21px;
  min-width: 21px;
  padding: 0;
}
.dismiss:hover {
  background: #f0f3ffdf;
}
.words {
  max-height: 298px;
  overflow: auto;
  scrollbar-width: none;
  border-radius: 22px;
  user-select: text;
  filter: drop-shadow(0 3px 5px #0b122520);
}
.words p {
  margin: 0;
  padding: 8px 15px;
  width: fit-content;
  max-width: 100%;
  background: #000;
  color: #fff;
  border-radius: 22px;
  font-size: 18px;
  font-weight: 500;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.words .lines {
  padding-block: 6px;
  line-height: 1.82;
}
.words p + p {
  margin-top: 2px;
}
@keyframes thinking {
  to {
    transform: rotate(360deg);
  }
}
@keyframes appear {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .activity svg,
  .reply {
    animation: none;
  }
}
</style>
