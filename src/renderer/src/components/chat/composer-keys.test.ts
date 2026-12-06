import { describe, expect, it } from 'vitest'
import {
  shouldQueueComposerKey,
  shouldSendComposerKey,
  type ComposerKeyEvent
} from './composer-keys'

function keyEvent(overrides: Partial<ComposerKeyEvent> = {}): ComposerKeyEvent {
  return {
    key: 'Enter',
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...overrides
  }
}

describe('composer keyboard behavior', () => {
  it('sends on Enter', () => {
    expect(shouldSendComposerKey(keyEvent())).toBe(true)
    expect(shouldQueueComposerKey(keyEvent())).toBe(false)
  })

  it('keeps Shift+Enter for a newline', () => {
    expect(shouldSendComposerKey(keyEvent({ shiftKey: true }))).toBe(false)
    expect(shouldQueueComposerKey(keyEvent({ shiftKey: true, metaKey: true }))).toBe(false)
  })

  it('queues on Cmd+Enter or Ctrl+Enter instead of sending', () => {
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      expect(shouldQueueComposerKey(keyEvent(modifier))).toBe(true)
      expect(shouldSendComposerKey(keyEvent(modifier))).toBe(false)
    }
  })

  it('does not send while an input method is confirming text', () => {
    expect(shouldSendComposerKey(keyEvent({ isComposing: true }))).toBe(false)
    expect(shouldSendComposerKey(keyEvent({ keyCode: 229 }))).toBe(false)
    expect(shouldQueueComposerKey(keyEvent({ metaKey: true, isComposing: true }))).toBe(false)
    expect(shouldQueueComposerKey(keyEvent({ ctrlKey: true, keyCode: 229 }))).toBe(false)
  })

  it('ignores non-Enter keys', () => {
    expect(shouldSendComposerKey(keyEvent({ key: 'a', keyCode: 65 }))).toBe(false)
    expect(shouldQueueComposerKey(keyEvent({ key: 'a', keyCode: 65, metaKey: true }))).toBe(false)
  })
})
