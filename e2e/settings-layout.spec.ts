import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from './fixtures'
import { IPC_INVOKE } from '../src/shared/ipc/channels'

test.use({ themePacks: true })

const { version: APP_VERSION } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
  version: string
}

test('uses a conventional settings sidebar and displays the current application version', async ({
  electronApp,
  page
}, testInfo) => {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'soft-light')
  expect(
    await page.evaluate(() => window.piSwitch.settings.get().then((settings) => settings.theme))
  ).toBe('soft-light')
  await page.setViewportSize({ width: 1712, height: 1006 })
  await page.evaluate(() => window.piSwitch.settings.set({ theme: 'dark' }))
  await page.locator('a[href="#/settings"]').click()

  const layout = page.getByTestId('settings-layout')
  const sidebar = page.getByTestId('settings-home')
  await expect(layout).toBeVisible()
  await expect(page.locator('h1').filter({ hasText: /通用|General/ })).toBeVisible()
  await expect(page.locator('.settings-home-card')).toHaveCount(0)
  await expect(sidebar.getByTestId('settings-section-general')).toHaveAttribute(
    'aria-current',
    'page'
  )

  const sidebarBox = await sidebar.locator('..').boundingBox()
  expect(sidebarBox?.width).toBeCloseTo(220, 0)

  const version = page.getByTestId('settings-version')
  await expect(version).toContainText('Pi-Harness')
  await expect(version).toContainText(APP_VERSION)

  await electronApp.evaluate(({ ipcMain }, channel) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_event, target: unknown) => {
      const state = globalThis as typeof globalThis & { __piHarnessLastProjectLink?: unknown }
      state.__piHarnessLastProjectLink = target
      return { ok: true, data: undefined }
    })
  }, IPC_INVOKE.systemOpenProjectLink)

  await sidebar.getByTestId('settings-section-about').click()
  await expect(page.locator('h1').filter({ hasText: /关于|About/ })).toBeVisible()
  const about = page.getByTestId('about-settings')
  await expect(about).toContainText('wangmiao')
  await expect(about).toContainText('tuziling84@gmail.com')
  await expect(about).toContainText('https://github.com/wangmiaozero')
  await expect(about).toContainText('https://github.com/wangmiaozero/pi-harness')
  const sponsorship = page.getByTestId('about-sponsors')
  await expect(sponsorship.getByTestId('about-sponsor')).toBeVisible()
  await expect(sponsorship.getByRole('button')).toHaveCount(1)

  await page.getByTestId('about-author-link').click()
  await expect
    .poll(() =>
      electronApp.evaluate(
        () =>
          (globalThis as typeof globalThis & { __piHarnessLastProjectLink?: unknown })
            .__piHarnessLastProjectLink
      )
    )
    .toBe('author')

  await page.getByTestId('about-star').click()
  await expect
    .poll(() =>
      electronApp.evaluate(
        () =>
          (globalThis as typeof globalThis & { __piHarnessLastProjectLink?: unknown })
            .__piHarnessLastProjectLink
      )
    )
    .toBe('repository')

  await page.screenshot({
    path: path.join(
      process.env.PI_HARNESS_DESIGN_QA_DIR ?? testInfo.outputDir,
      'settings-layout-dark.png'
    )
  })
})

test('switches among three app icons and follows Ming themes by default', async ({ page }) => {
  await page.locator('a[href="#/settings"]').click()
  const titlebarIcon = page.getByTestId('titlebar-brand-icon')
  const iconSettings = page.getByTestId('app-icon-settings')
  await expect(iconSettings).toBeVisible()
  await expect(titlebarIcon).toHaveAttribute('src', /app-icon-classic/)

  await iconSettings.getByTestId('app-icon-option-quantum').click()
  await expect(titlebarIcon).toHaveAttribute('src', /quantum/)
  await expect
    .poll(() => page.evaluate(() => window.piSwitch.settings.get().then((s) => s.appIcon)))
    .toBe('quantum')

  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
  await expect(titlebarIcon).toHaveAttribute('src', /quantum/)

  await page.evaluate(async () => {
    await window.piSwitch.settings.unlockMascot('1024')
    await window.piSwitch.settings.set({ appIcon: 'auto', mascotStyle: 'mingSnow' })
  })
  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
  await expect(titlebarIcon).toHaveAttribute('src', /ming/)

  await page.evaluate(() => window.piSwitch.settings.set({ mascotStyle: 'office' }))
  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
  await expect(titlebarIcon).toHaveAttribute('src', /app-icon-classic/)
})

test('persists the input flame setting from General', async ({ page }) => {
  await page.locator('a[href="#/settings"]').click()
  const toggle = page.getByTestId('composer-fire-toggle')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect
    .poll(() =>
      page.evaluate(() => window.piSwitch.settings.get().then((s) => s.composerFireEnabled))
    )
    .toBe(true)

  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
})

test('persists the no-progress timeout from Workspace settings', async ({ page }) => {
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-workspace').click()
  const input = page.getByTestId('no-progress-timeout-input')
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('30')

  await input.fill('45')
  await expect
    .poll(() =>
      page.evaluate(() => window.piSwitch.settings.get().then((s) => s.noProgressTimeoutMs))
    )
    .toBe(2_700_000)

  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden({ timeout: 12_000 })
  await page.getByTestId('settings-section-workspace').click()
  await expect(page.getByTestId('no-progress-timeout-input')).toHaveValue('45')
})
