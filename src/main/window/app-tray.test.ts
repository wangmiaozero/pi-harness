import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class FakeTray {
    static instances: FakeTray[] = []
    readonly handlers = new Map<string, () => void>()
    readonly setToolTip = vi.fn()
    readonly setContextMenu = vi.fn()
    readonly setImage = vi.fn()
    readonly popUpContextMenu = vi.fn()
    readonly destroy = vi.fn()
    constructor(public image: unknown) {
      FakeTray.instances.push(this)
    }
    on(event: string, handler: () => void): this {
      this.handlers.set(event, handler)
      return this
    }
  }
  return {
    FakeTray,
    createFromPath: vi.fn(),
    buildFromTemplate: vi.fn((template: unknown) => ({ template }))
  }
})

vi.mock('electron', () => ({
  Tray: mocks.FakeTray,
  Menu: { buildFromTemplate: mocks.buildFromTemplate },
  nativeImage: { createFromPath: mocks.createFromPath }
}))

import {
  AppTrayController,
  TRAY_MENU_DELAY_MS,
  buildTrayMenuTemplate,
  createTrayImage,
  trayLabels
} from './app-tray'

function fakeImage(empty = false) {
  const resized = { isEmpty: () => empty }
  const resize = vi.fn(() => resized)
  return { isEmpty: () => empty, resize, resized }
}

beforeEach(() => {
  mocks.FakeTray.instances = []
  vi.clearAllMocks()
  mocks.createFromPath.mockReturnValue(fakeImage())
})

describe('tray labels', () => {
  it('follows the resolved app locale', () => {
    expect(trayLabels('zh-CN', 'en-US')).toEqual({
      open: '打开 Pi-Harness',
      quit: '关闭 Pi-Harness'
    })
    expect(trayLabels('en-US', 'zh-CN')).toEqual({
      open: 'Open Pi-Harness',
      quit: 'Quit Pi-Harness'
    })
    expect(trayLabels('auto', 'zh-CN')).toMatchObject({ open: '打开 Pi-Harness' })
  })
})

describe('tray menu template', () => {
  it('offers exactly open and quit, in that order, wired to the actions', () => {
    const open = vi.fn()
    const quit = vi.fn()
    const template = buildTrayMenuTemplate('en-US', 'en-US', { open, quit })
    expect(template.map((item) => item.id ?? item.type)).toEqual(['open', 'separator', 'quit'])
    expect(template[0].label).toBe('Open Pi-Harness')
    expect(template[2].label).toBe('Quit Pi-Harness')
    ;(template[0].click as () => void)()
    ;(template[2].click as () => void)()
    expect(open).toHaveBeenCalledOnce()
    expect(quit).toHaveBeenCalledOnce()
  })
})

describe('tray image', () => {
  it('resizes the app icon to the platform tray size', () => {
    const image = fakeImage()
    mocks.createFromPath.mockReturnValue(image)
    createTrayImage('/icons/classic.png', 'darwin')
    expect(image.resize).toHaveBeenLastCalledWith({ width: 18, height: 18, quality: 'best' })
    createTrayImage('/icons/classic.png', 'win32')
    expect(image.resize).toHaveBeenLastCalledWith({ width: 16, height: 16, quality: 'best' })
  })

  it('returns an empty image untouched', () => {
    const image = fakeImage(true)
    mocks.createFromPath.mockReturnValue(image)
    const result = createTrayImage('/icons/missing.png', 'linux')
    expect(result).toBe(image)
    expect(image.resize).not.toHaveBeenCalled()
  })
})

describe('tray controller', () => {
  const actions = { open: vi.fn(), quit: vi.fn() }

  beforeEach(() => {
    actions.open.mockReset()
    actions.quit.mockReset()
  })

  it('installs the icon, tooltip and menu', () => {
    new AppTrayController({
      language: 'en-US',
      iconPath: '/icons/classic.png',
      appLocale: 'en-US',
      actions
    }).start()
    const tray = mocks.FakeTray.instances[0]
    expect(tray).toBeDefined()
    expect(tray.setToolTip).toHaveBeenCalledWith('Pi-Harness')
    expect(tray.setContextMenu).toHaveBeenCalledOnce()
    const built = mocks.buildFromTemplate.mock.calls[0][0] as { id?: string }[]
    expect(built.map((item) => item.id ?? 'separator')).toEqual(['open', 'separator', 'quit'])
  })

  it('opens the menu on a left click outside macOS', () => {
    vi.useFakeTimers()
    vi.stubGlobal('process', { ...process, platform: 'win32' })
    try {
      new AppTrayController({
        language: 'en-US',
        iconPath: '/icons/classic.png',
        appLocale: 'en-US',
        actions
      }).start()
      const tray = mocks.FakeTray.instances[0]
      tray.handlers.get('click')?.()
      expect(tray.popUpContextMenu).not.toHaveBeenCalled()
      vi.advanceTimersByTime(TRAY_MENU_DELAY_MS)
      expect(tray.popUpContextMenu).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('opens the window on a double click instead of a menu', () => {
    vi.useFakeTimers()
    vi.stubGlobal('process', { ...process, platform: 'win32' })
    try {
      new AppTrayController({
        language: 'en-US',
        iconPath: '/icons/classic.png',
        appLocale: 'en-US',
        actions
      }).start()
      const tray = mocks.FakeTray.instances[0]
      tray.handlers.get('click')?.()
      tray.handlers.get('click')?.()
      tray.handlers.get('double-click')?.()
      vi.advanceTimersByTime(TRAY_MENU_DELAY_MS)
      expect(actions.open).toHaveBeenCalledOnce()
      expect(tray.popUpContextMenu).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('leaves the click to macOS own context-menu behaviour but opens on a double click', () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' })
    new AppTrayController({
      language: 'en-US',
      iconPath: '/icons/classic.png',
      appLocale: 'en-US',
      actions
    }).start()
    const tray = mocks.FakeTray.instances[0]
    expect(tray.handlers.has('click')).toBe(false)
    tray.handlers.get('double-click')?.()
    expect(actions.open).toHaveBeenCalledOnce()
    expect(tray.popUpContextMenu).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('rebuilds the menu when the language changes and swaps the image on demand', () => {
    const controller = new AppTrayController({
      language: 'en-US',
      iconPath: '/icons/classic.png',
      appLocale: 'en-US',
      actions
    })
    controller.start()
    const tray = mocks.FakeTray.instances[0]
    controller.updateLanguage('en-US')
    expect(mocks.buildFromTemplate).toHaveBeenCalledOnce()
    controller.updateLanguage('zh-CN')
    expect(mocks.buildFromTemplate).toHaveBeenCalledTimes(2)
    expect(tray.setContextMenu).toHaveBeenCalledTimes(2)
    controller.updateIcon('/icons/quantum.png')
    expect(tray.setImage).toHaveBeenCalledOnce()
    controller.destroy()
    expect(tray.destroy).toHaveBeenCalledOnce()
  })

  it('stays inert when no tray exists yet', () => {
    const controller = new AppTrayController({
      language: 'en-US',
      iconPath: '/icons/classic.png',
      appLocale: 'en-US',
      actions
    })
    expect(() => controller.updateIcon('/icons/quantum.png')).not.toThrow()
    expect(() => controller.updateLanguage('zh-CN')).not.toThrow()
    expect(() => controller.destroy()).not.toThrow()
  })
})
