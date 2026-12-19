import { it, expect, vi, beforeEach } from 'vitest'
import type { BrowserWindow } from 'electron'
import { capsule } from '@shared/skydive'
import { Desktop, bounds, openPrivacy, permissions } from './desktop'
const mock = vi.hoisted(() => ({
  sources: vi.fn(),
  open: vi.fn(),
  trusted: vi.fn(() => false),
  access: vi.fn(),
  crop: vi.fn(),
  destroy: vi.fn(),
  ignore: vi.fn(),
  show: vi.fn()
}))
vi.mock('electron', () => ({
  app: { isPackaged: true, getAppPath: () => process.cwd() },
  shell: { openExternal: mock.open },
  desktopCapturer: { getSources: mock.sources },
  systemPreferences: {
    getMediaAccessStatus: mock.access,
    isTrustedAccessibilityClient: mock.trusted
  },
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    dipToScreenPoint: (point: object) => point,
    getAllDisplays: () => [{ id: 2, bounds: { x: -1280, y: 0, width: 1280, height: 720 } }]
  },
  nativeImage: { createFromBitmap: () => image },
  BrowserWindow: class {
    setIgnoreMouseEvents = mock.ignore
    setContentProtection = vi.fn()
    setAlwaysOnTop = vi.fn()
    setVisibleOnAllWorkspaces = vi.fn()
    loadFile = vi.fn()
    showInactive = mock.show
    destroy = mock.destroy
    isDestroyed = () => false
  }
}))
const image = {
  getSize: () => ({ width: 640, height: 360 }),
  isEmpty: () => false,
  crop: mock.crop,
  resize: () => image,
  toBitmap: () => Buffer.alloc(640 * 360 * 4),
  toJPEG: () => Buffer.from('frame')
}
const bar = {
  isDestroyed: () => false,
  isVisible: () => false,
  isFocused: () => false
} as BrowserWindow
const signal = new AbortController().signal
beforeEach(() => {
  vi.clearAllMocks()
  mock.access.mockReturnValue('granted')
  mock.crop.mockReturnValue(image)
  mock.sources.mockResolvedValue([{ display_id: '2', thumbnail: image }])
})
it('only requests accessibility after a gesture and opens a fixed macOS privacy pane', async () => {
  if (process.platform !== 'darwin') {
    await expect(openPrivacy('accessibility')).rejects.toThrow()
    expect(mock.open).not.toHaveBeenCalled()
    return
  }
  expect(permissions().privacyApp).toBe('Pi-Harness')
  expect(mock.trusted).toHaveBeenCalledWith(false)
  expect(mock.open).not.toHaveBeenCalled()
  await openPrivacy('accessibility')
  expect(mock.trusted).toHaveBeenLastCalledWith(true)
  expect(mock.open).toHaveBeenCalledWith(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
  )
  await openPrivacy('screen')
  expect(mock.open).toHaveBeenLastCalledWith(expect.stringMatching(/Privacy_ScreenCapture$/))
  await openPrivacy('microphone')
  expect(mock.open).toHaveBeenLastCalledWith(expect.stringMatching(/Privacy_Microphone$/))
})
it('keeps screenshots and overlays off until selected, crops in display units and deduplicates', async () => {
  const d = new Desktop(bar)
  await expect(d.read(signal)).rejects.toThrow('share')
  expect(mock.sources).not.toHaveBeenCalled()
  d.select('display:2', { x: 60, y: 20, width: 400, height: 300 })
  expect(await d.sample(signal)).toBe(Buffer.from('frame').toString('base64'))
  expect(d.area).toEqual({ x: -1220, y: 20, width: 400, height: 300 })
  expect(mock.crop).toHaveBeenCalledWith({ x: 30, y: 10, width: 200, height: 150 })
  expect(await d.sample(signal)).toBeUndefined()
  await d.mark({ x: 500, y: 500 }, signal)
  expect(mock.ignore).toHaveBeenCalledWith(true)
  expect(mock.show).toHaveBeenCalledOnce()
  expect(await d.sample(signal)).toBeUndefined()
  expect(mock.sources).toHaveBeenCalledTimes(2)
  d.dispose()
  expect(mock.destroy).toHaveBeenCalledOnce()
  expect(d.area).toBeUndefined()
})
it('rejects missing or denied sources, out-of-bounds regions and cancelled frames', async () => {
  const d = new Desktop(bar)
  d.select('display:3')
  await expect(d.read(signal)).rejects.toThrow('display')
  d.select('display:2', { x: 1200, y: 0, width: 200, height: 100 })
  await expect(d.read(signal)).rejects.toThrow('region')
  d.select('window:5:0')
  await expect(d.read(signal)).rejects.toThrow('capture')
  await expect(d.perform('click', { x: 0, y: 0 }, signal)).rejects.toThrow('permission')
  d.select('display:2')
  const ctl = new AbortController()
  const pending = d.read(ctl.signal)
  ctl.abort()
  await expect(pending).rejects.toThrow()
  if (process.platform === 'darwin') {
    mock.access.mockReturnValue('denied')
    await expect(d.read(signal)).rejects.toThrow('permission')
  }
  d.dispose()
})
it('places the compact capsule below the menu bar and restores its anchor after expansion', () => {
  const workArea = { x: 0, y: 33, width: 1728, height: 1010 }
  const screen = {
    getDisplayMatching: () => ({ bounds: workArea, workArea }),
    getPrimaryDisplay: () => ({ workArea })
  } as unknown as typeof import('electron').screen
  const anchor = bounds(),
    size = { width: capsule.width, height: capsule.height }
  const bar = anchor.fit(screen, { x: -9999, y: -9999, ...size }, size)
  expect(bar).toEqual({ x: 727, y: 45, ...size })
  expect(anchor.fit(screen, anchor.fit(screen, bar, { width: 408, height: 504 }), size)).toEqual(
    bar
  )
})

it('keeps a shared display observation stable while reading accessibility controls', async () => {
  vi.stubEnv('DISPLAY', ':1')
  vi.stubEnv('WAYLAND_DISPLAY', '')
  mock.trusted.mockReturnValue(true)
  const desktop = new Desktop(bar)
  let start!: () => void
  let finish!: () => void
  const started = new Promise<void>((resolve) => (start = resolve))
  const finished = new Promise<void>((resolve) => (finish = resolve))
  const bitmap = vi.spyOn(image, 'toBitmap')
  try {
    desktop.select('display:2')
    Object.assign(desktop, {
      access: {
        run: async () => {
          start()
          await finished
          return null
        },
        focus: async () => null,
        close: vi.fn()
      }
    })
    const inspection = desktop.inspect(signal)
    await started
    bitmap.mockImplementation(() => Buffer.alloc(640 * 360 * 4, 1))
    const preview = await desktop.sample(signal)
    finish()
    await expect(inspection).resolves.toMatchObject({
      jpeg: Buffer.from('frame').toString('base64')
    })
    expect(preview).toBeUndefined()
    expect(mock.sources).toHaveBeenCalledTimes(1)
    await desktop.sample(signal)
    expect(mock.sources).toHaveBeenCalledTimes(2)
  } finally {
    finish()
    desktop.dispose()
    bitmap.mockRestore()
    mock.trusted.mockReturnValue(false)
    vi.unstubAllEnvs()
  }
})

it('protects captions on a shared display while leaving transparent desktop gaps usable', async () => {
  const fakeBar = {
    ...bar,
    isVisible: () => true,
    getBounds: () => ({ x: -1280, y: 0, width: 396, height: 220 })
  } as BrowserWindow
  const areas = [{ x: 100, y: 60, width: 140, height: 50 }]
  const d = new Desktop(fakeBar, () => areas)
  const pixels = Buffer.alloc(640 * 360 * 4)
  const bitmap = vi.spyOn(image, 'toBitmap').mockReturnValueOnce(pixels)
  try {
    d.select('display:2')
    await d.read(signal)
    expect(pixels[(35 * 640 + 55) * 4]).toBe(255)
    expect(pixels[(35 * 640 + 10) * 4]).toBe(0)
    expect(d['overBar']({ x: -1170, y: 70 })).toBe(true)
    expect(d['overBar']({ x: -1260, y: 70 })).toBe(false)
  } finally {
    bitmap.mockRestore()
    d.dispose()
  }
})
