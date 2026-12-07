<script setup lang="ts">
import { computed } from 'vue'
import { Check, Minus } from '@lucide/vue'

/* Compact checkbox. Native inputs render almost invisibly on dark surfaces, so
 * the box is drawn on the real input itself; the tick sits above it with
 * `pointer-events-none` so clicks and hit-testing always reach the input. */

defineOptions({ inheritAttrs: false })

const model = defineModel<boolean>({ default: false })

const props = withDefaults(
  defineProps<{
    disabled?: boolean
    label?: string
    /** Renders a dash instead of a tick; still unchecked for the caller. */
    indeterminate?: boolean
  }>(),
  { disabled: false, label: '', indeterminate: false }
)

const inputClasses = computed(() => {
  const base =
    'peer size-4 shrink-0 cursor-pointer appearance-none rounded-[4px] border-[1.5px] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50'
  if (model.value || props.indeterminate)
    return `${base} border-[var(--accent-solid)] bg-[var(--accent-solid)]`
  return `${base} border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent)]`
})
</script>

<template>
  <label class="relative inline-flex items-center justify-center p-1">
    <input
      v-model="model"
      v-bind="$attrs"
      type="checkbox"
      :class="inputClasses"
      :disabled="disabled"
      :aria-label="label"
    />
    <Minus
      v-if="indeterminate && !model"
      class="pointer-events-none absolute size-2.5 text-[var(--text-on-accent)]"
      :stroke-width="3.5"
    />
    <Check
      v-else-if="model"
      class="pointer-events-none absolute size-2.5 text-[var(--text-on-accent)]"
      :stroke-width="3.5"
    />
  </label>
</template>
