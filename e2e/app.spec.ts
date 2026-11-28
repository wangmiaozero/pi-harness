import { test, expect } from './fixtures'
import { IPC_INVOKE } from '../src/shared/ipc/channels'

test.describe('Application shell', () => {
  test('double-clicking the titlebar restores and maximizes the window', async ({
    page,
    electronApp
  }) => {
    test.skip(process.platform !== 'darwin', 'Native macOS titlebar regression')
    const window = await electronApp.browserWindow(page)
    await window.evaluate((window) => {
      window.unmaximize()
      window.setSize(1100, 760)
    })
    const area = page.getByTestId('titlebar-drag-area')
    await area.dblclick({ position: { x: 70, y: 16 } })
    await expect.poll(() => window.evaluate((window) => window.isMaximized())).toBe(true)
    await area.dblclick({ position: { x: 70, y: 16 } })
    await expect.poll(() => window.evaluate((window) => window.isMaximized())).toBe(false)
    const rightEdge = (await area.boundingBox())!.width - 40
    await area.dblclick({ position: { x: rightEdge, y: 16 } })
    await expect.poll(() => window.evaluate((window) => window.isMaximized())).toBe(true)
    await area.dblclick({ position: { x: (await area.boundingBox())!.width - 40, y: 16 } })
    await expect.poll(() => window.evaluate((window) => window.isMaximized())).toBe(false)
  })
  test('operates the leading window controls', async ({ page, electronApp }) => {
    test.skip(process.platform === 'win32', 'Windows uses trailing window controls')
    const controls = page.getByTestId('titlebar-window-controls')
    await expect(controls).toBeVisible()
    // Transformed no-drag regions can miss native hit testing on macOS.
    await expect(controls).toHaveCSS('transform', 'none')
    const dragArea = page.getByTestId('titlebar-drag-area')
    await expect(dragArea).toHaveCSS('-webkit-app-region', 'drag')
    // The header stays non-draggable; only the empty drag area opts in.
    await expect(page.locator('header.app-titlebar')).not.toHaveCSS('-webkit-app-region', 'drag')
    await page.getByTestId('app-navigation-rail').locator('a[href="#/workspace"]').click()
    await expect(page.getByTestId('workspace-sidebar-toggle')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    await expect(page.getByTestId('workspace-search')).toBeVisible()
    await expect(page.getByTestId('workspace-toggle-files')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    await expect(page.locator('.app-titlebar-brand-button')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    for (const action of ['close', 'minimize', 'maximize']) {
      await expect(page.getByTestId(`titlebar-window-${action}`)).toHaveCSS(
        '-webkit-app-region',
        'no-drag'
      )
    }
    const [dragBox, controlsBox] = await Promise.all([
      dragArea.boundingBox(),
      controls.boundingBox()
    ])
    expect(dragBox!.x).toBeGreaterThanOrEqual(controlsBox!.x + controlsBox!.width)
    await page.getByTestId('titlebar-window-maximize').click()
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => !win.webContents.getURL().includes('overlay.html'))
            ?.isMaximized()
        )
      )
      .toBe(true)
    await page.getByTestId('titlebar-window-maximize').click()
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => !win.webContents.getURL().includes('overlay.html'))
            ?.isMaximized()
        )
      )
      .toBe(false)
    await page.getByTestId('titlebar-window-minimize').click()
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => !win.webContents.getURL().includes('overlay.html'))
            ?.isMinimized()
        )
      )
      .toBe(true)
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find(
        (win) => !win.webContents.getURL().includes('overlay.html')
      )!
      win.restore()
      win.on('close', (event) => {
        event.preventDefault()
        win.setTitle('close-control-invoked')
      })
    })
    await page.getByTestId('titlebar-window-close').click()
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => !win.webContents.getURL().includes('overlay.html'))
            ?.getTitle()
        )
      )
      .toBe('close-control-invoked')
    await electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => !win.webContents.getURL().includes('overlay.html'))
        ?.removeAllListeners('close')
    })
  })

  test('keeps functional titlebar controls non-draggable on every platform', async ({ page }) => {
    // Keep all functional controls outside the native drag rectangle.
    await expect(page.locator('header.app-titlebar')).not.toHaveCSS('-webkit-app-region', 'drag')
    await expect(page.locator('.app-titlebar-brand-button')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    await page.getByTestId('app-navigation-rail').locator('a[href="#/workspace"]').click()
    await expect(page.getByTestId('workspace-sidebar-toggle')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    await expect(page.getByTestId('workspace-search')).toBeVisible()
    await expect(page.getByTestId('workspace-toggle-files')).toHaveCSS(
      '-webkit-app-region',
      'no-drag'
    )
    // Window controls differ per platform (mac dots vs Windows trailing buttons);
    // assert that no button inside the titlebar is ever draggable.
    const draggableButtons = await page
      .locator('header.app-titlebar button')
      .evaluateAll(
        (buttons) =>
          buttons.filter(
            (button) => getComputedStyle(button).getPropertyValue('-webkit-app-region') === 'drag'
          ).length
      )
    expect(draggableButtons).toBe(0)
  })

  test('shows the short flow with startup checks on each window load', async ({
    page
  }, testInfo) => {
    await page.reload()
    const startup = page.getByTestId('startup-animation')
    await expect(startup).toHaveAttribute('data-startup-variant', 'none')
    await expect(startup).toContainText('检测')
    await expect(startup).toHaveAttribute('data-flow-stage', 'title')
    await page.screenshot({ path: testInfo.outputPath('default-startup-flow.png') })
    await expect(page.getByTestId('startup-check-network')).toHaveCount(0)
    await expect(page.getByTestId('startup-check-node')).toContainText(
      /已就绪|未检测到|版本过低|检测失败/
    )
    await expect(page.getByTestId('startup-check-npm')).toContainText(/已就绪|未检测到|检测失败/)
    await expect(startup).toHaveAttribute('data-flow-stage', 'iris')
    await expect(startup).toHaveCount(0)
    await expect(page.getByTestId('app-shell')).toBeVisible()
  })

  test('opens the workspace while the optional theme catalog is still pending', async ({
    page,
    electronApp
  }) => {
    await electronApp.evaluate(({ ipcMain }, channel) => {
      let release!: () => void
      const pending = new Promise<void>((resolve) => {
        release = resolve
      })
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async () => {
        await pending
        return { ok: true, data: { themes: [], pets: [] } }
      })
      ipcMain.once('e2e:release-startup-catalog', release)
    }, IPC_INVOKE.marketInstalled)
    try {
      await page.reload()
      await expect(page.getByTestId('app-shell')).toBeAttached()
      const startup = page.getByTestId('startup-animation')
      await expect(startup).toHaveAttribute('data-startup-variant', 'pending')
      await expect(startup).toBeHidden({ timeout: 12_000 })
      await page.locator('a[href="#/workspace"]').click()
      await expect(page.getByTestId('composer-editor')).toBeVisible()
    } finally {
      await electronApp.evaluate(({ ipcMain }) => {
        ipcMain.emit('e2e:release-startup-catalog')
      })
    }
  })

  test('keeps the command palette open on outside clicks and closes by Escape or its close button', async ({
    page
  }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.keyboard.press('Meta+K')

    const palette = page.getByRole('dialog', { name: /命令面板|Command Palette/ })
    await expect(palette).toBeVisible()
    await page.mouse.click(5, 5)
    await expect(palette).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()
    await page.keyboard.press('Meta+K')
    await expect(palette).toBeVisible()
    await palette.getByRole('button', { name: /关闭|Close/ }).click()
    await expect(palette).toBeHidden()
  })

  test('uses a distinct startup quantum variant for each unlocked theme', async ({
    page
  }, testInfo) => {
    await page.evaluate(() => window.piSwitch.settings.unlockMascot('1024'))
    for (const style of [
      'maidWhite',
      'office',
      'starshipCockpit',
      'noirScholar',
      'moonlitMaid',
      'mingSnow',
      'mingMoon'
    ] as const) {
      await page.evaluate((mascotStyle) => window.piSwitch.settings.set({ mascotStyle }), style)
      await page.reload()
      await expect(page.getByTestId('startup-animation')).toHaveAttribute(
        'data-startup-variant',
        style
      )
      await expect(page.getByTestId('startup-animation')).toHaveCSS('background-color', /rgb\(/)
      await page.screenshot({ path: testInfo.outputPath(`startup-${style}.png`) })
    }

    await page.evaluate(() => window.piSwitch.settings.set({ mascotStyle: 'none' }))
    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveAttribute(
      'data-startup-variant',
      'none'
    )
  })
})
