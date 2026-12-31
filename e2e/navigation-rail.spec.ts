import path from 'node:path'
import { test, expect } from './fixtures'
import { openOverflowPage } from './navigation'

test('overflow navigation accepts an already open menu and waits for selection to finish', async ({
  page
}) => {
  const menu = page.getByTestId('navigation-more-menu')
  await page.getByTestId('navigation-more').click()
  await expect(menu).toBeVisible()
  await openOverflowPage(page, 'git')
  await expect(page).toHaveURL(/#\/git$/)
  await openOverflowPage(page, 'ai-sessions')
  await expect(page).toHaveURL(/#\/ai-sessions$/)
})

test('Home, Images and Models stay above More while Settings stays at the bottom', async ({
  page
}, testInfo) => {
  await page.setViewportSize({ width: 1200, height: 780 })
  const rail = page.getByTestId('app-navigation-rail')
  const more = page.getByTestId('navigation-more')
  const menu = page.getByTestId('navigation-more-menu')
  const settings = page.getByTestId('navigation-settings')
  await expect(rail.locator('nav a')).toHaveCount(3)
  await expect(rail.locator('nav a').first()).toHaveAttribute('href', '#/workspace')
  await expect(rail.locator('nav a').first()).toHaveAttribute('aria-label', '首页')
  await expect(rail.locator('nav a').nth(1)).toHaveAttribute('href', '#/images')
  await expect(rail.locator('nav a').nth(2)).toHaveAttribute('href', '#/models')
  await expect(rail.locator('nav a').first()).toHaveText('')
  expect((await rail.boundingBox())!.width).toBe(52)
  const railBox = (await rail.boundingBox())!
  const settingsBox = (await settings.boundingBox())!
  expect(railBox.y + railBox.height - settingsBox.y - settingsBox.height).toBeLessThanOrEqual(16)
  await rail.locator('nav a').first().hover()
  await expect(page.getByRole('tooltip')).toHaveText('首页')
  await page.screenshot({ path: path.join(testInfo.outputDir, 'navigation-home-tooltip.png') })
  const home = rail.locator('nav a').first()
  await home.click()
  await expect(home).toBeFocused()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.mouse.move(600, 400)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(rail.locator('nav a').nth(1)).toBeFocused()
  await expect(page.getByRole('tooltip')).toHaveText('图像')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.keyboard.press('Shift+Tab')
  await expect(home).toBeFocused()
  await expect(page.getByRole('tooltip')).toHaveText('首页')
  await page.mouse.move(600, 400)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await rail.locator('nav a').nth(2).hover()
  await expect(page.getByRole('tooltip')).toHaveText('模型')
  const printer = rail.getByRole('button', { name: '打印用量小票' })
  const printerBox = (await printer.boundingBox())!
  expect(printerBox.y + printerBox.height).toBeLessThan(
    (await rail.getByTestId('skydive-trigger').boundingBox())!.y
  )
  await printer.hover()
  await expect(page.getByRole('tooltip')).toHaveText('打印用量小票')
  await page.screenshot({
    path: testInfo.outputPath('navigation-printer.png'),
    clip: {
      x: railBox.x,
      y: printerBox.y - 16,
      width: 210,
      height: settingsBox.y + settingsBox.height - printerBox.y + 28
    }
  })
  await printer.click()
  const receipt = page.getByTestId('usage-receipt')
  await expect(receipt).toContainText('全部时间')
  await expect(receipt).toContainText('全部提供商')
  await expect(page).toHaveURL(/#\/workspace/)
  const sound = page.getByTestId('receipt-audio')
  const speaker = page.getByRole('button', { name: '打印音效', exact: true })
  await expect(speaker).toHaveAttribute('aria-pressed', 'true')
  await expect(sound).toHaveJSProperty('ended', true)
  const picker = page.getByTestId('receipt-sound-picker')
  const sounds = page.getByTestId('receipt-sound-menu')
  await expect(picker).toHaveText('柔和滚轮')
  await picker.click()
  await expect(sounds.getByRole('button', { name: /^试听/ })).toHaveCount(5)
  await page.screenshot({ path: testInfo.outputPath('receipt-sounds.png'), scale: 'css' })
  for (const name of ['轻声走纸', '复古打字机', '即拍相机', '气泡轻响']) {
    await sounds.getByRole('button', { name: '试听' + name, exact: true }).click()
    await expect(sound).toHaveJSProperty('readyState', 4)
    await expect(sound).toHaveJSProperty('paused', false)
    await expect(sounds.getByRole('button', { name: '停止试听' + name })).toBeVisible()
  }
  const lastPreview = await sound.getAttribute('src')
  await page.keyboard.press('Escape')
  await expect(sounds).toHaveCount(0)
  await expect(sound).toHaveJSProperty('paused', true)
  await expect(picker).toHaveText('柔和滚轮')
  await picker.click()
  await sounds.getByRole('button', { name: '气泡轻响', exact: true }).click()
  await expect(picker).toHaveText('气泡轻响')
  await page.keyboard.press('Escape')
  await expect(receipt).toHaveCount(0)
  await printer.click()
  await expect(picker).toHaveText('气泡轻响')
  await expect(sound).toHaveAttribute('src', lastPreview!)
  await expect(sound).toHaveJSProperty('ended', true)
  const print = page.getByRole('dialog').getByRole('button', { name: '打印', exact: true })
  await expect(print).toBeEnabled()
  await page.evaluate(() => {
    const original = window.print
    window.print = () => {
      window.print = original
      document.body.dataset.printRequested = 'true'
    }
  })
  await print.click()
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true')
  await expect(sound).toHaveJSProperty('paused', false)
  await speaker.click()
  await expect(sound).toHaveJSProperty('paused', true)
  await expect(speaker).toHaveAttribute('aria-pressed', 'false')
  await page.emulateMedia({ media: 'print' })
  await expect(receipt).toBeVisible()
  await expect(rail).toBeHidden()
  await expect(print).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await page.keyboard.press('Escape')
  await expect(receipt).toHaveCount(0)
  await expect(printer).toBeFocused()
  await settings.hover()
  await expect(page.getByRole('tooltip')).toHaveText('设置')
  await more.hover()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await more.click()
  await expect(menu.locator('a')).toHaveCount(3)
  await expect(menu.locator('a')).toHaveText(['Git', 'AI 会话', '能力中心'])
  await expect(menu.locator('[role="menuitemcheckbox"]')).toHaveCount(0)
  await page.screenshot({ path: path.join(testInfo.outputDir, 'navigation-more-light.png') })
  for (const destination of ['git', 'ai-sessions', 'skills']) {
    if (!(await menu.isVisible())) await more.click()
    await menu.locator(`a[href="#/${destination}"]`).click()
    await expect(page).toHaveURL(new RegExp(`#/${destination}`))
    await expect(menu).toBeHidden()
    await expect(more).toHaveClass(/bg-\[var\(--bg-surface-raised\)\]/)
  }
  await settings.click()
  await expect(page).toHaveURL(/#\/settings\//)
  await expect(settings).toHaveClass(/bg-\[var\(--bg-surface-raised\)\]/)
  await expect(more).not.toHaveClass(/bg-\[var\(--bg-surface-raised\)\]/)
  await page.evaluate(() => window.piSwitch.settings.set({ theme: 'dark' }))
  await page.reload()
  await expect(page.getByTestId('startup-animation')).toHaveCount(0)
  await more.click()
  await expect(menu).toBeVisible()
  await page.screenshot({ path: path.join(testInfo.outputDir, 'navigation-more-dark.png') })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(more).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await page.setViewportSize({ width: 900, height: 600 })
  const compactRail = (await rail.boundingBox())!
  const compactSettings = (await settings.boundingBox())!
  expect(compactRail.width).toBe(52)
  expect(
    compactRail.y + compactRail.height - compactSettings.y - compactSettings.height
  ).toBeLessThanOrEqual(16)
})

test('navigation width and bottom Settings remain fixed across skins', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 780 })
  await page.evaluate(() => window.piSwitch.settings.unlockMascot('1024'))
  for (const mascotStyle of ['none', 'starshipCockpit', 'mingMoon', 'zhangJuzhengSnow'] as const) {
    await page.evaluate(
      (mascotStyle) => window.piSwitch.settings.set({ theme: 'dark', mascotStyle }),
      mascotStyle
    )
    await page.reload()
    const rail = page.getByTestId('app-navigation-rail')
    await expect(rail.locator('nav a')).toHaveCount(3)
    expect((await rail.boundingBox())!.width).toBe(52)
    const railBox = (await rail.boundingBox())!
    const settingsBox = (await page.getByTestId('navigation-settings').boundingBox())!
    expect(railBox.y + railBox.height - settingsBox.y - settingsBox.height).toBeLessThanOrEqual(16)
    await page.getByTestId('navigation-more').click()
    await expect(page.getByTestId('navigation-more-menu').locator('a')).toHaveCount(3)
    await page.keyboard.press('Escape')
  }
})

test('More opens on click activation without hover and closes on a second click', async ({
  page
}) => {
  const more = page.getByTestId('navigation-more')
  const menu = page.getByTestId('navigation-more-menu')
  await page.mouse.move(600, 400)
  await more.evaluate((element) => (element as HTMLButtonElement).click())
  await expect(menu).toBeVisible()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await more.evaluate((element) => (element as HTMLButtonElement).click())
  await expect(menu).toBeHidden()
  await more.click()
  await openOverflowPage(page, 'git')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
})
