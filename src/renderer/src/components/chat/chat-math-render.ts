import katex from 'katex'
import { computed, defineComponent, h } from 'vue'

export function renderChatMath(source: string, displayMode: boolean): string {
  const delimiterLength = source.startsWith('$') && !source.startsWith('$$') ? 1 : 2
  try {
    return katex.renderToString(source.slice(delimiterLength, -delimiterLength).trim(), {
      displayMode,
      output: 'mathml',
      trust: false,
      maxSize: 20,
      strict: 'ignore'
    })
  } catch {
    // Keep the original formula readable when the expression cannot be typeset.
    return source.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  }
}

export const ChatMath = defineComponent({
  inheritAttrs: false,
  props: {
    content: { type: String, default: '' },
    class: { type: String, default: '' }
  },
  setup(props) {
    const display = computed(() => props.class === 'math block')
    const html = computed(() => renderChatMath(props.content, display.value))
    return () =>
      h(display.value ? 'div' : 'span', {
        class: display.value ? 'chat-math-display' : undefined,
        innerHTML: html.value
      })
  }
})
