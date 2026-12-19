import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage } from '../fixtures'
import { openOverflowPage } from '../navigation'
import { VIEWPORT } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'
import { openStreamingProvider } from '../streaming-provider'
const slug = 'summer-konbini'
const { output, name, capture, install } = setupScenePack(slug)
test('Summer landscape in the workspace', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  for (const session of [id, shellId, longId]) await mockSessionContextUsage(electronApp, session)
  await install(page)
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  const scene = page.getByTestId('theme-scene')
  await workspace()
  await expect(scene.locator('.building')).toBeVisible()
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'empty')

  await expect(scene.locator('.train')).toBeVisible()
  await expect(scene.locator('.bell')).toBeVisible()
  const train = scene.locator('.train')
  await expect.poll(() => train.evaluate((el) => el.getAnimations().length)).toBe(1)
  await capture(page, 'train')
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await page.mouse.move(12, 380)
  await capture(page, 'workspace')

  await page
    .locator('.assistant-message-body pre')
    .first()
    .screenshot({ path: path.join(output, 'markdown.png') })
  await scene
    .locator('.bell')
    .evaluate((el) => {
      const b = el.getBoundingClientRect()
      return b.width
    })
    .then((width) => expect(width).toBeGreaterThan(30))
  await page.screenshot({
    path: path.join(output, 'chime.png'),
    clip: { x: 1410, y: 60, width: 190, height: 340 }
  })
  await page.screenshot({
    path: path.join(output, 'flowers.png'),
    clip: { x: 0, y: 640, width: 320, height: 360 }
  })
  const editor = page.getByTestId('composer-editor')
  await editor.click()
  await capture(page, 'composer')
  await page.getByTestId('workspace-model-select').getByRole('button').click()
  await expect(page.getByTestId('composer-model-panel')).toBeVisible()
  await capture(page, 'model-selector')
  await page.keyboard.press('Escape')
  await editor.fill('@')
  await expect(page.getByTestId('composer-skill-menu')).toBeVisible()
  await capture(page, 'references')
  await page.keyboard.press('Escape')
  await editor.fill('')
  for (const [width, height] of [
    [1024, 720],
    [1920, 1080]
  ]) {
    await page.setViewportSize({ width, height })
    await capture(page, width === 1024 ? 'small' : 'wide')
  }
  await page.setViewportSize(VIEWPORT)
  await page.getByTestId('workspace-toggle-files').click()
  await page.getByRole('button', { name: 'theme.ts', exact: true }).click()
  await expect(page.getByTestId('file-code-view')).toContainText('paper')
  await capture(page, 'files')
  await page.getByTestId('workspace-collapse-files').click()
  await settings()
  await capture(page, 'settings')
  const personalize = () => page.getByTestId('settings-section-mascot').click()
  await personalize()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await capture(page, 'personalize')

  for (const preset of ['rain', 'dusk', 'night', 'quiet', 'dawn', 'clear', 'day']) {
    await page.locator(`[data-scene-option="${preset}"]`).click()
    await expect(page.getByTestId('theme-scene-preview').locator('.pan')).toHaveAttribute(
      'data-time',
      preset
    )
    await workspace()
    await expect(scene.locator('.pan')).toHaveAttribute('data-time', preset)
    if (preset === 'quiet') await expect(scene.locator('.bell')).toHaveCSS('animation-name', 'none')
    if (preset === 'rain') await expect(scene.locator('.rain')).toBeVisible()
    await capture(page, preset)
    await settings()
    await personalize()
  }
  const preview = page.getByTestId('theme-scene-preview')
  await page.getByTestId('scene-visible').click()
  await expect(preview.locator('.building')).toHaveCount(0)
  await page.getByTestId('scene-visible').click()

  await page.locator('.pan-options input').first().click()
  await expect(preview.locator('.train')).toBeHidden()
  await page.getByTestId('scene-reset').click()
  await expect(preview.locator('.train')).toBeVisible()
  await page.getByTestId('scene-motion').click()
  await workspace()
  await expect(page.getByTestId('app-shell')).toHaveAttribute('data-scene-animated', 'false')
  await capture(page, 'motion-off')
  await settings()
  await personalize()
  await page.getByTestId('scene-motion').click()
  await workspace()
  await expect(page.getByTestId('app-shell')).toHaveAttribute('data-scene-animated', 'true')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(scene.locator('.bell')).toHaveCSS('animation-name', 'none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene.locator('.bell')).not.toHaveCSS('animation-name', 'none')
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
  await expect(page.getByTestId('git-working-diff')).toContainText('#fff5e9')
  await capture(page, 'git-diff')
  await settings()
  await page.getByTestId('settings-section-market').click()
  await page.getByTestId('market-tab-pet').click()
  await expect(page.getByTestId('resource-market-loading')).toHaveCount(0)
  await capture(page, 'pet-market')
  await page.getByTestId('settings-section-mcp').click()
  await expect(page.getByTestId('agent-settings-mcp')).toBeVisible()
  await capture(page, 'mcp')
  await page.locator('a[href="#/models"]').click()
  for (const tab of ['providers', 'models']) {
    await page.getByTestId('provider-tab-' + tab).click()
    await expect(page.getByTestId('provider-tab-' + tab)).toHaveAttribute('aria-pressed', 'true')
    await capture(page, tab)
  }
  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-search').click()
  await expect(page.getByTestId('palette-input')).toBeFocused()
  await capture(page, 'search')
  await page.keyboard.press('Escape')
  await page.getByTestId('workspace-section-tools').click()
  await expect(page.getByTestId('harness-console')).toBeVisible()
  await capture(page, 'tools')
  await page.getByRole('button', { name: /Harness 插件|Harness Plugins/, exact: true }).click()
  await expect(page.getByTestId('harness-plugins-panel')).toBeVisible()
  await capture(page, 'plugins')
  await page.getByTestId('workspace-tool-orchestration').click()
  await expect(page.getByTestId('orchestration-console')).toBeVisible()
  await capture(page, 'agents')
  await openOverflowPage(page, 'ai-sessions')
  await expect(page.locator('h1').first()).toBeVisible()
  await capture(page, 'history')
  await openOverflowPage(page, 'skills')
  await expect(page.locator('h1')).toContainText(/能力中心|Capabilities/)
  for (const [index, label] of [
    [1, 'extensions'],
    [2, 'skills']
  ] as const) {
    const tab = page.locator('.capabilities-tabs [role=tab]').nth(index)
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await capture(page, label)
  }
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', slug)
})
test('Summer market lifecycle and comparison with plain', async ({
  page,
  electronApp,
  testUserData,
  piAgentDir,
  workspaceRoot
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, longId)
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  const market = () => page.getByTestId('settings-section-market').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  const root = page.locator('html')
  const started = performance.now()
  await install(page)
  const installFlowMs = performance.now() - started
  // Simulate a prior version in the isolated profile, then run the real update.
  const indexFile = path.join(testUserData, 'market', 'index.json')
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  index.themes[slug].version = '0.9.0'
  fs.writeFileSync(indexFile, JSON.stringify(index))
  const update = await page.evaluate(() => window.piSwitch.market.refresh())
  expect(update.themes[0]).toMatchObject({ updateAvailable: true, version: '0.9.0' })
  expect(await page.evaluate((pkg) => window.piSwitch.market.install(pkg), name)).toMatchObject({
    updated: true,
    packId: slug,
    version: '1.0.0'
  })
  await workspace()
  await settings()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await page
    .locator('.scene-grid img')
    .evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())))
  await capture(page, 'personalize')
  await market()
  await page.getByTestId('market-tab-theme').click()
  await card.scrollIntoViewIfNeeded()
  await card.locator('img').evaluate((img) => img.decode())
  await capture(page, 'market')
  await workspace()
  const metrics = () =>
    electronApp.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .filter((m) => m.type === 'Tab' || m.type === 'GPU')
        .map((m) => ({
          type: m.type,
          cpuPercent: m.cpu.percentCPUUsage,
          workingSetKiB: m.memory.workingSetSize
        }))
    )
  const samples: Record<string, unknown> = {}
  const provider = await openStreamingProvider(piAgentDir)
  try {
    await page.evaluate(async () => {
      await window.piSwitch.models.list()
      await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
    })
    for (const [i, style] of ['summerKonbini', 'none'].entries()) {
      const switchStart = performance.now()
      if (i) {
        await settings()
        await page.getByTestId('settings-section-mascot').click()
        await page.locator(`[data-mascot-option="${style}"]`).click()
        await workspace()
        await expect(root).not.toHaveAttribute('data-visual-skin', slug)
        await expect(root).not.toHaveAttribute('style', /--market-skin-bay/)
        await expect(page.locator('.pan')).toHaveCount(0)
        await expect(root).not.toHaveAttribute('data-visual-skin', /.+/)
      }
      const switchFlowMs = i ? performance.now() - switchStart : null
      await page
        .getByTestId('session-row-' + longId)
        .getByRole('button', { name: '对照主题配色', exact: true })
        .click()
      await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
      await capture(page, i ? 'cleanup' : 'long-session')
      if (!i) {
        await page.setViewportSize({ width: 1024, height: 720 })
        await expect(page.locator('.pan .caption')).toBeHidden()
        await capture(page, 'small-long')
        await page.setViewportSize(VIEWPORT)
      }
      await metrics()
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let frames = 60
            const next = () => {
              if (--frames) requestAnimationFrame(next)
              else resolve()
            }
            requestAnimationFrame(next)
          })
      )
      const idle = await metrics()
      const scroll = await scrollSample(page)
      const active = await metrics()
      const editor = page.getByTestId('composer-editor')
      await editor.fill('')
      await page.getByTestId('workspace-new-session').click()
      await expect(page.getByTestId('chat-scroller')).not.toContainText('第 150 轮')
      await editor.fill('检查流式输出 ' + style)
      const before = performance.now()
      await editor.press('Enter')
      await expect.poll(() => provider.requests.length, { timeout: 45000 }).toBe(i + 1)
      await expect(page.getByTestId('chat-scroller')).toContainText('Local reply')
      const firstReplyMs = performance.now() - before
      if (i === 0) await capture(page, 'streaming')
      provider.finishResponse()
      await expect(
        page.getByTestId('chat-composer').getByRole('button', { name: /终止|Abort/, exact: true })
      ).toHaveCount(0)
      samples[style] = { switchFlowMs, idle, scroll, active, firstReplyMs }
      fs.writeFileSync(
        path.join(output, 'performance.json'),
        JSON.stringify({ installFlowMs, messages: 300, samples }, null, 2)
      )
    }
  } finally {
    provider.provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.provider.close(() => resolve()))
  }
  await settings()
  await market()
  await card.getByRole('button', { name: '卸载' }).click()
  await expect(card.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  expect(fs.existsSync(path.join(testUserData, 'market', 'themes', slug))).toBe(false)
})

test('Summer offline reload presents a usable local workspace', async ({
  page,
  startupMetrics
}) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await page.context().setOffline(true)
  const reloadedAt = performance.now()
  await page.reload()
  await expect(page.getByTestId('theme-scene').locator('.building')).toBeVisible()
  await expect(page.getByTestId('startup-animation')).toBeHidden()
  await expect(page.getByTestId('cinematic-flow-startup')).toBeHidden()
  const editor = page.getByTestId('composer-editor')
  await editor.click()
  await expect(editor).toBeFocused()
  const readyMs = performance.now() - reloadedAt
  await editor.fill('本地草稿')
  await expect(editor).toContainText('本地草稿')
  await capture(page, 'offline')
  fs.writeFileSync(
    path.join(output, 'startup.json'),
    JSON.stringify({ startupMetrics, offlineReadyMs: readyMs }, null, 2)
  )
})
