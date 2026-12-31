<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { ArrowUpRight, MessageSquare, TextAlignStart } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import {
  buildConversationMinimapTurns,
  shouldRenderConversationMinimap,
  type ConversationMinimapEntry,
  type MinimapMessage
} from './conversation-minimap'

const props = defineProps<{
  target: HTMLElement | null
  messages: readonly MinimapMessage[]
}>()
const emit = defineEmits<{ releaseFollow: [] }>()

const WAVE_WIDTHS = [30, 23, 16, 10] as const
const { t } = useI18n()
const outline = ref<HTMLElement | null>(null)
const rail = ref<HTMLElement | null>(null)
const card = ref<HTMLElement | null>(null)
const cardId = useId()
const activeId = ref<string | null>(null)
const previewId = ref<string | null>(null)
const previewTop = ref(0)
const overflows = ref(false)
const markers = new Map<string, HTMLElement>()
let wavedMarkers: HTMLElement[] = []
let offsets: Array<{ id: string; top: number }> = []
let jump: { turnId: string; entryId: string; node: HTMLElement } | null = null
let scrollFrame = 0
let layoutFrame = 0

const turns = computed(() => buildConversationMinimapTurns(props.messages))
const turnIds = computed(() => turns.value.map(({ id }) => id).join('\u0000'))
const preview = computed(() => turns.value.find(({ id }) => id === previewId.value))
const focusableId = computed(() => previewId.value ?? activeId.value ?? turns.value[0]?.id)
const hasRail = computed(() =>
  shouldRenderConversationMinimap({ turns: turns.value, overflows: overflows.value })
)
const visible = computed(() => Boolean(props.target) && hasRail.value)

function setMarker(id: string, element: unknown) {
  if (element instanceof HTMLElement) markers.set(id, element)
  else markers.delete(id)
}

function updateOverflow() {
  const el = props.target
  if (el) overflows.value = el.scrollHeight - el.clientHeight > 1
}

// Measure only turn roots. Reading the nested reply rectangles would reveal
// content-visibility subtrees throughout long transcripts.
function measureOffsets() {
  const el = props.target
  if (!el) return
  const ids = new Set(turns.value.map(({ id }) => id))
  const origin = el.getBoundingClientRect().top - el.scrollTop
  offsets = [...el.querySelectorAll<HTMLElement>('[data-minimap-id]')].flatMap((node) => {
    const id = node.dataset.minimapId
    if (!id || !ids.has(id)) return []
    const root = node.closest<HTMLElement>('.message-hud') ?? node
    return [{ id, top: root.getBoundingClientRect().top - origin }]
  })
}

function keepMarkerVisible(id: string | null) {
  const list = rail.value
  const marker = id ? markers.get(id) : undefined
  if (!list || !marker) return
  const top = marker.offsetTop
  const bottom = top + marker.offsetHeight
  if (top < list.scrollTop) list.scrollTop = top
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
}

function updateActive() {
  const el = props.target
  if (!el) return
  const anchor = el.scrollTop + el.clientHeight * 0.3
  let low = 0
  let high = offsets.length - 1
  while (low < high) {
    const middle = (low + high + 1) >>> 1
    if (offsets[middle].top <= anchor) low = middle
    else high = middle - 1
  }
  const id = jump?.turnId ?? offsets[low]?.id ?? null
  if (activeId.value === id) return
  activeId.value = id
  if (!previewId.value) keepMarkerVisible(id)
}

function positionPreview() {
  const region = outline.value
  const panel = card.value
  const marker = previewId.value ? markers.get(previewId.value) : undefined
  if (!region || !panel || !marker) return
  const bounds = region.getBoundingClientRect()
  const anchor = marker.getBoundingClientRect()
  const top = anchor.top + anchor.height / 2 - bounds.top - panel.offsetHeight / 2
  previewTop.value = Math.min(Math.max(top, 0), Math.max(bounds.height - panel.offsetHeight, 0))
}

function clearWave() {
  for (const marker of wavedMarkers) marker.style.removeProperty('--minimap-wave-width')
  wavedMarkers = []
}

function previewMarker(index: number, event: PointerEvent) {
  if (event.pointerType === 'touch') return
  const items = turns.value
  openPreview(items[index].id)
  clearWave()
  // Size only the hovered marker and its immediate neighbors.
  const first = Math.max(0, index - WAVE_WIDTHS.length + 1)
  const end = Math.min(items.length, index + WAVE_WIDTHS.length)
  for (let neighbor = first; neighbor < end; neighbor++) {
    const marker = markers.get(items[neighbor].id)
    if (!marker) continue
    const width = WAVE_WIDTHS[Math.abs(neighbor - index)]
    marker.style.setProperty('--minimap-wave-width', `${width}px`)
    wavedMarkers.push(marker)
  }
}

function openPreview(id: string) {
  previewId.value = id
}

function closePreview() {
  previewId.value = null
  clearWave()
}

function closeOnPointerLeave() {
  clearWave()
  const focused = document.activeElement
  if (card.value?.contains(focused)) return
  if (focused instanceof HTMLElement && focused.dataset.minimapTarget === previewId.value) return
  closePreview()
}

function closeOnFocusLeave(event: FocusEvent) {
  if (!outline.value?.contains(event.relatedTarget as Node | null)) closePreview()
}

function dismissPreview(event: KeyboardEvent) {
  const id = previewId.value
  if (!id) return
  event.preventDefault()
  event.stopPropagation()
  markers.get(id)?.focus({ preventScroll: true })
  closePreview()
}

async function onMarkerKeyDown(event: KeyboardEvent, id: string) {
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    openPreview(id)
    await nextTick()
    card.value?.querySelector('button')?.focus({ preventScroll: true })
    return
  }
  const index = turns.value.findIndex((turn) => turn.id === id)
  const destinations: Record<string, number> = {
    ArrowUp: index - 1,
    ArrowDown: index + 1,
    Home: 0,
    End: turns.value.length - 1
  }
  if (!Object.hasOwn(destinations, event.key)) return
  event.preventDefault()
  const next = turns.value[destinations[event.key]]
  if (!next) return
  keepMarkerVisible(next.id)
  markers.get(next.id)?.focus({ preventScroll: true })
}

function roleLabel(role: ConversationMinimapEntry['role']): string {
  return role === 'user'
    ? t('workspace.minimapUserMessage')
    : t('workspace.minimapAssistantMessage')
}

function scrollToAnchor(node: HTMLElement) {
  const el = props.target
  if (!el) return
  const delta = node.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientTop
  el.scrollTop += delta
}

function findEntry(entryId: string) {
  return [...(props.target?.querySelectorAll<HTMLElement>('[data-minimap-id]') ?? [])].find(
    (element) => element.dataset.minimapId === entryId
  )
}

function jumpTo(turnId: string, entryId = turnId) {
  const node = findEntry(entryId)
  if (!node) return
  emit('releaseFollow')
  jump = { turnId, entryId, node }
  scrollToAnchor(node)
  if (card.value?.contains(document.activeElement))
    markers.get(turnId)?.focus({ preventScroll: true })
  closePreview()
  updateActive()
  keepMarkerVisible(turnId)
  scheduleLayout()
}

function releaseJump() {
  jump = null
}

function scheduleScroll() {
  cancelAnimationFrame(scrollFrame)
  scrollFrame = requestAnimationFrame(() => {
    updateActive()
    updateOverflow()
  })
}

function scheduleLayout() {
  cancelAnimationFrame(layoutFrame)
  layoutFrame = requestAnimationFrame(() => {
    // Revealing a skipped turn can correct its estimated height.
    if (jump && !jump.node.isConnected) {
      const replacement = findEntry(jump.entryId)
      if (replacement) jump.node = replacement
    }
    if (jump?.node.isConnected) scrollToAnchor(jump.node)
    else releaseJump()
    measureOffsets()
    updateOverflow()
    updateActive()
    positionPreview()
  })
}

watch(
  turnIds,
  () => {
    if (!preview.value) closePreview()
    if (jump && !turns.value.some(({ id }) => id === jump?.turnId)) releaseJump()
    scheduleLayout()
  },
  { flush: 'post' }
)
watch(preview, positionPreview, { flush: 'post' })
watch(
  visible,
  (shown) => {
    if (shown) keepMarkerVisible(activeId.value)
  },
  { flush: 'post' }
)

watch(
  () => props.target,
  (el, _previous, onCleanup) => {
    closePreview()
    releaseJump()
    offsets = []
    if (!el) return
    el.addEventListener('scroll', scheduleScroll, { passive: true })
    el.addEventListener('wheel', releaseJump, { passive: true })
    el.addEventListener('touchstart', releaseJump, { passive: true })
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleLayout)
    observer?.observe(el)
    if (el.firstElementChild) observer?.observe(el.firstElementChild)
    scheduleLayout()
    onCleanup(() => {
      observer?.disconnect()
      el.removeEventListener('scroll', scheduleScroll)
      el.removeEventListener('wheel', releaseJump)
      el.removeEventListener('touchstart', releaseJump)
      cancelAnimationFrame(scrollFrame)
      cancelAnimationFrame(layoutFrame)
    })
  },
  { immediate: true, flush: 'post' }
)

// Explicit navigation elsewhere in the pane takes ownership of the scroll.
document.addEventListener('pointerdown', releaseJump, true)
document.addEventListener('keydown', releaseJump, true)
onBeforeUnmount(() => {
  cancelAnimationFrame(scrollFrame)
  cancelAnimationFrame(layoutFrame)
  clearWave()
  document.removeEventListener('pointerdown', releaseJump, true)
  document.removeEventListener('keydown', releaseJump, true)
})
</script>

<template>
  <nav
    v-if="hasRail"
    v-show="visible"
    ref="outline"
    class="minimap"
    :aria-label="$t('workspace.minimapLabel')"
    data-testid="minimap-rail"
    @pointerleave="closeOnPointerLeave"
    @focusout="closeOnFocusLeave"
    @keydown.esc="dismissPreview"
  >
    <div ref="rail" class="minimap-rail" @scroll.passive="positionPreview">
      <div class="minimap-track">
        <button
          v-for="(turn, index) in turns"
          :key="turn.id"
          :ref="(element) => setMarker(turn.id, element)"
          type="button"
          class="minimap-marker"
          :tabindex="turn.id === focusableId ? 0 : -1"
          :aria-label="turn.entries[0].preview || roleLabel(turn.entries[0].role)"
          :aria-current="turn.id === activeId ? 'location' : undefined"
          :aria-expanded="turn.id === previewId"
          :aria-controls="turn.id === previewId ? cardId : undefined"
          :data-minimap-target="turn.id"
          @pointerenter="previewMarker(index, $event)"
          @focus="openPreview(turn.id)"
          @keydown="onMarkerKeyDown($event, turn.id)"
          @click="jumpTo(turn.id)"
        />
      </div>
    </div>
    <div
      v-if="preview"
      :id="cardId"
      ref="card"
      class="minimap-card"
      role="group"
      data-testid="minimap-preview"
      :aria-label="$t('workspace.minimapLabel')"
      :style="{ top: `${previewTop}px` }"
    >
      <div class="minimap-preview-entries">
        <button
          v-for="entry in preview.entries"
          :key="entry.id"
          type="button"
          class="minimap-preview-entry"
          :data-minimap-role="entry.role"
          @click="jumpTo(preview.id, entry.id)"
        >
          <span class="minimap-preview-label">
            <component
              :is="entry.role === 'user' ? MessageSquare : TextAlignStart"
              aria-hidden="true"
            />
            {{ roleLabel(entry.role) }}
            <ArrowUpRight class="minimap-preview-jump" aria-hidden="true" />
          </span>
          <span v-if="entry.preview" class="minimap-preview-text">{{ entry.preview }}</span>
        </button>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.minimap {
  /* Let the dashes extend past the hit area without covering the resize handle. */
  --minimap-hit-width: 16px;
  --minimap-rail-width: 38px;
  --minimap-card-gap: 7px;
  position: absolute;
  inset: 12px 0 16px;
  z-index: 11;
  pointer-events: none;
}

.minimap-rail {
  position: absolute;
  inset: 0 auto 0 0;
  width: var(--minimap-rail-width);
  overflow: hidden auto;
  overscroll-behavior-y: contain;
  scrollbar-width: none;
}

.minimap-track {
  position: relative;
  display: flex;
  min-height: 100%;
  flex-direction: column;
  justify-content: center;
}

.minimap-marker {
  display: flex;
  width: var(--minimap-hit-width);
  height: 14px;
  flex: none;
  align-items: center;
  padding: 0 0 0 4px;
  border: 0;
  background: none;
  cursor: pointer;
  pointer-events: auto;
}

.minimap-marker::before {
  width: var(--minimap-wave-width, var(--minimap-dash, 6px));
  height: 3px;
  flex: none;
  border-radius: 99px;
  background: color-mix(in oklab, var(--text-primary) 26%, transparent);
  content: '';
  pointer-events: none;
  transition:
    width var(--motion-fast) var(--ease-out),
    background var(--motion-fast) var(--ease-out);
}

.minimap-marker[aria-current='location']::before {
  --minimap-dash: 14px;
  background: var(--accent);
}

.minimap-marker:hover::before,
.minimap-marker[aria-expanded='true']::before {
  --minimap-dash: 14px;
  background: var(--text-primary);
}

.minimap-marker:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  border-radius: 4px;
}

.minimap-card {
  position: absolute;
  display: flex;
  flex-direction: column;
  inset-inline-start: calc(var(--minimap-rail-width) + var(--minimap-card-gap));
  width: min(280px, calc(100% - var(--minimap-rail-width) - var(--minimap-card-gap) - 8px));
  max-height: 100%;
  border: 1px solid var(--border-default);
  border-radius: 12px;
  background: var(--bg-surface-raised);
  box-shadow: var(--shadow-popover);
  pointer-events: auto;
}

/* Keep the preview open across the small gap between the rail and the card. */
.minimap-card::before {
  position: absolute;
  inset: 0 100% 0 auto;
  width: calc(var(--minimap-rail-width) + var(--minimap-card-gap) - var(--minimap-hit-width) + 2px);
  content: '';
}

.minimap-preview-entries {
  display: grid;
  min-height: 0;
  overflow-y: auto;
  padding: 4px;
  border-radius: inherit;
}

.minimap-preview-entry {
  min-width: 0;
  padding: 8px 9px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-primary);
  text-align: start;
  cursor: pointer;
}

.minimap-preview-entry + .minimap-preview-entry {
  border-top: 1px solid var(--border-subtle);
}

.minimap-preview-entry:hover {
  background: var(--bg-hover);
}

.minimap-preview-entry:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.minimap-preview-label {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.minimap-preview-label svg {
  width: 13px;
  height: 13px;
  flex: none;
}

.minimap-preview-jump {
  margin-inline-start: auto;
  color: var(--accent);
}

.minimap-preview-text {
  display: -webkit-box;
  margin-top: 4px;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.minimap-preview-entry[data-minimap-role='assistant'] .minimap-preview-text {
  color: var(--text-secondary);
}

@media (prefers-reduced-motion: reduce) {
  .minimap-marker::before {
    transition: none;
  }
}
</style>
