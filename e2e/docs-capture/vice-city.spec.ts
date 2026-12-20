import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage } from '../fixtures'
import { openOverflowPage } from '../navigation'
import { VIEWPORT } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'
import { openStreamingProvider } from '../streaming-provider'
const slug = 'vice-city-sunset'
const { output, name, capture, install } = setupScenePack(slug, 'christmas')
test('Poster landscape in the workspace', async ({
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
  await expect(scene.locator('.cast')).toBeVisible()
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
  for (const [file, x, y, width, height] of [
    ['cast', 1190, 330, 410, 500],
    ['coupe', 1250, 740, 350, 260],
    ['lights', 1420, 866, 180, 134],
    ['hotel', 1320, 140, 280, 300],
    ['tower', 0, 657, 310, 343],
    ['sun', 822, 655, 380, 180],
    ['yacht', 326, 716, 290, 118],
    ['sky', 1000, 101, 430, 132],
    ['caption', 327, 105, 470, 110],
    ['chat', 408, 208, 790, 450]
  ] as const)
    await page.screenshot({
      path: path.join(output, file + '.png'),
      clip: { x, y, width, height },
      scale: 'css'
    })

  await page
    .locator('.assistant-message-body pre')
    .first()
    .screenshot({ path: path.join(output, 'markdown.png') })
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
  await page.locator('.pan-options').scrollIntoViewIfNeeded()
  await capture(page, 'controls')

  for (const [layer, file] of [
    ['left', 'male'],
    ['right', 'no-cast'],
    ['left', 'female'],
    ['right', 'duo'],
    ['map', 'map'],
    ['skyline', 'openwater']
  ] as const) {
    await page.locator('[data-layer="' + layer + '"]').click()
    await workspace()
    const target = scene.locator('.' + layer)
    if (layer === 'skyline') await expect(scene.locator('.poster')).toHaveClass(/clear/)
    else if (['male', 'no-cast'].includes(file)) await expect(target).toBeHidden()
    else await expect(target).toBeVisible()
    await capture(page, file)
    await settings()
    await personalize()
  }
  await page.getByTestId('scene-reset').click()
  for (const preset of ['rain', 'gold', 'night', 'quiet', 'beach', 'sunset']) {
    await page.locator(`[data-scene-option="${preset}"]`).click()
    await expect(page.getByTestId('theme-scene-preview').locator('.poster')).toHaveAttribute(
      'data-time',
      preset
    )
    await workspace()
    await expect(scene.locator('.poster')).toHaveAttribute('data-time', preset)
    if (preset === 'quiet') await expect(scene.locator('.boat')).toHaveCSS('animation-name', 'none')
    if (preset === 'rain') await expect(scene.locator('.rain')).toBeVisible()
    await capture(page, preset)
    await settings()
    await personalize()
  }
  const preview = page.getByTestId('theme-scene-preview')
  await page.getByTestId('scene-visible').click()
  await expect(preview.locator('.cast')).toHaveCount(0)
  await page.getByTestId('scene-visible').click()

  await page.locator('.pan-options input').first().click()
  await expect(preview.locator('.left')).toBeHidden()
  await page.getByTestId('scene-reset').click()
  await expect(preview.locator('.left')).toBeVisible()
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
  await expect(scene.locator('.boat')).toHaveCSS('animation-name', 'none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene.locator('.boat')).not.toHaveCSS('animation-name', 'none')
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
test('Poster market lifecycle and comparison with plain', async ({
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
  expect(update.themes.find((theme) => theme.version === '0.9.0')).toMatchObject({
    updateAvailable: true,
    version: '0.9.0'
  })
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
    for (const [i, style] of ['viceCitySunset', 'none', 'christmasSnowman'].entries()) {
      const switchStart = performance.now()
      if (i === 2) {
        await settings()
        await market()
        const other = page.locator('[data-market-package="@piharness/theme-christmas"]')
        await other.getByRole('button', { name: '安装', exact: true }).click()
        await expect(other.getByRole('button', { name: '卸载' })).toBeVisible()
        await page.getByTestId('market-tab-installed').click()
        await page
          .locator('[data-market-installed="@piharness/theme-christmas"]')
          .getByRole('button', { name: '应用' })
          .click()
        await expect(root).toHaveAttribute('data-visual-skin', 'christmas-snowman')
        await workspace()
      } else if (i) {
        await settings()
        await page.getByTestId('settings-section-mascot').click()
        await page.locator(`[data-mascot-option="${style}"]`).click()
        await workspace()
        await expect(root).not.toHaveAttribute('data-visual-skin', slug)
        await expect(root).not.toHaveAttribute('style', /--market-skin-bay/)
        await expect(page.locator('.poster')).toHaveCount(0)
        await expect(root).not.toHaveAttribute('data-visual-skin', /.+/)
      }
      const switchFlowMs = i ? performance.now() - switchStart : null
      await page
        .getByTestId('session-row-' + longId)
        .getByRole('button', { name: '对照主题配色', exact: true })
        .click()
      await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
      await capture(page, i === 2 ? 'baseline' : i ? 'cleanup' : 'long-session')
      if (!i) {
        await page.setViewportSize({ width: 1024, height: 720 })
        await expect(page.locator('.poster .caption')).toBeHidden()
        await capture(page, 'small-long')
        await page.setViewportSize(VIEWPORT)
      }
      await metrics()
      const idleFps = await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const started = performance.now()
            let frames = 60
            const next = () => {
              if (--frames) requestAnimationFrame(next)
              else resolve(60000 / (performance.now() - started))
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
      samples[style] = { switchFlowMs, idleFps, idle, scroll, active, firstReplyMs }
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
  await page
    .locator('[data-market-package="@piharness/theme-christmas"]')
    .getByRole('button', { name: '卸载' })
    .click()
  await expect(
    page
      .locator('[data-market-package="@piharness/theme-christmas"]')
      .getByRole('button', { name: '安装', exact: true })
  ).toBeEnabled()
  await card.getByRole('button', { name: '卸载' }).click()
  await expect(card.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  expect(fs.existsSync(path.join(testUserData, 'market', 'themes', slug))).toBe(false)
})

test('Poster offline reload presents a usable local workspace', async ({
  page,
  startupMetrics
}) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.getByTestId('theme-scene').locator('.cast')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.piSwitch.settings.get().then((s) => s.mascotStyle)))
    .toBe('viceCitySunset')
  await page.context().setOffline(true)
  const reloadedAt = performance.now()
  await page.reload()
  await expect(page.getByTestId('theme-scene').locator('.cast')).toBeVisible()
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
