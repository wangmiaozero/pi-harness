<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, ListFilter } from '@lucide/vue'

export interface FilterMenuOption {
  value: string
  label: string
}

const props = withDefaults(
  defineProps<{
    label: string
    options: FilterMenuOption[]
    clearLabel: string
    disabled?: boolean
    width?: number
    testId?: string
  }>(),
  { disabled: false, width: 190, testId: undefined }
)

const selected = defineModel<string[]>({ default: () => [] })

const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const activeCount = computed(() => selected.value.length)

function isActive(value: string): boolean {
  return selected.value.includes(value)
}

function toggleValue(value: string): void {
  selected.value = isActive(value)
    ? selected.value.filter((item) => item !== value)
    : [...selected.value, value]
}

function clear(): void {
  selected.value = []
}

function syncPanel(): void {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect) return
  const width = Math.min(props.width, window.innerWidth - 16)
  const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
  panelStyle.value = {
    width: `${Math.round(width)}px`,
    left: `${Math.round(left)}px`,
    top: `${Math.round(rect.bottom + 4)}px`,
    maxHeight: `${Math.max(160, Math.min(320, window.innerHeight - rect.bottom - 16))}px`
  }
}

function toggleOpen(): void {
  if (props.disabled) return
  if (!open.value) syncPanel()
  open.value = !open.value
}

function close(): void {
  open.value = false
}

function onDocumentPointer(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target as Node
  if (trigger.value?.contains(target) || panel.value?.contains(target)) return
  close()
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!open.value) return
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  close()
  trigger.value?.focus()
}

/** The panel is fixed-positioned, so any scroll outside it would leave it behind. */
function onScroll(event: Event): void {
  if (!open.value) return
  if (panel.value?.contains(event.target as Node)) return
  close()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointer, true)
  document.addEventListener('keydown', onDocumentKeydown, true)
  window.addEventListener('resize', close)
  window.addEventListener('scroll', onScroll, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointer, true)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  window.removeEventListener('resize', close)
  window.removeEventListener('scroll', onScroll, true)
})
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="inline-flex h-[18px] shrink-0 items-center gap-0.5 rounded-[4px] px-1 transition-colors"
    :class="
      activeCount
        ? 'bg-[var(--accent-tint-strong)] text-[var(--accent)]'
        : 'text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]'
    "
    :disabled="disabled"
    :title="activeCount ? `${label} · ${activeCount}` : label"
    :aria-label="label"
    :aria-expanded="open"
    aria-haspopup="true"
    :data-testid="testId"
    @click="toggleOpen"
  >
    <ListFilter class="size-3" :stroke-width="2" />
    <span v-if="activeCount" class="text-[10px] font-medium tabular-nums">{{ activeCount }}</span>
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="fixed z-[120] overflow-y-auto rounded-[var(--menu-radius)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-1 shadow-[var(--shadow-popover)]"
      :style="panelStyle"
      :aria-label="label"
      :data-testid="testId ? `${testId}-menu` : undefined"
      @pointerdown.stop
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        class="flex min-h-7 w-full items-center gap-2 rounded-[var(--radius-xs)] px-2 text-left text-[12px] outline-none transition-colors hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]"
        :class="
          isActive(option.value)
            ? 'font-medium text-[var(--text-primary)]'
            : 'text-[var(--text-secondary)]'
        "
        role="menuitemcheckbox"
        :aria-checked="isActive(option.value)"
        :data-testid="testId ? `${testId}-${option.value}` : undefined"
        @click="toggleValue(option.value)"
      >
        <span class="flex size-3 shrink-0 items-center justify-center">
          <Check
            v-if="isActive(option.value)"
            class="size-3 text-[var(--accent)]"
            :stroke-width="2.5"
          />
        </span>
        <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
      </button>
      <div v-if="activeCount" class="mx-1 my-1 h-px bg-[var(--border-subtle)]" />
      <button
        v-if="activeCount"
        type="button"
        class="flex min-h-7 w-full items-center rounded-[var(--radius-xs)] px-2 text-left text-[12px] text-[var(--text-tertiary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:bg-[var(--bg-hover)]"
        :data-testid="testId ? `${testId}-clear` : undefined"
        @click="clear"
      >
        {{ clearLabel }}
      </button>
    </div>
  </Teleport>
</template>
