import { app, nativeImage, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AppSettings } from '@shared/ipc/api-types'
import { isMingDynastyTheme, resolveAppIcon, type AppIconId } from '@shared/constants/app-icon'
import { log } from '../services/logger'
import { windowIconFromPath } from './window-icon'

type IconSettings = Pick<AppSettings, 'appIcon' | 'mascotStyle' | 'mascotUnlocked'>

export function appIconPath(id: AppIconId): string {
  const root = app.isPackaged
    ? path.join(process.resourcesPath, 'app-icons')
    : path.resolve(import.meta.dirname, '../../build/app-icons')
  return path.join(root, `${id}.png`)
}

export function selectedAppIconPath(settings: IconSettings): string {
  return appIconPath(
    resolveAppIcon(
      settings.appIcon,
      isMingDynastyTheme(settings.mascotStyle, settings.mascotUnlocked)
    )
  )
}

/** Cache location for the generated Windows window icons (never inside the install dir). */
function windowIconCachePath(id: AppIconId): string {
  return path.join(app.getPath('userData'), 'window-icons', `${id}.ico`)
}

const writtenWindowIcons = new Map<string, string | null>()

/** Clears the per-process cache; test seam only. */
export function resetWindowIconCache(): void {
  writtenWindowIcons.clear()
}

/**
 * The Windows taskbar draws its button from the icon resource attached to the
 * window. A multi-size `.ico` matches the exact pixel sizes the shell requests,
 * which a downscaled 1024px PNG does not always survive. Failures fall back to
 * the PNG path so the window still carries the selected icon.
 */
export function windowIconPath(settings: IconSettings): string {
  const id = resolveAppIcon(
    settings.appIcon,
    isMingDynastyTheme(settings.mascotStyle, settings.mascotUnlocked)
  )
  const source = appIconPath(id)
  if (process.platform !== 'win32') return source
  if (writtenWindowIcons.has(source)) return writtenWindowIcons.get(source) ?? source
  const target = windowIconCachePath(id)
  try {
    const cached =
      fs.existsSync(target) && fs.statSync(target).mtimeMs >= fs.statSync(source).mtimeMs
    if (!cached) {
      const ico = windowIconFromPath(source)
      if (!ico) throw new Error('icon could not be rendered')
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, ico)
    }
    writtenWindowIcons.set(source, target)
    return target
  } catch (error) {
    log.app.warn('window icon fallback to png', error)
    writtenWindowIcons.set(source, null)
    return source
  }
}

export function applyAppIcon(settings: IconSettings, window: BrowserWindow | null): void {
  try {
    if (process.platform === 'darwin') {
      const image = nativeImage.createFromPath(selectedAppIconPath(settings))
      if (image.isEmpty()) {
        log.app.warn('selected application icon could not be loaded')
        return
      }
      app.dock?.setIcon(image)
      return
    }
    if (!window || window.isDestroyed()) return
    // `setIcon` reads the path, so it accepts the generated `.ico` directly.
    window.setIcon(windowIconPath(settings))
  } catch (error) {
    log.app.warn('failed to apply application icon', error)
  }
}
