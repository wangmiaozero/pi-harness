<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, shallowRef, useId, watch, type Ref } from 'vue'
import { Check, ChevronDown, Copy } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import IconButton from '@renderer/components/ui/IconButton.vue'
import { callApi, getApi } from '@renderer/composables/useApi'
import type { CodeSpan } from './code-colors'
import { prepareMermaidXYChart } from './mermaid-xy-chart'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  language?: string
  id?: string
  // Comark passes the parsed element via this prop.
  // eslint-disable-next-line vue/prop-name-casing
  __node?: unknown[]
}>()

const { t } = useI18n()
const code = ref<HTMLPreElement | null>(null)
const generatedId = useId()
const codeId = computed(() => props.id ?? generatedId)
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined
const streaming = inject<Readonly<Ref<boolean>>>('chat-markdown-streaming')
const diagramSrc = ref('')
const diagramReady = ref(false)
const expanded = ref(false)
const codeSource = computed(() => {
  const node = props.__node?.[2]
  return Array.isArray(node) && node[0] === 'code' && typeof node[2] === 'string' ? node[2] : null
})
const preview = computed(() => {
  const source = codeSource.value
  if (!source) return null
  let cutoff = -1
  for (let line = 0; line < 20; line++) {
    cutoff = source.indexOf('\n', cutoff + 1)
    if (cutoff === -1) return null
  }
  return source.slice(0, cutoff)
})
const foldable = computed(() => preview.value !== null && !diagramReady.value)
const colors = inject<Readonly<Ref<boolean>>>('chat-code-colors')
const spans = shallowRef<CodeSpan[]>()
if (colors) {
  watch(
    () => {
      if (!colors.value || streaming?.value || !props.language || props.language === 'mermaid') return
      const text = foldable.value && !expanded.value ? preview.value : codeSource.value
      return text ? { text, language: props.language } : undefined
    },
    async (block, _, cleanup) => {
      spans.value = undefined
      if (!block) return
      let stale = false
      cleanup(() => { stale = true })
      try {
        const { codeColors } = await import('./code-colors')
        const parts = await codeColors(block.text, block.language)
        if (!stale) spans.value = parts
      } catch {
        // An unavailable grammar leaves the original code slot intact.
      }
    },
    { immediate: true }
  )
}

const mermaidSource = computed(() => {
  if (streaming?.value || props.language?.toLowerCase() !== 'mermaid') return ''
  const source = codeSource.value
  if (!source || source.length > 50_000) return ''
  const [header, ...lines] = source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('%%'))
  if (!header) return ''
  if (/^xychart(?:-beta)?(?:\s+(?:horizontal|vertical))?$/i.test(header)) {
    return prepareMermaidXYChart(header, lines)
  }
  return /^(?:(?:flowchart|graph)\s|sequenceDiagram\b)/i.test(header) ? source : ''
})

watch(
  mermaidSource,
  async (source, _, onCleanup) => {
    diagramSrc.value = ''
    diagramReady.value = false
    if (!source) return
    let cancelled = false
    let observer: MutationObserver | undefined
    onCleanup(() => {
      cancelled = true
      observer?.disconnect()
    })
    try {
      const { renderMermaidSVG, THEMES } = await import('beautiful-mermaid')
      if (cancelled) return
      const root = document.documentElement
      const render = () => {
        const theme = THEMES[root.dataset.appearance === 'dark' ? 'zinc-dark' : 'zinc-light']
        try {
          const svg = renderMermaidSVG(source, { ...theme, font: 'system-ui' }).replace(
            /^\s*@import url\('https:\/\/fonts\.googleapis\.com\/[^\n]*\);/m,
            ''
          )
          // SVG loaded as an image stays inert and cannot add DOM to the conversation.
          diagramSrc.value = svg.includes('<text')
            ? `data:image/svg+xml,${encodeURIComponent(svg)}`
            : ''
        } catch {
          diagramSrc.value = ''
        }
        if (!diagramSrc.value) diagramReady.value = false
      }
      render()
      observer = new MutationObserver(render)
      observer.observe(root, { attributes: true, attributeFilter: ['data-appearance'] })
    } catch {
      // The code block remains available if the diagram renderer cannot load.
    }
  },
  { immediate: true }
)

function diagramFailed() {
  diagramSrc.value = ''
  diagramReady.value = false
}

async function copy() {
  const text = codeSource.value ?? code.value?.textContent
  if (!text) return
  try {
    await callApi(() => getApi().system.copyText(text))
  } catch {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      toast.error(t('diagnostics.copyFailed'))
      return
    }
  }
  if (!code.value) return
  copied.value = true
  clearTimeout(resetTimer)
  resetTimer = setTimeout(() => (copied.value = false), 1500)
}

onBeforeUnmount(() => clearTimeout(resetTimer))
</script>

<template>
  <div class="chat-code-block relative" :class="{ 'chat-code-block-foldable': foldable }">
    <div
      :class="
        foldable
          ? 'sticky top-0 z-10 flex items-center justify-between rounded-t-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--code-bg)] px-2 py-1'
          : 'absolute right-2 bottom-2'
      "
    >
      <IconButton
        v-if="foldable"
        show-label
        :label="t(expanded ? 'workspace.collapseCode' : 'workspace.expandCode')"
        :aria-expanded="expanded"
        :aria-controls="codeId"
        data-testid="toggle-message-code"
        @click="expanded = !expanded"
      >
        <ChevronDown aria-hidden="true" class="size-3.5" :class="{ 'rotate-180': expanded }" />
      </IconButton>
      <IconButton
        :label="t('workspace.copyCode')"
        :title="copied ? t('diagnostics.copied') : t('workspace.copyCode')"
        data-testid="copy-message-code"
        @click="copy"
      >
        <Check v-if="copied" aria-hidden="true" class="size-3.5" />
        <Copy v-else aria-hidden="true" class="size-3.5" />
      </IconButton>
    </div>
    <pre
      v-show="!diagramReady"
      :id="codeId"
      ref="code"
      :language="language"
      v-bind="$attrs"
    ><code v-if="spans" :class="`language-${language}`"><span v-for="(part, index) in spans" :key="index" :class="part.classes">{{ part.text }}</span></code><code v-else-if="foldable && !expanded" :class="language ? `language-${language}` : undefined">{{ preview }}</code><slot v-else /></pre>
    <img
      v-if="diagramSrc"
      :src="diagramSrc"
      :alt="t('workspace.mermaidDiagram')"
      data-testid="chat-mermaid-diagram"
      class="block h-auto max-w-full rounded-[var(--radius-sm)]"
      @load="diagramReady = true"
      @error="diagramFailed"
    />
    <span role="status" class="sr-only">{{ copied ? t('diagnostics.copied') : '' }}</span>
  </div>
</template>
