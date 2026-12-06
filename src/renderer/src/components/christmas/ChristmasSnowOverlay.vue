<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Gift } from '@lucide/vue'
import { christmasEffectsMessages } from '@renderer/i18n/christmas-effects'
import { SnowEngine, type SnowLayout, type SnowSurfaceRect } from './snow/snow-engine'
import { drawSnowScene, giftOpacity, type SpriteOpacity } from './snow/snow-renderer'
import {
  onChristmasAction,
  useChristmasEffects,
  type ChristmasEffectAction
} from './snow/snow-settings'
import { playSleighBells } from './snow/sleigh-bells'

const props = withDefaults(defineProps<{ animated?: boolean }>(), { animated: true })

const SCROLLER_SELECTOR = '.chat-scroller'
const LABEL_SELECTOR = [
  '.activity-group-summary',
  '.thinking-summary',
  '.thinking-text',
  '[data-testid="assistant-turn-duration"]',
  '.chat-status-hud > *'
].join(', ')
const SETTINGS_CONTROL = '[data-testid="navigation-settings"]'
// These controls stay clickable, but snow and the plow paint over them.
const PAINT_OVER_SELECTOR = [
  SETTINGS_CONTROL,
  '.mission-control-header button',
  '[data-testid="workspace-section-tabs"]'
].join(', ')
const TARGET_SELECTOR = [
  '[data-snow-surface]',
  '[data-snow-content]',
  '.app-titlebar',
  // Rail controls keep a clear mask, except the settings gear.
  // The sidebar header and section tabs are pointer masks only, so snow and the plow paint over them.
  '.app-navigation-rail :is(a, button)',
  '.mission-control-header button',
  '.message-role-badge',
  '.composer-band',
  '.session-hud',
  LABEL_SELECTOR
].join(', ')
const SHAKE_SPEED = 1500
const MAX_DPR = 2
const SPRITE_FADE_DISTANCE = 12
const GIFT_WISH_DURATION_MS = 4000
const GIFT_WISH_COUNT = christmasEffectsMessages['en-US'].giftWishes.length

type ContentRect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

const canvas = ref<HTMLCanvasElement | null>(null)
const giftWish = ref<{ id: number; x: number; y: number } | null>(null)
const { t } = useI18n()
const settings = useChristmasEffects()
const engine = new SnowEngine({ ...settings })
const surfaceIds = new WeakMap<Element, string>()
let nextSurfaceId = 0
let frame = 0
let lastTime = 0
let box = { left: 0, top: 0, width: 0, height: 0 }
let contentRects: ContentRect[] = []
let paintMasks: ContentRect[] = []
let lastScreen: { x: number; y: number } | null = null
let swallowClick = false
let stopActions: (() => void) | null = null
let nextGiftWishId = 0
let giftWishTimer: number | undefined

engine.onSleighArrive = () => {
  if (settings.sleighBells) void playSleighBells()
}
engine.canClaimGift = (gift) => giftOpacity(gift, spriteOpacity) > 0.15
engine.onGiftClaimed = (x, y) => {
  window.clearTimeout(giftWishTimer)
  giftWish.value = { id: nextGiftWishId++, x, y }
  giftWishTimer = window.setTimeout(() => {
    giftWish.value = null
    giftWishTimer = undefined
  }, GIFT_WISH_DURATION_MS)
}

function surfaceId(element: Element): string {
  let id = surfaceIds.get(element)
  if (!id) {
    nextSurfaceId += 1
    id = `surface-${nextSurfaceId}`
    surfaceIds.set(element, id)
  }
  return id
}

function labelRects(element: Element, visible: ContentRect, host: DOMRect): ContentRect[] {
  const range = document.createRange()
  range.selectNodeContents(element)
  return Array.from(range.getClientRects(), (label) => ({
    left: Math.max(visible.left, label.left - host.left - 2),
    top: Math.max(visible.top, label.top - host.top - 2),
    right: Math.min(visible.right, label.right - host.left + 2),
    bottom: Math.min(visible.bottom, label.bottom - host.top + 2)
  })).filter(({ left, top, right, bottom }) => right > left && bottom > top)
}

function excludeSnowEdge(rect: ContentRect, edge: ContentRect): ContentRect[] {
  const left = Math.max(rect.left, edge.left)
  const top = Math.max(rect.top, edge.top)
  const right = Math.min(rect.right, edge.right)
  const bottom = Math.min(rect.bottom, edge.bottom)
  if (left >= right || top >= bottom) return [rect]
  return [
    { ...rect, bottom: top },
    { ...rect, top: bottom },
    { left: rect.left, top, right: left, bottom },
    { left: right, top, right: rect.right, bottom }
  ].filter((area) => area.right > area.left && area.bottom > area.top)
}

const spriteOpacity: SpriteOpacity = (left, top, right, bottom, restingOn) => {
  let distance = SPRITE_FADE_DISTANCE
  for (const mask of paintMasks) {
    // A resting gift can touch the ledge that supports it.
    if (
      restingOn &&
      mask.top === restingOn.topY &&
      mask.left < restingOn.minX + restingOn.width &&
      mask.right > restingOn.minX
    )
      continue
    const gap = Math.max(mask.left - right, left - mask.right, mask.top - bottom, top - mask.bottom)
    if (gap <= 0) return 0
    distance = Math.min(distance, gap)
  }
  return distance / SPRITE_FADE_DISTANCE
}

function measure(host: HTMLElement): SnowLayout {
  const rect = host.getBoundingClientRect()
  box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  const titlebar = host.querySelector('.app-titlebar')
  const titlebarBottom = titlebar ? titlebar.getBoundingClientRect().bottom - rect.top : 0
  const scrollers = new Map(
    Array.from(
      host.querySelectorAll(SCROLLER_SELECTOR),
      (element) => [element, element.getBoundingClientRect()] as const
    )
  )
  const surfaces: SnowSurfaceRect[] = []
  contentRects = []
  const paintRects: ContentRect[] = []
  const snowEdges: ContentRect[] = []
  for (const status of host.querySelectorAll('.chat-status-hud')) {
    if (!status.checkVisibility({ contentVisibilityAuto: true })) continue
    const r = status.getBoundingClientRect()
    snowEdges.push({
      left: r.left - rect.left,
      right: r.right - rect.left,
      top: r.top - rect.top - 24,
      bottom: r.bottom - rect.top
    })
  }
  for (const element of host.querySelectorAll(TARGET_SELECTOR)) {
    if (!element.checkVisibility({ contentVisibilityAuto: true })) continue
    const r = element.getBoundingClientRect()
    const scroller = element.closest(SCROLLER_SELECTOR)
    const viewport = (scroller && scrollers.get(scroller)) || rect
    const visible = {
      left: Math.max(r.left, viewport.left) - rect.left,
      top: Math.max(r.top, viewport.top) - rect.top,
      right: Math.min(r.right, viewport.right) - rect.left,
      bottom: Math.min(r.bottom, viewport.bottom) - rect.top
    }
    if (element.hasAttribute('data-snow-content')) {
      // The scroll viewport can extend well beyond the last visible sidebar row.
      const contentEnd = Math.max(
        r.top,
        ...Array.from(element.children, (child) => child.getBoundingClientRect().bottom)
      )
      visible.bottom = Math.min(visible.bottom, contentEnd - rect.top)
    }
    const width = visible.right - visible.left
    const height = visible.bottom - visible.top
    if (width <= 0 || height <= 0) continue

    const surface = element.getAttribute('data-snow-surface')
    const garland = surface === 'composer'
    const paintsOver = element.matches(PAINT_OVER_SELECTOR)
    if (garland) {
      snowEdges.push({
        ...visible,
        top: visible.top - 38,
        bottom: Math.min(visible.bottom, visible.top + 32)
      })
    } else if (element.matches(LABEL_SELECTOR)) {
      const labels = labelRects(element, visible, rect)
      contentRects.push(...labels)
      if (!paintsOver) paintRects.push(...labels)
    } else {
      contentRects.push(visible)
      if (!paintsOver) paintRects.push(visible)
    }
    if (surface !== null && r.top >= viewport.top) {
      surfaces.push({
        id: surfaceId(element),
        left: visible.left,
        top: visible.top,
        width,
        height,
        garland
      })
    }
  }
  paintMasks = snowEdges.reduce(
    (masks, edge) => masks.flatMap((mask) => excludeSnowEdge(mask, edge)),
    paintRects
  )
  return { width: rect.width, height: rect.height, titlebarBottom, surfaces }
}

function resizeCanvas(target: HTMLCanvasElement): number {
  const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1)
  const width = Math.max(1, Math.round(box.width * dpr))
  const height = Math.max(1, Math.round(box.height * dpr))
  if (target.width !== width || target.height !== height) {
    target.width = width
    target.height = height
  }
  return dpr
}

function detectWindowShake(dt: number): void {
  const screen = { x: window.screenX, y: window.screenY }
  if (lastScreen && dt > 0) {
    const dx = screen.x - lastScreen.x
    const dy = screen.y - lastScreen.y
    const vx = dx / dt
    const vy = dy / dt
    if (Math.hypot(dx, dy) > 10 && Math.hypot(vx, vy) > SHAKE_SPEED) engine.shake(vx, vy)
  }
  lastScreen = screen
}

function tick(now: number): void {
  frame = requestAnimationFrame(tick)
  const target = canvas.value
  const host = target?.parentElement
  if (!target || !host) return
  const dt = lastTime ? Math.min(1 / 20, Math.max(0, (now - lastTime) / 1000)) : 1 / 60
  lastTime = now
  engine.setLayout(measure(host), dt)
  detectWindowShake(dt)
  engine.step(dt)
  const dpr = resizeCanvas(target)
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawSnowScene(ctx, engine, spriteOpacity, paintMasks)
}

function local(event: PointerEvent | MouseEvent): { x: number; y: number } {
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function coversContent(x: number, y: number): boolean {
  return contentRects.some(
    ({ left, top, right, bottom }) => x >= left && x < right && y >= top && y < bottom
  )
}

function setCursor(value: 'grab' | 'grabbing' | null): void {
  const root = document.documentElement
  if (value) root.dataset.snowCursor = value
  else delete root.dataset.snowCursor
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || !event.isPrimary) return
  if (event.target instanceof Element && event.target.closest('[data-snow-control]')) return
  const { x, y } = local(event)
  if (coversContent(x, y) || !engine.hitTest(x, y) || !engine.pointerDown(x, y)) return
  event.preventDefault()
  event.stopPropagation()
  swallowClick = true
  if (engine.isDragging) setCursor('grabbing')
}

function onPointerMove(event: PointerEvent): void {
  if (!event.isPrimary) return
  const { x, y } = local(event)
  if (
    !engine.isDragging &&
    (coversContent(x, y) ||
      (event.target instanceof Element && event.target.closest('[data-snow-control]')))
  ) {
    onLeave()
    return
  }
  engine.pointerMove(x, y)
  if (!engine.isDragging) setCursor(engine.hitTest(x, y) ? 'grab' : null)
}

function onPointerUp(event: PointerEvent): void {
  if (!event.isPrimary) return
  const { x, y } = local(event)
  const wasDragging = engine.isDragging
  engine.pointerUp(x, y)
  if (wasDragging) {
    event.stopPropagation()
    setCursor(!coversContent(x, y) && engine.hitTest(x, y) ? 'grab' : null)
  }
}

function onClick(event: MouseEvent): void {
  if (!swallowClick) return
  swallowClick = false
  event.preventDefault()
  event.stopPropagation()
}

function onLeave(): void {
  engine.pointerLeave()
  setCursor(null)
}

function runAction(action: ChristmasEffectAction): void {
  switch (action) {
    case 'santa':
      engine.startSleigh(true)
      break
    case 'plow':
      engine.startCleanup(true)
      break
    case 'snowman':
      engine.buildSnowman()
      break
    case 'shake':
      engine.shakeItOff()
      break
    case 'burst':
      engine.snowBurst()
      break
    case 'clear':
      engine.clearAll()
      break
  }
}

function start(): void {
  if (frame) return
  lastTime = 0
  lastScreen = null
  frame = requestAnimationFrame(tick)
}

function stop(): void {
  cancelAnimationFrame(frame)
  frame = 0
}

watch(settings, (value) => engine.setConfig({ ...value }), { deep: true })
watch(
  () => props.animated,
  (animated) => (animated ? start() : stop())
)

onMounted(() => {
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('blur', onLeave)
  document.documentElement.addEventListener('mouseleave', onLeave)
  stopActions = onChristmasAction(runAction)
  if (props.animated) start()
})

onBeforeUnmount(() => {
  stop()
  window.clearTimeout(giftWishTimer)
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('pointermove', onPointerMove, true)
  window.removeEventListener('pointerup', onPointerUp, true)
  window.removeEventListener('click', onClick, true)
  window.removeEventListener('blur', onLeave)
  document.documentElement.removeEventListener('mouseleave', onLeave)
  stopActions?.()
  setCursor(null)
})
</script>

<template>
  <canvas
    ref="canvas"
    data-testid="christmas-snow-overlay"
    class="christmas-snow-overlay"
    aria-hidden="true"
  />
  <div class="christmas-gift-wishes" role="status" aria-atomic="true">
    <div
      v-if="giftWish"
      :key="giftWish.id"
      class="christmas-gift-wish"
      data-testid="christmas-gift-wish"
      :style="{
        '--gift-x': `${giftWish.x}px`,
        '--gift-y': `${giftWish.y}px`,
        '--wish-duration': `${GIFT_WISH_DURATION_MS}ms`
      }"
    >
      <Gift class="christmas-gift-wish__icon" aria-hidden="true" />
      <span>{{ t(`christmasEffects.giftWishes.${giftWish.id % GIFT_WISH_COUNT}`) }}</span>
    </div>
  </div>
</template>

<style scoped>
.christmas-snow-overlay {
  position: absolute;
  inset: 0;
  z-index: 46;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.christmas-gift-wishes {
  position: absolute;
  inset: 0;
  z-index: 47;
  pointer-events: none;
}

.christmas-gift-wish {
  --side-clearance: min(142px, 50%);
  position: absolute;
  bottom: clamp(12px, calc(100% - var(--gift-y) + 52px), calc(100% - 112px));
  left: clamp(var(--side-clearance), var(--gift-x), calc(100% - var(--side-clearance)));
  display: flex;
  align-items: center;
  gap: 10px;
  width: min(260px, calc(100% - 24px));
  padding: 10px 13px;
  border: 1px solid color-mix(in srgb, var(--xmas-gold) 50%, transparent);
  border-radius: 12px;
  background: linear-gradient(145deg, #1b2c4b, #0b162d 75%);
  color: var(--text-primary);
  box-shadow: 0 8px 24px rgb(0 4 16 / 0.45);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  translate: -50% 0;
  animation: christmas-gift-wish var(--wish-duration) ease-out both;
}

.christmas-gift-wish__icon {
  flex: none;
  width: 30px;
  height: 30px;
  padding: 6px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--xmas-gold) 13%, transparent);
  color: var(--xmas-gold);
}

@keyframes christmas-gift-wish {
  0% {
    opacity: 0;
    transform: translateY(8px) scale(0.97);
  }

  7%,
  92% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  100% {
    opacity: 0;
    transform: translateY(-4px) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .christmas-gift-wish {
    animation: none;
  }
}
</style>
