import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage, type Page } from '../fixtures'
import { openOverflowPage } from '../navigation'
import { openSession, VIEWPORT } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'

const { output, name, capture, install } = setupScenePack('spring-of-the-goat')
async function motion(page: Page, enabled: boolean) {
  const lantern = page.getByTestId('theme-scene').locator('.sky-right')
  await expect
    .poll(() => lantern.evaluate((node) => node.getAnimations({ subtree: true }).length))
    .toBe(enabled ? 2 : 0)
}

test('Spring of the Goat keeps one paper goat in the margin and respects motion settings', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.clock.setSystemTime(new Date(2027, 1, 6, 12))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const cwd = setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, shellId)
  await mockSessionContextUsage(electronApp, id)
  await mockSessionContextUsage(electronApp, longId)
  await install(page)
  await openSession(page, { cwd, sessionId: id, title: '桌面工作台布局' })
  const scene = page.getByTestId('theme-scene')
  const goat = scene.locator('[data-scene-subject]')
  const band = page.locator('[data-chat-band]')
  const code = page.locator('.assistant-message-body pre code')
  await expect(code).toContainText('Aurora Studio')
  await expect(goat).toHaveCount(1)
  await expect(goat).toHaveAttribute('data-scene-subject', 'goat')
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(scene).toHaveAttribute('aria-hidden', 'true')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  expect(await page.locator('body').innerText()).not.toMatch(/\b(?:19|20)\d{2}\b/)
  await page.mouse.move(12, 380)
  await capture(page, 'workspace')
  await motion(page, true)
  // Playwright forces focus even when the native window is hidden. Exercise the
  // visibility listener directly and restore the native getter before continuing.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await motion(page, false)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await motion(page, true)
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      ...VIEWPORT,
      deviceScaleFactor: 2,
      mobile: false
    })
    await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(2)
    const highDpi = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    fs.writeFileSync(path.join(output, 'hidpi.png'), Buffer.from(highDpi.data, 'base64'))
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await cdp.detach()
  }
  await electronApp.evaluate(({ clipboard }) => {
    clipboard.writeText = (value: string) => Reflect.set(globalThis, 'sceneCopiedText', value)
  })
  await page.locator('.app-navigation-rail a[href="#/workspace"]').hover()
  await expect(page.getByRole('tooltip')).toHaveCSS('background-color', 'rgb(255, 251, 244)')
  await page.getByTestId('workspace-search').click()
  const palette = page.getByRole('dialog').filter({ has: page.getByTestId('palette-input') })
  await expect(palette).toHaveCSS('background-color', 'rgb(255, 251, 244)')
  await expect(page.getByTestId('palette-input')).toBeFocused()
  await palette.evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished))
  })
  await capture(page, 'palette')
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
  await code.selectText()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('Aurora Studio')
  await code.click()
  await page.getByTestId('copy-message-code').click()
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'sceneCopiedText')))
    .toContain('Aurora Studio')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await motion(page, false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await motion(page, true)
  for (const [width, height] of [
    [1920, 1080],
    [1600, 1000],
    [1366, 768],
    [1280, 800],
    [1024, 768]
  ]) {
    await page.setViewportSize({ width, height })
    expect(await page.evaluate(() => window.innerWidth)).toBe(width)
    if (width === 1024) {
      await expect(goat).toBeHidden()
      await expect(scene.locator('.sky-left')).toBeHidden()
      await expect(scene.locator('.sky-right')).toBeHidden()
    } else {
      await expect(goat).toBeVisible()
      const rect = await goat.boundingBox()
      for (const area of [band, page.locator('.command-console-input')]) {
        const box = await area.boundingBox()
        expect(box!.x + box!.width).toBeLessThanOrEqual(rect!.x)
      }
      const sceneBox = (await scene.boundingBox())!
      expect(sceneBox.y + sceneBox.height).toBeCloseTo(height, 0)
      expect(rect!.y + rect!.height).toBeLessThan(sceneBox.y + sceneBox.height)
    }
    if (width !== 1600) await capture(page, 'workspace-' + width)
  }
  await page.setViewportSize(VIEWPORT)
  await page.getByTestId('workspace-model-select').getByRole('button').click()
  await expect(page.getByTestId('composer-model-panel')).toBeVisible()
  await capture(page, 'models')
  await page.keyboard.press('Escape')
  await page.getByTestId('workspace-toggle-files').click()
  await page.getByRole('button', { name: 'theme.ts', exact: true }).click()
  await expect(page.getByTestId('file-code-view')).toContainText('paper')
  await expect(goat).toBeHidden()
  await capture(page, 'file')
  await page.getByTestId('workspace-collapse-files').click()
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await expect(page.locator('[data-scene-option]')).toHaveCount(0)
  const preview = page.getByTestId('theme-scene-preview')
  await expect(preview.locator('.subject')).toBeVisible()
  await capture(page, 'settings')
  await page.getByTestId('scene-visible').click()
  await expect(preview.locator('.subject')).toHaveCount(0)
  await page.getByTestId('scene-visible').click()
  await page.getByTestId('scene-motion').click()
  await page.getByTestId('scene-texture').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(goat).toBeVisible()
  await motion(page, false)
  await expect(page.locator('.workspace-control-panel')).not.toHaveCSS(
    'background-image',
    /rice-paper/
  )
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-motion').click()
  await page.getByTestId('scene-texture').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.locator('.workspace-control-panel')).toHaveCSS('background-image', /rice-paper/)
  await page
    .getByTestId('session-row-' + shellId)
    .getByRole('button', { name: '检查工作区文件', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body')).toContainText('有新的修改')
  await page.getByTestId('assistant-turn-duration').click()
  const tool = page.getByTestId('message-activity').locator('.tool-call-hud')
  await tool.locator('summary').click()
  await expect(tool.locator('pre').last()).toContainText('AM theme.ts')
  await capture(page, 'shell')
  await openOverflowPage(page, 'git')
  await page
    .getByTestId('git-commit-panel')
    .getByText(/theme\.ts$/)
    .first()
    .click()
  const diff = page.getByTestId('git-working-diff')
  await expect(diff).toContainText('#fff5e9')
  await expect(diff).toContainText('#38241d')
  await expect(diff.locator('.diff-line--addition').first()).toBeVisible()
  await capture(page, 'git-diff')
  await page.locator('a[href="#/workspace"]').click()
  await page
    .getByTestId('session-row-' + longId)
    .getByRole('button', { name: '对照主题配色', exact: true })
    .click()
  await motion(page, true)
  const themed = await scrollSample(page)
  const originalWidth = await band.evaluate((node) => node.clientWidth)
  await expect(page.locator('.command-execute-button')).toBeEnabled()
  await expect(page.locator('.command-console-input')).toHaveCSS(
    'border-top-color',
    'rgb(217, 139, 99)'
  )
  await capture(page, 'long-session')
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.locator('[data-mascot-option="none"]').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(scene).toHaveCount(0)
  const plain = await scrollSample(page)
  expect(await band.evaluate((node) => node.clientWidth)).toBe(originalWidth)
  fs.writeFileSync(
    path.join(output, 'performance.json'),
    JSON.stringify({ messages: 300, themed, plain }, null, 2)
  )
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-market').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  await card.getByRole('button', { name: '卸载' }).click()
  await expect(card.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  await expect(page.locator('html')).not.toHaveAttribute('style', /--market-spring-/)
})

test('Spring of the Goat keeps the editor usable if local artwork fails to load', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir,
  testUserData
}) => {
  const cwd = setupProject(piAgentDir, workspaceRoot)
  await page.setViewportSize(VIEWPORT)
  await mockSessionContextUsage(electronApp, id)
  await install(page)
  // Only corrupt the installed copy in the isolated profile, before opening the first scene.
  const art = path.join(
    testUserData,
    'market',
    'themes',
    'spring-of-the-goat',
    'assets',
    'decorations'
  )
  fs.writeFileSync(path.join(art, 'zodiac-goat.webp'), 'bad image')
  fs.unlinkSync(path.join(art, 'lantern.svg'))
  const native = await electronApp.browserWindow(page)
  await native.evaluate((win) => win.webContents.session.clearCache())
  await page.clock.setFixedTime(new Date(2027, 1, 6, 12))
  await page.reload()
  await page.getByTestId('settings-section-mascot').click()
  await openSession(page, { cwd, sessionId: id, title: '桌面工作台布局' })
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  const scene = page.getByTestId('theme-scene')
  await expect(scene).toBeVisible()
  const results = await scene.evaluate(async (root) => {
    const decoded = async (selector: string, pseudo?: string) => {
      const img = new Image()
      const background = getComputedStyle(root.querySelector(selector)!, pseudo).backgroundImage
      img.src = background.match(/url\("([^"]+)"\)/)![1]
      return img.decode().then(
        () => true,
        () => false
      )
    }
    return Promise.all([
      decoded('.subject'),
      decoded('.sky-right', '::before'),
      decoded('.sky-left')
    ])
  })
  expect(results).toEqual([false, false, true])
  const editor = page.getByTestId('composer-editor')
  await editor.click()
  await editor.fill('素材缺失时仍可正常输入')
  await expect(editor).toContainText('仍可正常输入')
  await page.screenshot({ path: path.join(output, 'fallback.png'), scale: 'css' })
})
