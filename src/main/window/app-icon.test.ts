import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildIco, iconPngSizes, isIcoBuffer, WINDOW_ICON_SIZES } from './window-icon'

const mocks = vi.hoisted(() => ({
  isPackaged: false,
  userData: '',
  setDockIcon: vi.fn(),
  setWindowIcon: vi.fn(),
  createFromPath: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return mocks.isPackaged
    },
    getPath: () => mocks.userData,
    dock: { setIcon: mocks.setDockIcon }
  },
  nativeImage: { createFromPath: mocks.createFromPath }
}))

vi.mock('../services/logger', () => ({ log: { app: { warn: vi.fn() } } }))

import { applyAppIcon, resetWindowIconCache, selectedAppIconPath, windowIconPath } from './app-icon'

const classic = { appIcon: 'classic', mascotStyle: 'none', mascotUnlocked: false } as const
const originalPlatform = process.platform
const isWindows = originalPlatform === 'win32'

/** A fake source image that resize() can shrink, like Electron's NativeImage. */
function fakeImage(empty = false): unknown {
  return {
    isEmpty: () => empty,
    resize: ({ width }: { width: number }) => ({ toPNG: () => Buffer.from(`png-${width}`) })
  }
}

beforeEach(() => {
  mocks.isPackaged = false
  mocks.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-harness-icon-'))
  mocks.createFromPath.mockReturnValue(fakeImage())
  resetWindowIconCache()
  vi.clearAllMocks()
})

afterEach(() => {
  fs.rmSync(mocks.userData, { recursive: true, force: true })
})

describe('application icon', () => {
  it('selects Ming only for active Ming themes and keeps a manual override', () => {
    expect(
      selectedAppIconPath({ appIcon: 'auto', mascotStyle: 'mingMoon', mascotUnlocked: true })
    ).toMatch(/ming\.png$/)
    expect(
      selectedAppIconPath({
        appIcon: 'auto',
        mascotStyle: 'zhangJuzhengSnow',
        mascotUnlocked: true
      })
    ).toMatch(/ming\.png$/)
    expect(
      selectedAppIconPath({ appIcon: 'auto', mascotStyle: 'office', mascotUnlocked: true })
    ).toMatch(/classic\.png$/)
    expect(
      selectedAppIconPath({ appIcon: 'quantum', mascotStyle: 'mingSnow', mascotUnlocked: true })
    ).toMatch(/quantum\.png$/)
  })

  it.runIf(isWindows)('gives the window a multi-size .ico under userData', () => {
    const iconPath = windowIconPath(classic)
    expect(iconPath.endsWith('.ico')).toBe(true)
    expect(iconPath.startsWith(mocks.userData)).toBe(true)
    expect(isIcoBuffer(fs.readFileSync(iconPath))).toBe(true)
  })

  it.runIf(isWindows)('reuses the cached .ico instead of re-rendering it', () => {
    const first = windowIconPath(classic)
    const before = fs.statSync(first).mtimeMs
    expect(windowIconPath(classic)).toBe(first)
    expect(fs.statSync(first).mtimeMs).toBe(before)
  })

  it.runIf(isWindows)('falls back to the source PNG when rendering fails', () => {
    mocks.createFromPath.mockReturnValue(fakeImage(true))
    expect(windowIconPath(classic)).toMatch(/classic\.png$/)
  })

  it.runIf(isWindows)('applies the .ico path to the window', () => {
    const window = { isDestroyed: () => false, setIcon: mocks.setWindowIcon }
    applyAppIcon(classic, window as never)
    expect(mocks.setWindowIcon).toHaveBeenCalledWith(expect.stringMatching(/\.ico$/))

    const path = mocks.setWindowIcon.mock.calls[0]![0] as string
    expect(isIcoBuffer(fs.readFileSync(path))).toBe(true)
  })

  it.runIf(!isWindows)('keeps the plain image on other platforms', () => {
    const window = { isDestroyed: () => false, setIcon: mocks.setWindowIcon }
    applyAppIcon(classic, window as never)
    expect(mocks.createFromPath).toHaveBeenCalledWith(expect.stringMatching(/classic\.png$/))
  })
})

describe('window icon container', () => {
  it('renders one PNG payload per requested size', () => {
    const images = iconPngSizes(fakeImage() as never)
    expect(images.map((image) => image.size)).toEqual([...WINDOW_ICON_SIZES])
    expect(images[0]!.png.equals(Buffer.from('png-16'))).toBe(true)
  })

  it('renders nothing for an empty source image', () => {
    expect(iconPngSizes(fakeImage(true) as never)).toEqual([])
  })

  it('packs an ICO header, directory and payloads', () => {
    const ico = buildIco([
      { size: 16, png: Buffer.from('a') },
      { size: 32, png: Buffer.from('bb') }
    ])
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(2)
    expect(isIcoBuffer(ico)).toBe(true)
    // Payload lengths are preserved in the second directory entry.
    expect(ico.readUInt32LE(6 + 16 + 8)).toBe(2)
  })

  it('stores 256px entries as a zero byte and rejects empty input', () => {
    const ico = buildIco([{ size: 256, png: Buffer.from('x') }])
    expect(ico[6]).toBe(0)
    expect(() => buildIco([])).toThrow()
    expect(isIcoBuffer(Buffer.from('not an ico'))).toBe(false)
  })
})
