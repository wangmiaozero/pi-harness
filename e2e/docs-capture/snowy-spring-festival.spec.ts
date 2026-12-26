import fs from 'node:fs'
import path from 'node:path'
import { _electron as electron } from '@playwright/test'
import { openOverflowPage } from '../navigation'
import { openStreamingProvider } from '../streaming-provider'
import { test, expect, mockSessionContextUsage, type Page } from '../fixtures'
import { openSession, VIEWPORT } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'

const { output, name, capture, install } = setupScenePack('snowy-spring-festival')
test('Snowy Spring Festival keeps live calligraphy and decorations clear of the transcript', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const cwd = setupProject(piAgentDir, workspaceRoot)
  for (const session of [id, shellId, longId]) await mockSessionContextUsage(electronApp, session)
  await install(page)
  await openSession(page, { cwd, sessionId: id, title: '桌面工作台布局' })
  const scene = page.getByTestId('theme-scene')
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await expect(scene.locator('.festival-couplet.upper')).toHaveText('瑞雪纷飞辞旧岁')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await page.mouse.move(12, 380)
  const band = page.locator('[data-chat-band]')
  const goat = scene.locator('[data-scene-subject]')
  await expect(goat).toHaveCount(1)
  await expect(scene.locator('.festival-couplet.lower')).toHaveText('红梅绽放报新春')
  await expect(scene.locator('.festival-plaque')).toHaveText('福满人间')
  await expect(scene.locator('.festival-scene')).toHaveAttribute('data-mode', 'grand')
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(scene).toHaveAttribute('aria-hidden', 'true')
  expect(await page.locator('body').innerText()).not.toMatch(/\b(?:19|20)\d{2}\b/)
  await expect(page.locator('.festival-snow .xmas-flake')).toHaveCount(64)
  // Hit-test only the hanging decorations to check paint order at each attachment.
  const attachments = await scene.evaluate((root) => {
    const beam = root.querySelector('.festival-beam')!
    const hangers = root.querySelectorAll('.festival-lights > div, .festival-couplet')
    const style = document.createElement('style')
    style.textContent = '.festival-scene * { pointer-events: auto !important }'
    root.append(style)
    try {
      return Array.from(hangers, (hanger) => {
        const { left, top, width } = hanger.getBoundingClientRect()
        const y = Math.min(top + 2, beam.getBoundingClientRect().bottom - 3)
        const stack = document.elementsFromPoint(left + width / 2, y)
        const lamp = hanger.querySelector('.lantern')
        const layers = stack.filter((el) => el === hanger || el === beam || el === lamp)
        return layers.map((el) => (el === beam ? 'beam' : el === lamp ? 'lamp' : 'cord')).join('/')
      })
    } finally {
      style.remove()
    }
  })
  expect(attachments).toEqual([
    'lamp/beam/cord',
    'lamp/beam/cord',
    'lamp/beam/cord',
    'beam/cord',
    'beam/cord'
  ])
  for (const [label, w, h] of [
    ['workspace', 1600, 1000],
    ['medium', 1366, 860],
    ['compact', 1280, 800],
    ['narrow', 980, 700],
    ['wide', 1920, 1080]
  ] as const) {
    await page.setViewportSize({ width: w, height: h })
    if (label === 'workspace') {
      // Keep the market screenshot inside a real firework bloom.
      await expect
        .poll(() =>
          page
            .locator('.festival-burst')
            .evaluateAll(
              (nodes) => nodes.filter((n) => Number(getComputedStyle(n).opacity) > 0.65).length
            )
        )
        .toBeGreaterThan(0)
    }
    await capture(page, label)

    const left = scene.locator('.lower .scroll-face')
    const right = scene.locator('.upper .scroll-face')
    if (w >= 1366) {
      await expect(left).toBeVisible()
      await expect(right).toBeVisible()
      for (const area of [band, page.locator('.command-console-input')]) {
        const box = (await area.boundingBox())!
        const l = (await left.boundingBox())!
        expect(l.x + l.width).toBeLessThanOrEqual(box.x)
        expect((await right.boundingBox())!.x).toBeGreaterThanOrEqual(box.x + box.width)
        expect((await goat.boundingBox())!.x).toBeGreaterThanOrEqual(box.x + box.width)
      }
    } else if (w === 980) {
      await expect(goat).toBeHidden()
      await expect(left).toBeHidden()
    }
  }
  await page.setViewportSize(VIEWPORT)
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
  const code = page.locator('.assistant-message-body pre code')
  await electronApp.evaluate(({ clipboard }) => {
    clipboard.writeText = (value: string) => Reflect.set(globalThis, 'sceneCopiedText', value)
  })
  await code.selectText()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('Aurora Studio')
  await code.click()
  await page.getByTestId('copy-message-code').click()
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'sceneCopiedText')))
    .toContain('Aurora Studio')
  const editor = page.getByTestId('composer-editor')
  await editor.click()
  await editor.fill('测试输入')
  await expect(editor).toContainText('测试输入')
  await editor.fill('')
  const animations = () => scene.evaluate((n) => n.getAnimations({ subtree: true }).length)
  await expect.poll(animations).toBeGreaterThan(56)
  // The snow should keep moving without replacing or rewriting the settled answer.
  const idle = await page.locator('.assistant-message-body').evaluate(async (body) => {
    let mutations = 0
    const observer = new MutationObserver((changes) => (mutations += changes.length))
    observer.observe(body, { subtree: true, childList: true, characterData: true })
    const snow = document.querySelector('.festival-snow .xmas-flake')!.getAnimations()[0]!
    const start = snow.currentTime
    for (let n = 0; n < 60; n++) await new Promise(requestAnimationFrame)
    observer.disconnect()
    return {
      frames: 60,
      animated: snow.currentTime !== start,
      connected: body.isConnected,
      mutations
    }
  })
  expect(idle).toMatchObject({ animated: true, connected: true, mutations: 0 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(animations).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(animations).toBeGreaterThan(56)
  await page.getByTestId('workspace-sidebar-toggle').click()
  await expect(page.getByTestId('workspace-sidebar')).toBeHidden()
  await expect(scene.locator('.upper')).toBeVisible()
  await page.getByTestId('workspace-sidebar-toggle').click()
  await expect(page.getByTestId('workspace-sidebar')).toBeVisible()
  await page.getByTestId('workspace-section-tools').click()
  await expect(page.getByTestId('workspace-tools')).toBeVisible()
  await expect(page.locator('.festival-sky, .festival-snow')).toHaveCount(0)
  await capture(page, 'tools')
  await page.getByTestId('workspace-section-workspace').click()
  await expect(goat).toBeVisible()
  await expect(page.locator('.festival-sky')).toHaveCount(1)
  await page.getByTestId('workspace-search').click()
  await expect(page.getByTestId('palette-input')).toBeFocused()
  await capture(page, 'palette')
  await page.keyboard.press('Escape')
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

  await expect(goat).toBeVisible()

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
  await page.locator('a[href="#/models"]').click()
  await page.getByTestId('add-provider').click()
  await page.getByTestId('add-provider-preset-deepseek').click()
  const provider = page.getByRole('dialog')
  await expect(provider.getByLabel(/API 密钥$|API key$/)).toBeVisible()
  await expect(provider.getByLabel(/API 密钥$|API key$/)).toHaveValue('')
  await capture(page, 'provider')
  await provider.getByRole('button', { name: /取消|Cancel/, exact: true }).click()
  await expect(provider).toHaveCount(0)
  await page.locator('a[href="#/workspace"]').click()
  await page
    .getByTestId('session-row-' + longId)
    .getByRole('button', { name: '对照主题配色', exact: true })
    .click()
  await expect(page.locator('.festival-snow .xmas-flake')).toHaveCount(64)
  const themed = await scrollSample(page)
  const originalWidth = await band.evaluate((node) => node.clientWidth)
  await expect(page.locator('.command-execute-button')).toBeEnabled()
  await capture(page, 'long-session')
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.locator('[data-mascot-option="none"]').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(scene).toHaveCount(0)
  await expect(page.locator('.festival-snow, .festival-sky, [data-scene-subject]')).toHaveCount(0)
  const plain = await scrollSample(page)
  expect(await band.evaluate((node) => node.clientWidth)).toBe(originalWidth)
  fs.writeFileSync(
    path.join(output, 'performance.json'),
    JSON.stringify({ messages: 300, themed, plain, idle }, null, 2)
  )
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-market').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  await card.getByRole('button', { name: '卸载' }).click()
  await expect(card.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  await expect(page.locator('html')).not.toHaveAttribute('style', /--market-festival-/)
})

async function openOptions(page: Page) {
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
}

async function choose(page: Page, field: string, label: string) {
  const trigger = page.getByTestId('festival-' + field).getByRole('button')
  await trigger.click()
  await page.getByRole('option', { name: label, exact: true }).click()
  await expect(trigger).toHaveText(label)
}

test('edits live verses, changes intensity and restores the saved scene after restarting Electron', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir,
  testUserData
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const cwd = setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, id)
  await install(page)
  await openSession(page, { cwd, sessionId: id, title: '桌面工作台布局' })
  await openOptions(page)
  const preview = page.getByTestId('theme-scene-preview')
  const preset = page.getByTestId('festival-preset').getByRole('button')
  const text = (key: string) => page.locator('[data-festival-field="' + key + '"]')
  const toggle = (key: string) => page.locator('[data-festival-switch="' + key + '"]')
  const tab = (key: string) => page.locator('[data-festival-tab="' + key + '"]').click()
  const mode = (key: string) => page.locator('[data-mode-option="' + key + '"]').click()
  await expect(preview.locator('.scroll-face').first()).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await expect(preview.locator('[data-scene-subject]')).toBeVisible()
  await capture(page, 'settings')
  await preset.click()
  const menu = page.getByRole('listbox')
  await expect(menu.getByRole('option', { selected: true })).toHaveText('经典新春')
  await capture(page, 'preset-menu')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  const font = page.getByTestId('festival-font').getByRole('button')
  await expect(font).toHaveText('默认楷体')
  await font.click()
  await capture(page, 'font-menu')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(preview.locator('.upper b').first()).toHaveCSS('font-family', /Xingkai/)
  await expect(page.getByTestId('festival-color')).toHaveCount(0)
  await capture(page, 'brush-settings')
  await page.locator('a[href="#/workspace"]').click()
  const scene = page.getByTestId('theme-scene')
  await expect(scene.locator('.festival-scene')).toHaveAttribute('data-font', 'brush')
  for (const selector of ['.upper b', '.lower b', '.festival-plaque span']) {
    await expect(scene.locator(selector).first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  }
  await capture(page, 'brush-workspace')
  await openOptions(page)
  for (const [label, banner] of [
    ['吉祥如意', '吉祥如意'],
    ['程序员专属', '永无 Bug'],
    ['开源开发者', '共创未来'],
    ['Agent 工作台', '智启新程'],
    ['经典新春', '福满人间']
  ] as const) {
    await choose(page, 'preset', label)
    await expect(preview.locator('.festival-plaque')).toHaveText(banner)
  }
  await choose(page, 'preset', '自定义春联')
  for (const verse of [
    '梅开万户春',
    '瑞雪纷飞辞旧岁',
    '千山暮雪长迎新岁至',
    '千山暮雪报春来万户平安',
    'Pi写代码123'
  ]) {
    await text('upper').fill(verse)
    await expect(preview.locator('.upper')).toHaveText(verse)
    expect(
      await preview.locator('.upper .scroll-face').evaluate((node) => {
        const box = node.getBoundingClientRect()
        const letters = Array.from(node.querySelectorAll('b'), (l) => l.getBoundingClientRect())
        return letters.every(
          (r, i) =>
            r.x >= box.x &&
            r.right <= box.right &&
            r.y >= box.y &&
            r.bottom <= box.bottom &&
            (!i || letters[i - 1]!.bottom <= r.y + 0.2)
        )
      })
    ).toBe(true)
  }
  await text('banner').fill('01234567890')
  await expect(page.getByTestId('scene-options').getByRole('alert')).toContainText('10')
  await text('banner').fill('<b>喜</b>')
  await expect(preview.locator('.festival-plaque')).toHaveText('<b>喜</b>')
  await expect(preview.locator('.festival-plaque b')).toHaveCount(0)
  await page.getByTestId('festival-default-text').click()
  await expect(text('upper')).toHaveValue('瑞雪纷飞辞旧岁')
  await text('upper').fill('一键构建春风至')
  await text('lower').fill('万行代码喜讯来')
  await text('banner').fill('Pi 纳福')
  await choose(page, 'preset', 'Agent 工作台')
  await choose(page, 'preset', '自定义春联')
  await expect(text('upper')).toHaveValue('一键构建春风至')
  await text('upper').fill('春'.repeat(13))
  await expect(text('upper')).toHaveAttribute('aria-invalid', 'true')
  await expect(preview.locator('.upper')).toHaveText('一键构建春风至')
  await choose(page, 'preset', '经典新春')
  await choose(page, 'preset', '自定义春联')
  await expect(text('upper')).toHaveValue('一键构建春风至')
  for (const [style, label] of [
    ['paper', '传统红纸'],
    ['scroll', '吉祥卷轴'],
    ['imperial', '宫廷金边'],
    ['snow', '瑞雪金联']
  ] as const) {
    await choose(page, 'style', label)
    await expect(preview.locator('.festival-scene')).toHaveAttribute('data-frame', style)
    await expect(preview.locator('.festival-plaque')).toHaveText('Pi 纳福')
    await expect(preview.locator('.festival-plaque span')).toHaveCSS('color', 'rgb(0, 0, 0)')
    await capture(page, 'style-' + style)
  }
  for (const [key, target] of [
    ['couplets', '.festival-couplet'],
    ['banner', '.festival-plaque']
  ] as const) {
    await toggle(key).click()
    await expect(preview.locator(target)).toHaveCount(0)
    await toggle(key).click()
  }
  await choose(page, 'font', '默认楷体')
  const ink = page.getByTestId('festival-color')
  const panel = page.getByTestId('festival-color-panel')
  const auto = page.getByTestId('festival-color-auto')
  const dialog = page.getByRole('dialog', { name: '春联调色板' })
  const sample = panel.locator('.festival-plaque span')
  const confirm = dialog.getByRole('button', { name: '确认' })
  const brown = panel.getByRole('button', { name: '#44140C' })
  await expect(ink).toContainText('#FFF2C0')
  await expect(ink).toHaveAttribute('aria-haspopup', 'dialog')
  await ink.click()
  await expect(dialog).toBeVisible()
  await expect(sample).toHaveText('Pi 纳福')
  await expect(sample).toHaveCSS('color', 'rgb(255, 242, 192)')
  await expect(panel).toBeInViewport({ ratio: 1 })
  await expect(dialog).toHaveCSS('opacity', '1')
  await capture(page, 'color-picker')
  await dialog.screenshot({ path: path.join(output, 'palette.png'), scale: 'css' })
  await brown.click()
  await expect(sample).toHaveCSS('color', 'rgb(68, 20, 12)')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(ink).toBeFocused()
  await expect(ink).toContainText('#FFF2C0')
  await expect(auto).toBeDisabled()
  await ink.click()
  await brown.click()
  await confirm.click()
  await expect(preview.locator('.upper b').first()).toHaveCSS('color', 'rgb(68, 20, 12)')
  await auto.click()
  await expect(ink).toContainText('#FFF2C0')
  await ink.click()
  const hex = panel.getByRole('textbox', { name: 'HEX' })
  await panel.getByRole('slider', { name: '色相' }).press('ArrowRight')
  await expect(hex).not.toHaveValue('#FFF2C0')
  await panel.getByRole('slider', { name: '饱和度与亮度' }).press('ArrowDown')
  const area = await panel.locator('.ink-area').boundingBox()
  if (!area) throw new Error('Color area is missing')
  await page.mouse.move(area.x + area.width / 4, area.y + area.height / 4)
  await page.mouse.down()
  const initialShade = await hex.inputValue()
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.6, { steps: 5 })
  await page.mouse.up()
  await expect(hex).not.toHaveValue(initialShade)
  await panel.getByRole('button', { name: 'HSL' }).click()
  await expect(panel.getByRole('textbox', { name: 'L', exact: true })).toBeVisible()
  await panel.getByRole('button', { name: 'RGB' }).click()
  const red = panel.getByRole('textbox', { name: 'R', exact: true })
  await red.fill('240')
  await red.press('Tab')
  await expect(hex).toHaveValue(/^#F0/)
  await hex.fill('#ffebae')
  await expect(sample).toHaveCSS('color', 'rgb(255, 235, 174)')
  await confirm.click()
  await expect(panel).toHaveCount(0)
  await expect(ink).toContainText('#FFEBAE')
  await ink.click()
  await dialog.getByRole('button', { name: '跟随样式' }).click()
  await expect(hex).toHaveValue('#FFF2C0')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(ink).toContainText('#FFEBAE')
  await expect(preview.locator('.upper b').first()).toHaveCSS('color', 'rgb(255, 235, 174)')
  await choose(page, 'font', '黑色毛笔字')
  await expect(panel).toHaveCount(0)
  await expect(preview.locator('.upper b').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  await page.getByTestId('scene-options').getByRole('slider').first().press('ArrowLeft')
  await page.getByTestId('scene-options').getByRole('slider').last().press('ArrowRight')
  await mode('elegant')
  await expect(preview.locator('.lantern')).toHaveCount(2)
  await expect(preview.locator('.festival-snow,.plum,.festival-burst')).toHaveCount(0)
  await capture(page, 'elegant')
  await mode('festive')
  await expect(preview.locator('.plum').first()).toBeAttached()
  await expect(preview.locator('.festival-burst')).toHaveCount(0)
  await capture(page, 'festive')
  await mode('grand')
  await tab('effects')
  await capture(page, 'effects')
  const snow = preview.locator('.xmas-flake')
  for (const [key, count] of [
    ['小雪', 10],
    ['大雪', 30],
    ['中雪', 19]
  ] as const) {
    await choose(page, 'density', key)
    await expect(snow).toHaveCount(count)
  }
  const properties = () =>
    snow.first().evaluate((n) => {
      const { animationDuration, width, opacity } = getComputedStyle(n)
      return [animationDuration, width, opacity]
    })
  const before = await properties()
  for (const slider of await page.getByTestId('scene-options').getByRole('slider').all())
    await slider.press('ArrowRight')
  const after = await properties()
  expect(after.every((value, i) => value !== before[i])).toBe(true)
  for (const [key, selector] of [
    ['snow', '.festival-snow'],
    ['fireworks', '.festival-burst'],
    ['petals', '.festival-petal']
  ] as const) {
    await toggle(key).click()
    await expect(preview.locator(selector)).toHaveCount(0)
    await toggle(key).click()
  }
  for (const key of ['swing', 'glow', 'breathe']) {
    await toggle(key).click()
    await expect(toggle(key)).toHaveAttribute('aria-checked', 'false')
  }
  await page.getByTestId('scene-motion').click()
  await expect
    .poll(() => preview.evaluate((n) => n.getAnimations({ subtree: true }).length))
    .toBe(0)
  await page.getByTestId('scene-motion').click()
  await tab('decorations')
  await capture(page, 'decoration-settings')
  await page.getByTestId('scene-visible').click()
  await expect(preview.locator('[data-scene-subject]')).toHaveCount(0)
  await page.getByTestId('scene-visible').click()
  for (const [key, selector] of [
    ['roof', '.eave'],
    ['plum', '.plum'],
    ['mountains', '.festival-hills'],
    ['lanterns', '.lantern'],
    ['waves', '.festival-wave']
  ] as const) {
    await toggle(key).click()
    await expect(preview.locator(selector)).toHaveCount(0)
    await toggle(key).click()
  }
  await page.getByTestId('scene-options').getByRole('slider').first().press('ArrowLeft')
  const saved = () =>
    page.evaluate(
      async () => (await window.piSwitch.settings.get()).themeScenes?.['snowy-spring-festival']
    )
  await expect.poll(saved).toMatchObject({
    size: 95,
    festival: {
      preset: 'custom',
      style: 'snow',
      font: 'brush',
      color: '#ffebae',
      fontSize: 95,
      scale: 105,
      speed: 105,
      flakeSize: 105,
      opacity: 90,
      swing: false,
      glow: false,
      breathe: false
    }
  })
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.getByTestId('theme-scene').locator('.upper')).toHaveText('一键构建春风至')
  const child = electronApp.process()
  const executablePath = child.spawnfile
  const args = child.spawnargs.slice(1)
  await electronApp.close()
  const relaunched = await electron.launch({
    executablePath,
    args,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: undefined,
      PI_HARNESS_AGENT_MODE: 'sdk',
      PI_HARNESS_STARTUP: 'legacy',
      PI_HARNESS_PI_CLI_PATH: path.join(testUserData, 'missing-pi-cli'),
      PI_HARNESS_PI_CONFIG_DIR: piAgentDir,
      PI_CODING_AGENT_DIR: piAgentDir,
      PI_HARNESS_USER_DATA: testUserData,
      PI_HARNESS_SESSION_HOME: path.join(testUserData, 'history-home'),
      PI_HARNESS_DISABLE_ACCOUNT_DISCOVERY: '1'
    }
  })
  try {
    const reopened = await relaunched.firstWindow()
    await mockSessionContextUsage(relaunched, id)
    await mockSessionContextUsage(relaunched, longId)
    await reopened.setViewportSize({ width: 1600, height: 1000 })
    await reopened.locator('a[href="#/workspace"]').click()
    const restored = reopened.getByTestId('theme-scene')

    await expect(restored.locator('.upper')).toHaveText('一键构建春风至')
    await expect(restored.locator('.lower')).toHaveText('万行代码喜讯来')
    await expect(restored.locator('.festival-plaque')).toHaveText('Pi 纳福')
    await expect(restored.locator('.festival-scene')).toHaveAttribute('data-frame', 'snow')
    await expect(restored.locator('.festival-scene')).toHaveAttribute('data-font', 'brush')
    await expect(restored.locator('.upper b').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
    await capture(reopened, 'restart')
    const topInset = () =>
      reopened
        .getByTestId('chat-window')
        .evaluate((n) => parseFloat(getComputedStyle(n).paddingTop))
    const bannerInset = await topInset()
    await openOptions(reopened)
    const restoredFont = reopened.getByTestId('festival-font')
    await expect(restoredFont).toHaveText(/黑色毛笔字/)
    await choose(reopened, 'font', '默认楷体')
    await expect(reopened.getByTestId('theme-scene-preview').locator('.upper b').first()).toHaveCSS(
      'color',
      'rgb(255, 235, 174)'
    )
    await choose(reopened, 'font', '黑色毛笔字')
    await reopened.getByTestId('scene-reset').click()
    await expect(restoredFont.getByRole('button')).toHaveText('默认楷体')
    await expect(reopened.getByTestId('festival-preset').getByRole('button')).toHaveText('经典新春')
    await expect(reopened.getByTestId('festival-style').getByRole('button')).toHaveText('宫廷金边')
    await expect(reopened.getByTestId('festival-color')).toContainText('#FFDF88')
    await reopened.locator('[data-festival-switch="banner"]').click()
    await expect(
      reopened.getByTestId('theme-scene-preview').locator('.festival-plaque')
    ).toHaveCount(0)
    await reopened.locator('a[href="#/workspace"]').click()
    await expect(restored.locator('.upper')).toHaveText('瑞雪纷飞辞旧岁')
    await expect(restored.locator('.festival-plaque')).toHaveCount(0)
    await expect.poll(topInset).toBeLessThan(bannerInset)
    await capture(reopened, 'no-banner')
  } finally {
    await relaunched.close()
  }
})

test('Snowy Spring Festival keeps the editor usable if local artwork fails to load', async ({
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
    'snowy-spring-festival',
    'assets',
    'decorations'
  )
  fs.writeFileSync(path.join(art, 'zodiac-sheep.webp'), 'bad image')
  fs.unlinkSync(path.join(art, 'palace-lantern.webp'))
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
      img.src = getComputedStyle(root.querySelector(selector)!, pseudo).backgroundImage.slice(5, -2)
      return img.decode().then(
        () => true,
        () => false
      )
    }
    return Promise.all([
      decoded('.festival-subject'),
      decoded('.main-light .lantern'),
      decoded('.plum.side')
    ])
  })
  expect(results).toEqual([false, false, true])
  const editor = page.getByTestId('composer-editor')
  await editor.click()
  await editor.fill('素材缺失时仍可正常输入')
  await expect(editor).toContainText('仍可正常输入')
  await page.screenshot({ path: path.join(output, 'fallback.png'), scale: 'css' })
})

test('keeps a single snow layer per depth during native Pi streaming and session reload', async ({
  page,
  piAgentDir
}) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  const { provider, requests, finishResponse } = await openStreamingProvider(piAgentDir)
  try {
    await page.evaluate(async () => {
      await window.piSwitch.models.list()
      await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
    })

    await page.locator('a[href="#/workspace"]').click()
    const editor = page.getByTestId('composer-editor')
    const subject = page.locator('.theme-scene [data-scene-subject]')
    await expect(subject).toHaveCount(1)
    const mounted = await subject.elementHandle()
    await editor.fill('检查流式输出')
    await editor.press('Enter')
    // Native Pi talks only to the loopback fixture, using the same startup gate as first-message.spec.
    await expect.poll(() => requests.length, { timeout: 45000 }).toBe(1)
    const transcript = page.getByTestId('chat-scroller')
    await expect(transcript).toContainText('Local reply')
    await expect(page.locator('.festival-snow')).toHaveCount(2)
    expect(await mounted.evaluate((n) => n.isConnected)).toBe(true)
    await capture(page, 'streaming')
    finishResponse()
    await expect(
      page.getByTestId('chat-composer').getByRole('button', { name: /终止|Abort/, exact: true })
    ).toHaveCount(0)
    const sessionId = await page.evaluate(
      async () => (await window.piSwitch.sessions.list(true))[0]!.id
    )
    const messages = await page.evaluate(
      async (id) => (await window.piSwitch.sessions.get(id)).context.messages.map((m) => m.role),
      sessionId
    )
    expect(messages.filter((role) => role === 'assistant')).toHaveLength(1)
    await page.reload()
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('session-row-' + sessionId).click()
    await expect(transcript).toContainText('Local reply')
    await expect(subject).toHaveCount(1)
  } finally {
    provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.close(() => resolve()))
  }
})
