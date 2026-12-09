/**
 * Hide the main window instead of destroying it when the user closes it.
 *
 * The agent keeps running in the main process while the window is hidden, and
 * the tray entry brings the very same window back. A real quit (tray menu,
 * app menu, OS shutdown) must not be intercepted, otherwise the app could
 * never exit.
 */

import type { BrowserWindow } from 'electron'

export interface CloseToTrayOptions {
  /** True once a real quit started. */
  isQuitting(): boolean
  /** Called after the window was hidden (e.g. to explain where it went). */
  onHide?(): void
}

export function installCloseToTray(window: BrowserWindow, options: CloseToTrayOptions): void {
  window.on('close', (event: { preventDefault(): void }) => {
    if (options.isQuitting()) return
    event.preventDefault()
    if (window.isDestroyed()) return
    window.hide()
    options.onHide?.()
  })
}
