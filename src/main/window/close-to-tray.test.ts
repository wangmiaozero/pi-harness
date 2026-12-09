import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { installCloseToTray } from './close-to-tray'

function fakeWindow() {
  const listeners = new Map<string, (event: { preventDefault(): void }) => void>()
  const win = {
    isDestroyed: () => false,
    hide: vi.fn(),
    on: vi.fn((event: string, listener: (event: { preventDefault(): void }) => void) => {
      listeners.set(event, listener)
      return win
    }),
    close: (): boolean => {
      const listener = listeners.get('close')
      if (!listener) return false
      let prevented = false
      listener({ preventDefault: () => (prevented = true) })
      return prevented
    }
  }
  return win
}

afterEach(() => vi.clearAllMocks())

describe('close to tray', () => {
  it('hides the window instead of closing it while the app keeps running', () => {
    const win = fakeWindow()
    const onHide = vi.fn()
    installCloseToTray(win as unknown as BrowserWindow, { isQuitting: () => false, onHide })
    expect(win.close()).toBe(true)
    expect(win.hide).toHaveBeenCalledOnce()
    expect(onHide).toHaveBeenCalledOnce()
  })

  it('lets a real quit destroy the window', () => {
    const win = fakeWindow()
    installCloseToTray(win as unknown as BrowserWindow, { isQuitting: () => true })
    expect(win.close()).toBe(false)
    expect(win.hide).not.toHaveBeenCalled()
  })

  it('ignores a destroyed window', () => {
    const win = fakeWindow()
    win.isDestroyed = () => true
    installCloseToTray(win as unknown as BrowserWindow, { isQuitting: () => false })
    expect(win.close()).toBe(true)
    expect(win.hide).not.toHaveBeenCalled()
  })
})
