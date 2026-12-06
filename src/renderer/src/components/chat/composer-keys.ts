export interface ComposerKeyEvent {
  key: string
  shiftKey: boolean
  isComposing: boolean
  keyCode: number
  metaKey?: boolean
  ctrlKey?: boolean
}

function isPlainEnter(event: ComposerKeyEvent): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229
}

/** Enter sends; Shift+Enter inserts a newline. IME confirmation must never send. */
export function shouldSendComposerKey(event: ComposerKeyEvent): boolean {
  return isPlainEnter(event) && !event.metaKey && !event.ctrlKey
}

/** Cmd+Enter (macOS) or Ctrl+Enter adds the draft to the task queue. */
export function shouldQueueComposerKey(event: ComposerKeyEvent): boolean {
  return isPlainEnter(event) && Boolean(event.metaKey || event.ctrlKey)
}
