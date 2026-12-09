/**
 * System tray entry.
 *
 * Closing the main window hides it instead of destroying it (see
 * `close-to-tray.ts`), so the tray entry is the way back in: a click opens the
 * same two actions as the context menu — open the window, quit the app.
 */

import { Menu, Tray, nativeImage } from 'electron'
import type { MenuItemConstructorOptions, NativeImage } from 'electron'
import type { AppSettings } from '@shared/ipc/api-types'
import { APP_NAME } from '@shared/constants/index'
import { isChineseLocale, resolveAppLocale } from '@shared/constants/language'
import { log } from '../services/logger'

export interface AppTrayActions {
  open(): void
  quit(): void
}

export interface AppTrayLabels {
  open: string
  quit: string
}

/** Menubar/panel icons are pixel-sized and never scaled from the 1024px app icon. */
const TRAY_ICON_SIZE: Record<string, number> = { darwin: 18, win32: 16, linux: 22 }

/**
 * A double-click arrives as two clicks plus its own event, so the single-click
 * menu waits this long before opening and a double-click cancels it.
 */
export const TRAY_MENU_DELAY_MS = 180

export function trayLabels(language: AppSettings['language'], appLocale: string): AppTrayLabels {
  if (isChineseLocale(resolveAppLocale(language, appLocale)))
    return { open: '打开 Pi-Harness', quit: '关闭 Pi-Harness' }
  return { open: 'Open Pi-Harness', quit: 'Quit Pi-Harness' }
}

/** Pure template builder — unit-testable without a running Electron app. */
export function buildTrayMenuTemplate(
  language: AppSettings['language'],
  appLocale: string,
  actions: AppTrayActions
): MenuItemConstructorOptions[] {
  const labels = trayLabels(language, appLocale)
  return [
    { id: 'open', label: labels.open, click: () => actions.open() },
    { type: 'separator' },
    { id: 'quit', label: labels.quit, click: () => actions.quit() }
  ]
}

export function createTrayImage(
  iconPath: string,
  platform: string = process.platform
): NativeImage {
  const image = nativeImage.createFromPath(iconPath)
  if (image.isEmpty()) return image
  const size = TRAY_ICON_SIZE[platform] ?? 16
  return image.resize({ width: size, height: size, quality: 'best' })
}

/**
 * Owns the single tray instance. Electron requires the reference to stay
 * alive for the icon to remain in the tray.
 */
export class AppTrayController {
  private tray: Tray | null = null
  private menuTimer: ReturnType<typeof setTimeout> | null = null
  private language: AppSettings['language']
  private iconPath: string
  private readonly appLocale: string
  private readonly actions: AppTrayActions

  constructor(options: {
    language: AppSettings['language']
    iconPath: string
    appLocale: string
    actions: AppTrayActions
  }) {
    this.language = options.language
    this.iconPath = options.iconPath
    this.appLocale = options.appLocale
    this.actions = options.actions
  }

  start(): void {
    if (this.tray) return
    const image = createTrayImage(this.iconPath)
    if (image.isEmpty()) {
      log.app.warn('tray icon could not be loaded; the tray entry stays unavailable')
      return
    }
    try {
      const tray = new Tray(image)
      tray.setToolTip(APP_NAME)
      // A double click opens the window on every platform that reports it.
      tray.on('double-click', () => {
        this.cancelMenu()
        this.actions.open()
      })
      // macOS opens the context menu on its own; elsewhere a left click asks
      // for it explicitly.
      if (process.platform !== 'darwin') tray.on('click', () => this.scheduleMenu(tray))
      this.tray = tray
      this.refreshMenu()
    } catch (error) {
      // A desktop without a status-notifier host is not a reason to fail startup.
      log.app.warn('system tray unavailable', error)
    }
  }

  updateIcon(iconPath: string): void {
    if (this.iconPath === iconPath) return
    this.iconPath = iconPath
    if (!this.tray) return
    const image = createTrayImage(iconPath)
    if (image.isEmpty()) {
      log.app.warn('tray icon could not be loaded; keeping the previous image')
      return
    }
    this.tray.setImage(image)
  }

  updateLanguage(language: AppSettings['language']): void {
    if (this.language === language) return
    this.language = language
    this.refreshMenu()
  }

  destroy(): void {
    this.cancelMenu()
    this.tray?.destroy()
    this.tray = null
  }

  private scheduleMenu(tray: Tray): void {
    this.cancelMenu()
    this.menuTimer = setTimeout(() => {
      this.menuTimer = null
      tray.popUpContextMenu()
    }, TRAY_MENU_DELAY_MS)
  }

  private cancelMenu(): void {
    if (!this.menuTimer) return
    clearTimeout(this.menuTimer)
    this.menuTimer = null
  }

  private refreshMenu(): void {
    this.tray?.setContextMenu(
      Menu.buildFromTemplate(buildTrayMenuTemplate(this.language, this.appLocale, this.actions))
    )
  }
}
