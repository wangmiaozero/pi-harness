import { test, expect } from './fixtures'
import type { ElectronApplication } from '@playwright/test'

function mainWindowState(electronApp: ElectronApplication) {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(
      (candidate) => !candidate.webContents.getURL().includes('overlay.html')
    )
    return {
      exists: Boolean(win),
      visible: win?.isVisible() ?? null,
      destroyed: win?.isDestroyed() ?? null
    }
  })
}

test.describe('System tray', () => {
  test('closing the window hides it instead of quitting the app', async ({ page, electronApp }) => {
    await expect.poll(() => mainWindowState(electronApp)).toMatchObject({ visible: true })
    // Windows draws its own trailing controls; both call the same window.close().
    if (process.platform === 'win32') await page.evaluate(() => window.piSwitch.window.close())
    else await page.getByTestId('titlebar-window-close').click()
    // Hidden, not destroyed: the agent host and its renderer keep running.
    await expect
      .poll(() => mainWindowState(electronApp))
      .toMatchObject({ exists: true, visible: false, destroyed: false })
    expect(
      await page.evaluate(
        () => document.querySelectorAll('[data-testid="app-navigation-rail"]').length
      )
    ).toBe(1)
    // The tray entry reopens the same window, so the open conversation survives.
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find(
        (candidate) => !candidate.webContents.getURL().includes('overlay.html')
      )
      win?.show()
    })
    await expect.poll(() => mainWindowState(electronApp)).toMatchObject({ visible: true })
    await expect(page.getByTestId('app-navigation-rail')).toBeVisible()
  })
})
