<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Brush, Circle, MapPin, Redo2, Square, Trash2, Undo2, X } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import IconButton from '@renderer/components/ui/IconButton.vue'
import RangeSlider from '@renderer/components/ui/RangeSlider.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'
import ImageMarks from './ImageMarks.vue'
import { brushMarkAt, type ImageMark, type MarkPoint } from './markup'

const props = defineProps<{
  src: string
  width: number
  height: number
  marks: readonly ImageMark[]
  /** Whether the selected model can limit the edit to the marked areas. */
  maskSupported: boolean
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ apply: [marks: ImageMark[]] }>()
const { n, t } = useI18n()

const BRUSH_SIZES = [0.02, 0.035, 0.05, 0.075, 0.1, 0.14]
const tool = ref<ImageMark['kind']>('brush')
const brushStep = ref(2)
const draft = ref<ImageMark[]>([])
const history = ref<ImageMark[][]>([])
const future = ref<ImageMark[][]>([])
const activeId = ref<string | null>(null)
const viewport = ref<HTMLElement | null>(null)
const frame = ref({ width: 0, height: 0 })
const notes = ref<HTMLElement | null>(null)
let drawing: { mark: ImageMark; stroke: MarkPoint[] } | null = null

const brushSize = computed(() =>
  Math.max(4, Math.round(Math.min(props.width, props.height) * BRUSH_SIZES[brushStep.value]))
)
const brushSizeText = computed(() =>
  n(BRUSH_SIZES[brushStep.value], { style: 'percent', maximumFractionDigits: 1 })
)
const stageStyle = computed(() => {
  const scale =
    frame.value.width && frame.value.height
      ? Math.min(frame.value.width / props.width, frame.value.height / props.height)
      : 0
  return { width: `${props.width * scale}px`, height: `${props.height * scale}px` }
})

const clone = (marks: readonly ImageMark[]): ImageMark[] =>
  marks.map((mark) => ({ ...mark, strokes: mark.strokes.map((stroke) => [...stroke]) }))

watch(open, (value) => {
  if (!value) return
  draft.value = clone(props.marks)
  history.value = []
  future.value = []
  activeId.value = null
  drawing = null
})

watch(viewport, (element, _, onCleanup) => {
  if (!element) return
  const measure = () => {
    frame.value = { width: element.clientWidth, height: element.clientHeight }
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(element)
  onCleanup(() => observer.disconnect())
})

function remember() {
  history.value = [...history.value.slice(-49), clone(draft.value)]
  future.value = []
}

function undo() {
  const previous = history.value.at(-1)
  if (!previous) return
  future.value = [...future.value, clone(draft.value)]
  history.value = history.value.slice(0, -1)
  draft.value = previous
  if (!previous.some((mark) => mark.id === activeId.value)) activeId.value = null
}

function redo() {
  const next = future.value.at(-1)
  if (!next) return
  history.value = [...history.value, clone(draft.value)]
  future.value = future.value.slice(0, -1)
  draft.value = next
}

function clearAll() {
  if (!draft.value.length) return
  remember()
  draft.value = []
  activeId.value = null
}

function remove(id: string) {
  remember()
  draft.value = draft.value.filter((mark) => mark.id !== id)
  if (activeId.value === id) activeId.value = null
}

function imagePoint(event: PointerEvent): MarkPoint {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return {
    x: Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * props.width),
    y: Math.round(Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) * props.height)
  }
}

async function focusNote(id: string) {
  await nextTick()
  notes.value?.querySelector<HTMLTextAreaElement>(`[data-mark-id="${id}"] textarea`)?.focus()
}

function startStroke(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || drawing) return
  event.preventDefault()
  const point = imagePoint(event)
  remember()
  if (tool.value === 'pin') {
    const mark: ImageMark = {
      id: crypto.randomUUID(),
      kind: 'pin',
      strokes: [[point]],
      size: 0,
      note: ''
    }
    draft.value = [...draft.value, mark]
    activeId.value = mark.id
    void focusNote(mark.id)
    return
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const stroke = [point]
  const touched = tool.value === 'brush' ? brushMarkAt(draft.value, point, brushSize.value) : undefined
  if (touched) {
    // A stroke that starts on an existing area extends it instead of adding a new number.
    const mark = { ...touched, strokes: [...touched.strokes, stroke] }
    draft.value = draft.value.map((item) => (item.id === touched.id ? mark : item))
    drawing = { mark, stroke }
  } else {
    const mark: ImageMark = {
      id: crypto.randomUUID(),
      kind: tool.value,
      strokes: [stroke],
      size: brushSize.value,
      note: ''
    }
    draft.value = [...draft.value, mark]
    drawing = { mark, stroke }
  }
  activeId.value = drawing.mark.id
}

function moveStroke(event: PointerEvent) {
  if (!drawing) return
  const point = imagePoint(event)
  if (drawing.mark.kind !== 'brush') {
    drawing.stroke[1] = point
    draft.value = [...draft.value]
    return
  }
  const last = drawing.stroke.at(-1)!
  if (Math.hypot(point.x - last.x, point.y - last.y) < Math.max(2, drawing.mark.size / 6)) return
  drawing.stroke.push(point)
  draft.value = [...draft.value]
}

function endStroke(event: PointerEvent) {
  if (!drawing) return
  if (event.type === 'pointerup') moveStroke(event)
  const { mark, stroke } = drawing
  drawing = null
  if (
    mark.kind !== 'brush' &&
    (!stroke[1] || stroke[0].x === stroke[1].x || stroke[0].y === stroke[1].y)
  ) {
    draft.value = history.value.at(-1) ?? []
    history.value = history.value.slice(0, -1)
    activeId.value = null
    return
  }
  void focusNote(mark.id)
}

function updateNote(id: string, note: string) {
  future.value = []
  draft.value = draft.value.map((mark) => (mark.id === id ? { ...mark, note } : mark))
}

function apply() {
  emit('apply', clone(draft.value))
  open.value = false
}
</script>

<template>
  <Dialog
    v-model:open="open"
    sheet
    close-on-escape
    :title="t('imageStudio.markup')"
    :description="t('imageStudio.markupHint')"
    body-class="overflow-hidden"
  >
    <template #toolbar>
      <div class="image-markup__tools" role="toolbar" :aria-label="t('imageStudio.markup')">
        <IconButton
          :label="t('imageStudio.brush')"
          :active="tool === 'brush'"
          :aria-pressed="tool === 'brush'"
          data-testid="image-markup-brush"
          show-label
          @click="tool = 'brush'"
        >
          <Brush class="size-3.5" />
        </IconButton>
        <IconButton
          :label="t('imageStudio.rectangle')"
          :active="tool === 'rectangle'"
          :aria-pressed="tool === 'rectangle'"
          data-testid="image-markup-rectangle"
          @click="tool = 'rectangle'"
        >
          <Square class="size-3.5" />
        </IconButton>
        <IconButton
          :label="t('imageStudio.ellipse')"
          :active="tool === 'ellipse'"
          :aria-pressed="tool === 'ellipse'"
          data-testid="image-markup-ellipse"
          @click="tool = 'ellipse'"
        >
          <Circle class="size-3.5" />
        </IconButton>
        <IconButton
          :label="t('imageStudio.note')"
          :active="tool === 'pin'"
          :aria-pressed="tool === 'pin'"
          data-testid="image-markup-note"
          show-label
          @click="tool = 'pin'"
        >
          <MapPin class="size-3.5" />
        </IconButton>
        <div v-if="tool === 'brush'" class="image-markup__size">
          <span>{{ t('imageStudio.brushSize') }}</span>
          <RangeSlider
            v-model="brushStep"
            class="image-markup__size-slider"
            :label="t('imageStudio.brushSize')"
            :min="0"
            :max="BRUSH_SIZES.length - 1"
            :value-text="brushSizeText"
          />
        </div>
        <span aria-hidden="true" class="image-markup__divider" />
        <IconButton :label="t('imageStudio.undo')" :disabled="!history.length" @click="undo">
          <Undo2 class="size-4" />
        </IconButton>
        <IconButton :label="t('imageStudio.redo')" :disabled="!future.length" @click="redo">
          <Redo2 class="size-4" />
        </IconButton>
        <IconButton :label="t('imageStudio.clearMarks')" :disabled="!draft.length" @click="clearAll">
          <Trash2 class="size-4" />
        </IconButton>
      </div>
    </template>

    <div class="image-markup">
      <div ref="viewport" class="image-markup__viewport">
        <div
          class="image-markup__stage"
          :class="'is-' + tool"
          :style="stageStyle"
          role="img"
          :aria-label="t('imageStudio.markCanvas')"
          data-testid="image-markup-canvas"
          @pointerdown="startStroke"
          @pointermove="moveStroke"
          @pointerup="endStroke"
          @pointercancel="endStroke"
        >
          <img :src="src" alt="" draggable="false" />
          <ImageMarks :marks="draft" :width="width" :height="height" :active-id="activeId" />
        </div>
      </div>
      <aside ref="notes" class="image-markup__notes" :aria-label="t('imageStudio.markNotes')">
        <p v-if="!draft.length" class="image-markup__empty">{{ t('imageStudio.markEmpty') }}</p>
        <ol v-else>
          <li
            v-for="(mark, index) in draft"
            :key="mark.id"
            :data-mark-id="mark.id"
            :class="{ 'is-active': mark.id === activeId }"
            data-testid="image-markup-item"
          >
            <span class="image-markup__number" aria-hidden="true">{{ index + 1 }}</span>
            <Textarea
              :model-value="mark.note"
              :aria-label="t('imageStudio.markLabel', { n: index + 1 })"
              :placeholder="t('imageStudio.markPlaceholder')"
              :rows="2"
              :maxlength="500"
              @update:model-value="updateNote(mark.id, String($event))"
              @focus="activeId = mark.id"
            />
            <IconButton
              :label="t('imageStudio.removeMark', { n: index + 1 })"
              variant="danger"
              @click="remove(mark.id)"
            >
              <X class="size-3.5" />
            </IconButton>
          </li>
        </ol>
        <p v-if="!maskSupported && draft.length" class="image-markup__notice">
          {{ t('imageStudio.maskUnsupported') }}
        </p>
      </aside>
    </div>

    <template #footer>
      <Button variant="secondary" size="sm" @click="open = false">{{ t('common.cancel') }}</Button>
      <Button variant="primary" size="sm" data-testid="image-markup-apply" @click="apply">
        {{ t('imageStudio.done') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.image-markup {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(190px, 20vw, 260px);
  gap: 12px;
  height: min(64vh, 760px);
}
.image-markup__tools {
  display: flex;
  align-items: center;
  gap: 4px;
}
.image-markup__size {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: 6px;
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
}
.image-markup__size-slider {
  width: 132px;
  column-gap: 8px;
}
.image-markup__size-slider :deep(output) {
  min-width: 4ch;
}
.image-markup__divider {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: var(--border-default);
}
.image-markup__viewport {
  display: grid;
  min-width: 0;
  min-height: 0;
  place-items: center;
  overflow: hidden;
  border-radius: var(--radius-md);
  background:
    repeating-conic-gradient(var(--bg-hover) 0 25%, transparent 0 50%) 0 0 / 18px 18px,
    var(--bg-workspace);
}
.image-markup__stage {
  position: relative;
  touch-action: none;
  user-select: none;
}
.image-markup__stage:is(.is-brush, .is-rectangle, .is-ellipse) {
  cursor: crosshair;
}
.image-markup__stage.is-pin {
  cursor: copy;
}
.image-markup__stage img {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.image-markup__notes {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}
.image-markup__notes ol {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.image-markup__notes li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-surface);
}
.image-markup__notes li.is-active {
  border-color: var(--accent-border);
}
.image-markup__notes li :deep(textarea) {
  min-height: 52px;
  resize: none;
  font-size: 13px;
}
.image-markup__number {
  display: grid;
  width: 22px;
  height: 22px;
  margin-top: 4px;
  place-items: center;
  border-radius: 999px;
  background: #ff3d75;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}
.image-markup__empty,
.image-markup__notice {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.image-markup__empty {
  padding: 18px 4px;
  text-align: center;
}
@media (max-width: 760px) {
  .image-markup {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .image-markup__notes {
    max-height: 30vh;
  }
}
</style>
