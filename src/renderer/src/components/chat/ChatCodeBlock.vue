<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { Check, Copy } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import IconButton from '@renderer/components/ui/IconButton.vue'
import { callApi, getApi } from '@renderer/composables/useApi'
import { prepareMermaidXYChart } from './mermaid-xy-chart'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  language?: string
  // Comark passes the parsed element via this prop.
  // eslint-disable-next-line vue/prop-name-casing
  __node?: unknown[]
}>()

const { t } = useI18n()
const code = ref<HTMLPreElement | null>(null)
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined
const streaming = inject<Readonly<Ref<boolean>>>('chat-markdown-streaming')
const diagramSrc = ref('')
const diagramReady = ref(false)
const mermaidSource = computed(() => {
  if (streaming?.value || props.language?.toLowerCase() !== 'mermaid') return ''
  const node = props.__node?.[2]
  const source = Array.isArray(node) && node[0] === 'code' ? node[2] : undefined
  if (typeof source !== 'string' || source.length > 50_000) return ''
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
  const text = code.value?.textContent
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
  <div class="chat-code-block relative">
    <pre v-show="!diagramReady" ref="code" :language="language" v-bind="$attrs"><slot /></pre>
    <img
      v-if="diagramSrc"
      :src="diagramSrc"
      :alt="t('workspace.mermaidDiagram')"
      data-testid="chat-mermaid-diagram"
      class="block h-auto max-w-full rounded-[var(--radius-sm)]"
      @load="diagramReady = true"
      @error="diagramFailed"
    />
    <IconButton
      class="absolute right-2 bottom-2"
      :label="t('workspace.copyCode')"
      :title="copied ? t('diagnostics.copied') : t('workspace.copyCode')"
      data-testid="copy-message-code"
      @click="copy"
    >
      <Check v-if="copied" aria-hidden="true" class="size-3.5" />
      <Copy v-else aria-hidden="true" class="size-3.5" />
    </IconButton>
    <span role="status" class="sr-only">{{ copied ? t('diagnostics.copied') : '' }}</span>
  </div>
</template>
