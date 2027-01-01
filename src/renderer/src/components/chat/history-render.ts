import type { ObjectDirective } from 'vue'

// Keep the full text and navigation targets available while older turns mount.
// One queue per renderer prevents several long transcripts filling the same frame.
const pending = new Map<Element, () => void>()
let frame: number | undefined
let observer: IntersectionObserver | undefined

function remove(node: Element) {
  if (!pending.delete(node)) return
  observer?.unobserve(node)
  if (pending.size) return
  observer?.disconnect()
  observer = undefined
  if (frame !== undefined) cancelAnimationFrame(frame)
  frame = undefined
}

function mount(node: Element) {
  const render = pending.get(node)
  remove(node)
  render?.()
}

function flush() {
  frame = undefined
  // Vue flushes the component updates after this callback, so bound the batch
  // by count rather than the time spent setting reactive flags.
  let remaining = 48
  for (const node of pending.keys()) {
    mount(node)
    if (!--remaining) break
  }
  if (pending.size) frame = requestAnimationFrame(flush)
}

export function scheduleHistoryTurn(node: Element, render: () => void) {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) if (entry.isIntersecting) mount(entry.target)
    },
    { rootMargin: '600px' }
  )
  pending.set(node, render)
  observer.observe(node)
  frame ??= requestAnimationFrame(flush)
  return () => remove(node)
}

// When a rendered turn leaves the tail, Chromium can use the intrinsic size
// estimate for a frame before content-visibility remembers its actual height.
export const vChatTail: ObjectDirective<HTMLElement, boolean> = {
  beforeMount(el, { value }) {
    el.toggleAttribute('data-chat-tail', value)
  },
  beforeUpdate(el, { value, oldValue }) {
    if (value === oldValue) return
    if (!value) {
      const height = el.getBoundingClientRect().height
      if (height > 0) el.style.containIntrinsicHeight = `auto ${height}px`
    }
    el.toggleAttribute('data-chat-tail', value)
  }
}
