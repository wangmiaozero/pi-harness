<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { Check } from '@lucide/vue'
import { useChatViewActive } from '@renderer/composables/chat-view-activity'

const model = defineModel<string>({ required: true })
const emit = defineEmits<{ interact: []; reselect: [value: string] }>()
const props = withDefaults(
  defineProps<{
    label: string
    icon?: Component
    options: Array<{
      value: string
      label: string
      description: string
      icon?: Component
      warning?: boolean
      triggerLabel?: string
      disabled?: boolean
    }>
    heading?: string
    disabled?: boolean
    menuWidth?: number
    menuMaxHeight?: number
  }>(),
  { icon: undefined, heading: undefined, disabled: false, menuWidth: 280, menuMaxHeight: 320 }
)

const open = defineModel<boolean>('open', { default: false })
const active = useChatViewActive()
watch(active, (visible) => {
  if (!visible) open.value = false
})
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
defineExpose({ focus: () => trigger.value?.focus() })
const panelStyle = ref<Record<string, string>>({})
const selected = computed(() => props.options.find((option) => option.value === model.value))

function syncPanel() {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect) return
  const width = Math.min(props.menuWidth, window.innerWidth - 16)
  const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
  const openUp = rect.top > 190
  panelStyle.value = {
    width: `${width}px`,
    left: `${Math.round(left)}px`,
    top: openUp ? `${Math.round(rect.top - 6)}px` : `${Math.round(rect.bottom + 6)}px`,
    transform: openUp ? 'translateY(-100%)' : 'none',
    maxHeight: `${Math.max(120, Math.min(props.menuMaxHeight, openUp ? rect.top - 18 : window.innerHeight - rect.bottom - 18))}px`
  }
}

function toggle() {
  if (props.disabled) return
  emit('interact')
  if (!open.value) syncPanel()
  open.value = !open.value
}

function pick(value: string) {
  emit('interact')
  open.value = false
  trigger.value?.focus()
  if (value === model.value) emit('reselect', value)
  else model.value = value
}

async function navigate(event: KeyboardEvent) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  if (!open.value) {
    toggle()
    await nextTick()
    panel.value?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    return
  }
  const options = [
    ...(panel.value?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])
  ]
  const index = options.indexOf(document.activeElement as HTMLButtonElement)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? options.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
  options[next]?.focus()
}

function onPointerDown(event: PointerEvent) {
  const target = event.target as Node
  if (trigger.value?.contains(target) || panel.value?.contains(target)) return
  open.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation()
    open.value = false
    trigger.value?.focus()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeydown, true)
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  document.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', onResize)
})

function onResize() {
  if (active.value && open.value) syncPanel()
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="cockpit-control-button inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
    :class="open ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : ''"
    :style="selected?.warning ? { color: 'var(--permission-warning)' } : undefined"
    :disabled="disabled"
    :title="`${label}: ${selected?.triggerLabel ?? selected?.label ?? model}`"
    :aria-label="label"
    :aria-expanded="open"
    aria-haspopup="listbox"
    @click="toggle"
    @keydown="navigate"
  >
    <component
      :is="selected?.icon ?? icon"
      v-if="selected?.icon || icon"
      aria-hidden="true"
      class="size-3.5"
      :stroke-width="1.8"
    />
    <span class="composer-option-label whitespace-nowrap">{{
      selected?.triggerLabel ?? selected?.label ?? model
    }}</span>
  </button>

  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      role="listbox"
      :aria-label="label"
      class="composer-option-menu fixed z-[120] overflow-y-auto rounded-[var(--menu-radius)] border border-[var(--border-default)] bg-[var(--bg-surface-raised)] p-1 shadow-[var(--shadow-popover)]"
      :style="panelStyle"
      :class="heading ? 'composer-option-menu--detailed' : ''"
      @pointerdown.stop
      @keydown="navigate"
    >
      <p v-if="heading" class="px-3 pb-1 pt-2 text-[12px] text-[var(--text-tertiary)]">
        <slot name="heading">{{ heading }}</slot>
      </p>
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        role="option"
        class="composer-option-menu__item grid w-full grid-cols-[12px_minmax(70px,1fr)_auto] items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-2 text-left text-[12px] text-[var(--text-secondary)] outline-none disabled:opacity-45 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        :class="
          option.value === model
            ? 'bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]'
            : ''
        "
        :style="option.warning ? { color: 'var(--permission-warning)' } : undefined"
        :disabled="option.disabled"
        :aria-selected="option.value === model"
        :aria-label="option.label"
        :aria-description="option.description || undefined"
        @click="pick(option.value)"
      >
        <template v-if="heading">
          <component
            :is="option.icon"
            v-if="option.icon"
            aria-hidden="true"
            class="size-[18px]"
            :stroke-width="1.8"
          />
          <span class="min-w-0">
            <span class="block text-[13px] font-medium">{{ option.label }}</span>
            <span
              class="mt-0.5 block text-[12px] leading-[1.45]"
              :class="option.warning ? '' : 'text-[var(--text-tertiary)]'"
              >{{ option.description }}</span
            >
          </span>
          <Check
            v-if="option.value === model"
            aria-hidden="true"
            class="size-4"
            :stroke-width="2.2"
          />
          <span v-else />
        </template>
        <template v-else>
          <Check
            v-if="option.value === model"
            aria-hidden="true"
            class="size-3 text-[var(--accent)]"
            :stroke-width="2.2"
          />
          <span v-else />
          <span class="font-[family-name:var(--font-mono)]">{{ option.label }}</span>
          <span class="text-right text-[11px] font-normal text-[var(--text-tertiary)]">
            {{ option.description }}
          </span>
        </template>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.composer-option-menu--detailed {
  border-radius: var(--radius-lg);
  padding: 6px;
}
.composer-option-menu--detailed .composer-option-menu__item {
  grid-template-columns: 20px minmax(0, 1fr) 16px;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
}
.composer-option-menu__item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>
