import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { _electron as electron } from '@playwright/test'
import { test, expect, mockSessionContextUsage, type Page } from '../fixtures'
import { openSession, seedConversation, OUTPUT_ROOT } from './helpers'

const packages = path.resolve(process.env.PI_HARNESS_PACKAGES_DIR ?? '../pi-Harness-packages')
const output = path.join(OUTPUT_ROOT, 'paper-birds')
const server = createServer()
const originalCatalog = process.env.PI_HARNESS_MARKET_CATALOG
const name = '@piharness/theme-paper-birds'
const id = '01a070f4-cc39-79f0-9666-6872c2c3b479'

// Use the distribution checkout's ZIP builder and a loopback catalog. Nothing is published.
test.beforeAll(async () => {
  fs.mkdirSync(output, { recursive: true })
  const { buildPackZip, catalogEntry } = await import(
    pathToFileURL(path.join(packages, 'scripts/market-lib.mjs')).href
  )
  const zip = path.join(output, 'theme-paper-birds.zip')
  const built = await buildPackZip(path.join(packages, 'theme-paper-birds'), zip)
  const data = fs.readFileSync(zip)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a local catalog port')
  const base = `http://127.0.0.1:${address.port}`
  const entry = {
    ...catalogEntry(built, 'local/test'),
    downloadUrl: base + '/theme.zip',
    previewUrl: null
  }
  server.on('request', (req, res) => {
    if (req.url === '/catalog.json')
      res.end(JSON.stringify({ schemaVersion: 1, packages: [entry] }))
    else if (req.url === '/theme.zip') res.end(data)
    else res.writeHead(404).end()
  })
  process.env.PI_HARNESS_MARKET_CATALOG = base + '/catalog.json'
})

test.afterAll(() => {
  server.close()
  if (originalCatalog) process.env.PI_HARNESS_MARKET_CATALOG = originalCatalog
  else delete process.env.PI_HARNESS_MARKET_CATALOG
})

async function capture(page: Page, file: string) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      Array.from(document.querySelectorAll('.theme-scene, .theme-scene *'), async (node) => {
        const source = getComputedStyle(node).backgroundImage.match(/^url\("(.+)"\)$/)?.[1]
        if (!source) return
        const image = new Image()
        image.src = source
        await image.decode()
      })
    )
  })
  await page.screenshot({ path: path.join(output, file + '.png'), scale: 'css' })
}

// Sample the same real scroller on both palettes. The result is observational, not a CI timing gate.
async function scrollSample(page: Page) {
  const scroller = page.getByTestId('chat-scroller')
  await expect(scroller).toContainText('第 150 轮')
  const result = await scroller.evaluate(async (node) => {
    const frames: number[] = []
    const layer = document.querySelector('[data-testid="theme-scene"]')
    const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    const bottom = node.scrollHeight - node.clientHeight
    const distance = Math.min(6000, bottom)
    let last = await nextFrame()
    let maxTravel = 0
    for (let i = 1; i <= 60; i++) {
      node.scrollTop = bottom - distance * Math.sin((Math.PI * i) / 60)
      const now = await nextFrame()
      maxTravel = Math.max(maxTravel, bottom - node.scrollTop)
      frames.push(now - last)
      last = now
    }
    frames.sort((a, b) => a - b)
    return {
      frames: frames.length,
      medianMs: Number(frames[29].toFixed(2)),
      p95Ms: Number(frames[56].toFixed(2)),
      travel: maxTravel,
      stable: layer === document.querySelector('[data-testid="theme-scene"]'),
      pixelRatio: window.devicePixelRatio
    }
  })
  expect(result.travel).toBeGreaterThan(1000)
  expect(result.stable).toBe(true)
  const editor = page.getByTestId('composer-editor')
  await editor.fill('多行输入\n保留当前草稿')
  await editor.press('End')
  await editor.pressSequentially(' Paper Birds')
  await expect(editor).toContainText('Paper Birds')
  return result
}

test('installs Paper Birds, previews every bird and keeps the chat clear', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir,
  testUserData
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await mockSessionContextUsage(electronApp, id)
  const cwd = path.join(workspaceRoot, 'Aurora Studio')
  fs.mkdirSync(cwd)
  fs.writeFileSync(path.join(cwd, 'theme.ts'), "export const paper = '#fcf4e9'\n")
  seedConversation(piAgentDir, cwd, id, [
    { role: 'user', text: '为工作台设计一套舒适的浅色主题。' },
    {
      role: 'assistant',
      text: [
        '可以从纸张、墨色和留白入手，让正文始终是视觉中心。',
        '',
        '- **阅读区**用暖白色纸面，配深棕色文字。',
        '- **导航栏**用稍深的米色，当前会话用浅杏色标记。',
        '- **代码块**保留独立的语法配色，让关键字和字符串容易区分。',
        '',
        '```ts',
        'const palette = {',
        '  paper: "#fcf4e9",',
        '  ink: "#382d25",',
        '  accent: "#99451e"',
        '}',
        '```',
        '',
        '窗口变窄时，优先保留阅读和输入空间。'
      ].join('\n')
    }
  ])
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('mascot-unlock-answer').fill('1024')
  await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
  await expect(page.getByTestId('custom-skin-import')).toBeVisible()
  await page.getByTestId('settings-section-market').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  await card.getByRole('button', { name: '安装', exact: true }).click()
  await expect(card.getByRole('button', { name: '卸载' })).toBeVisible()
  await page.getByTestId('market-tab-installed').click()
  const installed = page.locator(`[data-market-installed="${name}"]`)
  await installed.getByRole('button', { name: '应用' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'paper-birds')
  await openSession(page, { cwd, sessionId: id, title: '工作台配色' })
  await expect(page.locator('.assistant-message-body pre code')).toContainText('palette')
  const scene = page.getByTestId('theme-scene')
  const bird = scene.locator('[data-scene-subject]')
  await expect(bird).toHaveAttribute('data-scene-subject', 'kingfisher')
  await expect(bird).toBeVisible()
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'workspace')
  const sources = await scene
    .locator('*')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => getComputedStyle(node).backgroundImage)
        .filter((url) => url.includes('/assets/birds/'))
    )
  expect(sources).toEqual(['url("pi-market://theme/paper-birds/assets/birds/kingfisher.webp")'])
  const saved = JSON.parse(fs.readFileSync(path.join(testUserData, 'settings.json'), 'utf8'))
  expect(saved.mascotStyle).toBe('paperBirds')
  const invalidRejected = await page.evaluate(async () => {
    try {
      await window.piSwitch.settings.set({
        themeScenes: {
          'paper-birds': {
            selected: 'kingfisher',
            visible: true,
            size: 800,
            intensity: 100,
            texture: true
          }
        }
      })
      return false
    } catch {
      return true
    }
  })
  expect(invalidRejected).toBe(true)
  const originalWidth = await page.locator('[data-chat-band]').evaluate((node) => node.clientWidth)
  const rect = await bird.boundingBox()
  expect(rect).not.toBeNull()
  for (const selector of ['[data-chat-band]', '.command-console-input']) {
    const band = await page.locator(selector).boundingBox()
    expect(band!.x + band!.width).toBeLessThan(rect!.x)
  }
  const native = await electronApp.browserWindow(page)
  await native.evaluate((win) => win.maximize())
  await expect.poll(() => native.evaluate((win) => win.isMaximized())).toBe(true)
  await expect(page.getByTestId('composer-editor')).toBeVisible()
  await native.evaluate((win) => win.unmaximize())
  await expect.poll(() => native.evaluate((win) => win.isMaximized())).toBe(false)
  for (const enabled of [true, false]) {
    await native.evaluate(
      (win, enabled) =>
        new Promise<void>((resolve) => {
          win.once(enabled ? 'enter-full-screen' : 'leave-full-screen', () => resolve())
          win.setFullScreen(enabled)
        }),
      enabled
    )
    await expect(scene).toHaveCSS('pointer-events', 'none')
    await expect(page.getByTestId('composer-editor')).toBeVisible()
  }
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 1000,
      deviceScaleFactor: 2,
      mobile: false
    })
    await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(2)
    await expect(bird).toBeVisible()
    await page.screenshot({ path: path.join(output, 'hidpi.png'), scale: 'device' })
  } finally {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await cdp.detach()
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await native.evaluate((win) => win.webContents.setZoomFactor(1.25))
  await page.getByTestId('workspace-model-select').getByRole('button').click()
  await expect(page.getByTestId('composer-model-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('composer-model-panel')).toHaveCount(0)
  await native.evaluate((win) => win.webContents.setZoomFactor(1))
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.getByTestId('workspace-sidebar-toggle').click()
  await expect(page.getByTestId('workspace-sidebar-toggle')).toHaveAttribute(
    'aria-expanded',
    'false'
  )
  await expect(bird).toBeVisible()
  await capture(page, 'collapsed')
  await page.getByTestId('workspace-sidebar-toggle').click()
  await page.getByTestId('composer-editor').fill('第一行\n第二行')
  await expect(page.getByTestId('composer-editor')).toContainText('第二行')
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(bird).toBeHidden()
  await capture(page, 'narrow')
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.getByTestId('workspace-toggle-files').click()
  await page.getByRole('button', { name: 'theme.ts', exact: true }).click()
  await expect(page.getByTestId('file-code-view')).toContainText('paper')
  await expect(bird).toBeHidden()
  await capture(page, 'file')
  await page.getByTestId('workspace-collapse-files').click()
  await page.getByTestId('composer-editor').fill('')
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  const options = page.locator('[data-scene-option]')
  await expect(options).toHaveCount(12)
  await expect(page.locator('[data-mascot-pack="paper-birds"]')).toHaveCount(1)
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await options
    .locator('img')
    .evaluateAll((nodes) => Promise.all(nodes.map((node) => (node as HTMLImageElement).decode())))
  await capture(page, 'settings')
  const preview = page.getByTestId('theme-scene-preview').locator('[data-scene-subject]')
  fs.mkdirSync(path.join(output, 'previews'), { recursive: true })
  fs.mkdirSync(path.join(output, 'birds'), { recursive: true })
  for (const option of await options.all()) {
    const choice = await option.getAttribute('data-scene-option')
    await option.click()
    await expect(option).toHaveAttribute('aria-pressed', 'true')
    await expect(preview).toHaveAttribute('data-scene-subject', choice!)
    await expect(preview).toHaveCSS('background-image', new RegExp('/birds/' + choice + '.webp'))
    await preview.evaluate(async (node) => {
      const image = new Image()
      image.src = getComputedStyle(node).backgroundImage.slice(5, -2)
      await image.decode()
      if (image.naturalWidth !== 832 || image.naturalHeight !== 832)
        throw new Error('Unexpected scene canvas')
    })
    await page
      .locator('.scene-preview')
      .screenshot({ path: path.join(output, 'previews', choice + '.png') })
    await page.locator('a[href="#/workspace"]').click()
    await expect(bird).toHaveCount(1)
    await expect(bird).toHaveAttribute('data-scene-subject', choice!)
    await expect(bird).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'paper-birds')
    expect(await page.locator('[data-chat-band]').evaluate((node) => node.clientWidth)).toBe(
      originalWidth
    )
    await capture(page, 'birds/' + choice)
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-mascot').click()
    await expect(option).toHaveAttribute('aria-pressed', 'true')
  }
  const size = page.getByTestId('scene-size')
  const intensity = page.getByTestId('scene-intensity')
  const texture = page.getByTestId('scene-texture')
  await size.press('Home')
  const smallest = (await preview.boundingBox())!.width
  await size.press('End')
  expect((await preview.boundingBox())!.width).toBeGreaterThan(smallest)
  await size.press('Home')
  for (let i = 0; i < 8; i++) await size.press('ArrowRight')
  await expect(size).toHaveValue('100')
  await intensity.press('ArrowLeft')
  await expect(page.getByTestId('theme-scene-preview').locator('.sun')).toHaveCSS('opacity', '0.85')
  await intensity.press('ArrowRight')
  await texture.click()
  await expect(texture).toHaveAttribute('aria-checked', 'false')
  await texture.click()
  await page.getByTestId('scene-visible').click()
  await expect(preview).toHaveCount(0)
  await page.getByTestId('scene-reset').click()
  await expect(preview).toHaveAttribute('data-scene-subject', 'kingfisher')
  await page.locator('[data-scene-option="swallow"]').click()
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await window.piSwitch.settings.get()).themeScenes?.['paper-birds']?.selected
      )
    )
    .toBe('swallow')
  await page.locator('a[href="#/workspace"]').click()
  await expect(bird).toHaveAttribute('data-scene-subject', 'swallow')
  await capture(page, 'swallow')
  const child = electronApp.process()
  const executablePath = child.spawnfile
  const args = child.spawnargs.slice(1)
  await electronApp.close()
  const longId = '01a070f4-cc39-79f0-9666-6872c2c3b480'
  seedConversation(
    piAgentDir,
    cwd,
    longId,
    Array.from({ length: 150 }, (_, i) => [
      { role: 'user' as const, text: i === 0 ? '检查长会话滚动' : '继续检查第 ' + (i + 1) + ' 轮' },
      {
        role: 'assistant' as const,
        text:
          '第 ' +
          (i + 1) +
          ' 轮 · 配色对照\n\n| 区域 | 颜色 |\n|---|---|\n| 主背景 | `#fcf4e9` |\n| 正文 | `#382d25` |'
      }
    ]).flat()
  )
  // Damage only the installed test copy, before a fresh renderer can cache these bitmaps.
  const birdDir = path.join(testUserData, 'market', 'themes', 'paper-birds', 'assets', 'birds')
  fs.writeFileSync(path.join(birdDir, 'sparrow.webp'), 'bad image')
  fs.unlinkSync(path.join(birdDir, 'robin.webp'))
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
    await expect(restored.locator('[data-scene-subject]')).toHaveAttribute(
      'data-scene-subject',
      'swallow'
    )
    await reopened.getByTestId('workspace-refresh').click()
    await reopened
      .getByTestId('session-row-' + longId)
      .getByRole('button', { name: '检查长会话滚动', exact: true })
      .click()
    const themed = await scrollSample(reopened)
    await expect(restored.locator('[data-scene-subject]')).toHaveCount(1)
    await capture(reopened, 'long-session')
    await reopened.locator('a[href="#/settings"]').click()
    await reopened.getByTestId('settings-section-mascot').click()
    const selected = reopened.getByTestId('theme-scene-preview').locator('[data-scene-subject]')
    for (const broken of ['sparrow', 'robin']) {
      await reopened.locator('[data-scene-option="' + broken + '"]').click()
      await expect(selected).toHaveAttribute('data-scene-subject', broken)
      expect(
        await selected.evaluate(async (node) => {
          const img = new Image()
          img.src = getComputedStyle(node).backgroundImage.slice(5, -2)
          return img.decode().then(
            () => true,
            () => false
          )
        })
      ).toBe(false)
    }
    await reopened.getByTestId('scene-reset').click()
    await expect(selected).toHaveAttribute('data-scene-subject', 'kingfisher')
    await reopened.locator('[data-mascot-option="none"]').click()
    await expect(reopened.locator('html')).not.toHaveAttribute('data-visual-skin', 'paper-birds')
    await reopened.locator('a[href="#/workspace"]').click()
    await expect(restored).toHaveCount(0)
    const plain = await scrollSample(reopened)
    fs.writeFileSync(
      path.join(output, 'performance.json'),
      JSON.stringify({ messages: 300, themed, plain }, null, 2)
    )
    await reopened.locator('a[href="#/settings"]').click()
    await reopened.getByTestId('settings-section-market').click()
    const savedCard = reopened.locator(`[data-market-package="${name}"]`)
    await savedCard.getByRole('button', { name: '卸载' }).click()
    await expect(savedCard.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
    expect((await reopened.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(
      0
    )
  } finally {
    await relaunched.close()
  }
})
