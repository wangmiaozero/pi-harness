import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage } from '../fixtures'
import { openOverflowPage } from '../navigation'
import { VIEWPORT } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'
import { openStreamingProvider } from '../streaming-provider'
const slug = 'ming-yongle-sunset'
const { output, name, capture, install } = setupScenePack(slug, 'ming-moon')
test('Yongle landscape in the workspace', async ({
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
  await expect(scene.locator('.subject')).toBeVisible()
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'empty')
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await page.mouse.move(12, 380)
  await capture(page, 'workspace')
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
  const preview = page.getByTestId('theme-scene-preview')
  await page.getByTestId('scene-visible').click()
  await expect(preview.locator('.subject')).toHaveCount(0)
  await page.getByTestId('scene-visible').click()
  const mapSwitch = page.locator('.landscape-controls input').first()
  await mapSwitch.click()
  await expect(preview.locator('.sky-right')).toBeHidden()
  await page.getByTestId('scene-reset').click()
  await expect(preview.locator('.sky-right')).toBeVisible()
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
  await expect(scene.locator('.sun')).toHaveCSS('animation-name', 'none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene.locator('.sun')).toHaveCSS('animation-name', 'ming-glow')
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
  await page.locator('a[href="#/models"]').click()
  await capture(page, 'models')
  await workspace()
  await page
    .getByTestId('session-row-' + longId)
    .getByRole('button', { name: '对照主题配色', exact: true })
    .click()
  await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
  await capture(page, 'long-session')
})

test('Yongle market lifecycle and comparison with plain and Ming Moon', async ({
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
  const moonName = '@piharness/theme-ming-moon'
  const moon = page.locator(`[data-market-package="${moonName}"]`)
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
  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByTestId('theme-scene').locator('.subject')).toBeVisible()
  await capture(page, 'offline')
  await page.context().setOffline(false)
  await settings()
  await market()
  await card.scrollIntoViewIfNeeded()
  await card.locator('img').evaluate((img) => img.decode())
  await capture(page, 'market')
  for (const preset of ['storm', 'quiet', 'sunset']) {
    await page.getByTestId('settings-section-mascot').click()
    await page.locator(`[data-scene-option="${preset}"]`).click()
    if (preset === 'storm') {
      await page.locator('.landscape-controls input[type=text]').first().fill('永乐山河')
    }
    await workspace()
    const art = page.getByTestId('theme-scene')
    await expect(art).toHaveAttribute('data-landscape', preset)
    await expect(art.locator('.art-title')).toContainText(
      preset === 'storm' ? '永乐山河' : '大明·永乐'
    )
    if (preset === 'quiet') await expect(art.locator('.sun')).toHaveCSS('animation-name', 'none')
    await capture(page, preset)
    await settings()
  }
  await market()
  await moon.getByRole('button', { name: '安装', exact: true }).click()
  await expect(moon.getByRole('button', { name: '卸载' })).toBeVisible()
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
    for (const [i, style] of ['mingYongleSunset', 'mingMoon', 'none'].entries()) {
      const switchStart = performance.now()
      if (i) {
        await settings()
        await page.getByTestId('settings-section-mascot').click()
        await page.locator(`[data-mascot-option="${style}"]`).click()
        await workspace()
        await expect(root).not.toHaveAttribute('data-visual-skin', slug)
        await expect(root).not.toHaveAttribute('style', /--market-skin-dragon/)
        await expect(page.locator('.art-title')).toHaveCount(0)
        if (i === 1) await expect(root).toHaveAttribute('data-visual-skin', 'ming-moon')
        else await expect(root).not.toHaveAttribute('data-visual-skin', /.+/)
      }
      const switchFlowMs = i ? performance.now() - switchStart : null
      await page
        .getByTestId('session-row-' + longId)
        .getByRole('button', { name: '对照主题配色', exact: true })
        .click()
      await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
      await capture(page, style)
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
  for (const item of [card, moon]) {
    await item.getByRole('button', { name: '卸载' }).click()
    await expect(item.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  }
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  expect(fs.existsSync(path.join(testUserData, 'market', 'themes', slug))).toBe(false)
})

test('Yongle palette remains legible across navigation and tools', async ({ page }) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  const settings = page.getByTestId('navigation-settings')
  await expect(settings).toHaveCSS('color', 'rgb(48, 20, 4)')
  await page.getByTestId('settings-section-market').click()
  await page.getByTestId('market-tab-theme').click()
  await page.locator(`[data-market-package="${name}"] img`).evaluate((img) => img.decode())
  await capture(page, 'market')
  await page.getByTestId('market-tab-pet').click()
  await expect(page.getByTestId('resource-market-loading')).toHaveCount(0)
  await capture(page, 'pet-market')
  await page.getByTestId('settings-section-mcp').click()
  await expect(page.getByTestId('agent-settings-mcp')).toBeVisible()
  await capture(page, 'mcp')
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await capture(page, 'personalize')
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
