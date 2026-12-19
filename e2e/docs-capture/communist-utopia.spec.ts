import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { test, expect, mockSessionContextUsage } from '../fixtures'
import { openOverflowPage } from '../navigation'
import { VIEWPORT, seedConversation } from './helpers'
import { setupScenePack, scrollSample, setupProject, id, shellId, longId } from './scene-helpers'
import { openStreamingProvider } from '../streaming-provider'
const slug = 'communist-utopia'
const { output, name, capture, install } = setupScenePack(slug, 'christmas')

test('Mural workspace and presets', async ({ page, electronApp, workspaceRoot, piAgentDir }) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const cwd = setupProject(piAgentDir, workspaceRoot)
  seedConversation(piAgentDir, cwd, id, [
    { role: 'user', text: '如何为未来城市设计一套公共交通调度系统？' },
    {
      role: 'assistant',
      text: [
        '**让每个人都能方便地到达目的地。** 先用三个指标衡量交通服务质量。',
        '',
        '- **候车时间**　高峰期根据站台人数增开列车。',
        '- **无障碍换乘**　为轮椅和婴儿车预留电梯通行时间。',
        '- **清洁能源**　优先使用风电和太阳能，回收列车制动能量。',
        '',
        '```ts',
        'const transit = {',
        '  line: "中央广场 — 科学馆 — 城市花园",',
        '  interval: 5,',
        '  accessible: true',
        '}',
        '```',
        '',
        '可以先在这三个站点试运行，比较各时段的候车时间和车厢拥挤程度。'
      ].join('\n')
    }
  ])
  for (const key of [id, shellId, longId]) await mockSessionContextUsage(electronApp, key)
  await install(page)
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  const personalize = () => page.getByTestId('settings-section-mascot').click()
  const scene = page.getByTestId('theme-scene').locator('.mural')
  await workspace()
  await expect(scene.locator('.cast')).toBeVisible()
  await expect(scene).toHaveCSS('pointer-events', 'none')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await expect(scene.locator('.train')).not.toHaveCSS('animation-name', 'none')
  await expect(scene.locator('.train')).toBeVisible()
  await expect(scene.locator('.monument')).toBeVisible()
  await capture(page, 'empty')
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '如何为未来城市设计一套公共交通调度系统', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('科学馆')
  await page.mouse.move(13, 399)
  await capture(page, 'workspace')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await capture(page, 'wide')
  await page.setViewportSize({ width: 1024, height: 720 })
  await capture(page, 'small')
  await page.setViewportSize(VIEWPORT)
  await settings()
  await personalize()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await capture(page, 'personalize')
  const preview = page.getByTestId('theme-scene-preview')
  await page.locator('[data-field=line]').selectOption('0')
  await expect(preview.locator('.inscription small')).toContainText('共产党宣言')
  await workspace()
  await expect(scene.locator('.inscription small')).toContainText('共产党宣言')
  await capture(page, 'classic')
  await settings()
  await personalize()
  await page.locator('[data-field=caption]').fill('为每一个人设计')
  await expect(preview.locator('small')).toHaveCount(0)
  await page.locator('[data-field=title]').fill('明天的城市')
  await page.locator('[data-section=figures] summary').click()
  await page.locator('[data-field=cast]').selectOption('readers')
  await expect(page.locator('[data-section=figures]')).toHaveAttribute('open', '')
  await page.locator('[data-control=monument]').uncheck()
  await capture(page, 'figure-settings')
  await workspace()
  await expect(scene.locator('.monument')).toHaveCount(0)
  await expect(scene.locator('.cast.readers')).toBeVisible()
  await expect(scene.locator('strong')).toHaveText('明天的城市')
  await expect(scene.locator('.inscription')).toHaveText('为每一个人设计')
  await capture(page, 'leisure')
  await settings()
  await personalize()
  for (const preset of ['space', 'garden', 'farm', 'dawn', 'night', 'focus', 'city']) {
    await page.locator('[data-scene-option="' + preset + '"]').click()
    await expect(preview.locator('.mural')).toHaveAttribute('data-preset', preset)
    await workspace()
    await expect(scene).toHaveAttribute('data-preset', preset)
    if (preset === 'city') await expect(scene.locator('strong')).toHaveText('明天的城市')
    else {
      if (preset === 'focus')
        expect(await scene.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
      await capture(page, preset)
    }
    await settings()
    await personalize()
  }
  await page.getByTestId('scene-reset').click()
  await expect(preview.locator('strong')).toHaveText('共产主义已经实现')
  await expect(preview.locator('.monument')).toBeVisible()
  await page.locator('[data-section=display] summary').click()
  await page.locator('[data-control=static]').check()
  await workspace()
  await expect(scene).toHaveClass(/still/)
  expect(await scene.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await capture(page, 'still')
  await settings()
  await personalize()
  await page.getByTestId('scene-reset').click()
  await page.getByTestId('scene-motion').click()
  await workspace()
  await expect(scene).toHaveClass(/still/)
  await settings()
  await personalize()
  await page.getByTestId('scene-motion').click()
  await workspace()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(scene.locator('.train')).toHaveCSS('animation-name', 'none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene.locator('.train')).not.toHaveCSS('animation-name', 'none')
})

test('Mural controls and other surfaces', async ({
  page,
  electronApp,
  workspaceRoot,
  piAgentDir
}) => {
  await page.setViewportSize(VIEWPORT)
  setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, id)
  await mockSessionContextUsage(electronApp, shellId)
  await install(page)
  const settings = () => page.locator('a[href="#/settings"]').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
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
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await page.getByTestId('workspace-toggle-files').click()
  await page.getByRole('button', { name: 'theme.ts', exact: true }).click()
  await expect(page.getByTestId('file-code-view')).toContainText('paper')
  await capture(page, 'files')
  await page.getByTestId('workspace-collapse-files').click()
  await settings()
  await capture(page, 'settings')
  await page.locator('a[href="#/workspace"]').click()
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

// A whole-device snapshot. Electron's GPU process CPU percentage is a separate counter.
function deviceLoad() {
  if (process.platform !== 'darwin') return null
  try {
    const result = execFileSync('/usr/sbin/ioreg', ['-r', '-c', 'AGXAccelerator', '-d', '1'], {
      encoding: 'utf8',
      timeout: 3000,
      maxBuffer: 4 * 1024 * 1024
    }).match(/"Device Utilization %"=(\d+)/)
    return result ? Number(result[1]) : null
  } catch {
    return null
  }
}
test('Mural market lifecycle and comparison with plain', async ({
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
  await capture(page, 'overview')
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
    for (const [i, style] of ['communistUtopia', 'none', 'christmasSnowman'].entries()) {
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
        await expect(root).not.toHaveAttribute('style', /--market-skin-group/)
        await expect(page.locator('.mural')).toHaveCount(0)
        await expect(root).not.toHaveAttribute('data-visual-skin', /.+/)
      }
      const switchFlowMs = i ? performance.now() - switchStart : null
      const sessionStarted = performance.now()
      await page
        .getByTestId('session-row-' + longId)
        .getByRole('button', { name: '对照主题配色', exact: true })
        .click()
      await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
      const sessionMs = performance.now() - sessionStarted
      await capture(page, i === 2 ? 'baseline' : i ? 'cleanup' : 'long-session')
      if (!i) {
        await page.setViewportSize({ width: 1024, height: 720 })
        await expect(page.locator('.mural .subtitle')).toBeHidden()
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
      const idleGpu = deviceLoad()
      const scroll = await scrollSample(page)
      const active = await metrics()
      const scrollGpu = deviceLoad()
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
      samples[style] = {
        switchFlowMs,
        sessionMs,
        idleFps,
        idle,
        idleGpu,
        scroll,
        active,
        scrollGpu,
        firstReplyMs
      }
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

test('Mural offline reload presents a usable local workspace', async ({
  page,
  startupMetrics,
  electronApp
}) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.getByTestId('theme-scene').locator('.cast')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.piSwitch.settings.get().then((s) => s.mascotStyle)))
    .toBe('communistUtopia')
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
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const win = await electronApp.browserWindow(page)
  await win.evaluate((w) => w.focus())
  const scene = page.getByTestId('theme-scene').locator('.mural')
  const train = scene.locator('.train')
  await expect(train).toHaveCSS('animation-play-state', 'running')
  const animating = await scene.evaluate(
    (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
  )
  const nativeState = () =>
    win.evaluate((w) => ({
      visible: w.isVisible(),
      minimized: w.isMinimized(),
      minimizable: w.isMinimizable(),
      focused: w.isFocused()
    }))
  const running = () =>
    page.evaluate(
      () =>
        document
          .querySelector('.mural')
          ?.getAnimations({ subtree: true })
          .filter((a) => a.playState === 'running').length
    )
  // Playwright otherwise makes Chromium report a focused, visible page even when hidden.
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const initial = await nativeState()
  await win.evaluate((w) => w.hide())
  await expect.poll(nativeState).toMatchObject({ visible: false })
  const hidden = await page.evaluate(() => ({
    visibility: document.visibilityState,
    focus: document.hasFocus()
  }))
  fs.writeFileSync(
    path.join(output, 'visibility.json'),
    JSON.stringify(
      { initial, hidden, nativeHidden: await nativeState(), running: await running() },
      null,
      2
    )
  )
  await expect.poll(running).toBe(0)
  await win.evaluate((w) => {
    w.show()
    w.focus()
  })
  await expect(train).toHaveCSS('animation-play-state', 'running')
  fs.writeFileSync(
    path.join(output, 'startup.json'),
    JSON.stringify({ startupMetrics, offlineReadyMs: readyMs, animating, initial, hidden }, null, 2)
  )
  await win.evaluate((w) => w.minimize())
  await expect.poll(nativeState).toMatchObject({ minimized: true })
  await expect.poll(running).toBe(0)
  const minimized = await nativeState()
  await win.evaluate((w) => {
    w.restore()
    w.focus()
  })
  await expect.poll(nativeState).toMatchObject({ minimized: false, visible: true })
  await expect(train).toHaveCSS('animation-play-state', 'running')
  await expect(scene).toHaveCount(1)
  await editor.fill('本地草稿')
  await expect(editor).toContainText('本地草稿')
  await capture(page, 'offline')
  fs.writeFileSync(
    path.join(output, 'startup.json'),
    JSON.stringify(
      { startupMetrics, offlineReadyMs: readyMs, animating, initial, hidden, minimized },
      null,
      2
    )
  )
})

test('Mural motion recording and detail views', async ({ page, electronApp }) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  const win = await electronApp.browserWindow(page)
  await win.evaluate((w) => w.focus())
  const scene = page.getByTestId('theme-scene').locator('.mural')
  const train = scene.locator('.train')
  await expect(train).toHaveCSS('animation-play-state', 'running')
  await capture(page, 'plaza')
  for (const [file, x, y, width, height] of [
    ['flag-title', 318, 0, 600, 195],
    ['monument', 1294, 52, 306, 222],
    ['city', 860, 230, 740, 345],
    ['railway', 1130, 270, 470, 260],
    ['airship', 1020, 52, 293, 138],
    ['fountain', 645, 507, 517, 267],
    ['builders', 1124, 509, 476, 432],
    ['flowers', 0, 659, 417, 341],
    ['ribbon', 1118, 919, 482, 81],
    ['input', 404, 817, 780, 158]
  ] as const)
    await page.screenshot({
      path: path.join(output, file + '.png'),
      scale: 'css',
      clip: { x, y, width, height }
    })
  const framesDir = path.join(output, 'frames')
  fs.mkdirSync(framesDir, { recursive: true })
  const frames: { file: string; time: number }[] = []
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    const file = 'frame-' + frames.length + '.jpg'
    fs.writeFileSync(path.join(framesDir, file), Buffer.from(data, 'base64'))
    frames.push({ file, time: metadata.timestamp ?? Date.now() / 1000 })
  })
  const positions = () =>
    scene.evaluate((el) =>
      [
        '.train',
        '.flag b',
        '.airship',
        '.monument',
        '.power b',
        '.bird b',
        '.fountain i',
        '.wheat'
      ].map((key) => getComputedStyle(el.querySelector(key)!).transform)
    )
  const start = await positions()
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 91,
    maxWidth: 1600,
    maxHeight: 1000,
    everyNthFrame: 3
  })
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const start = performance.now()
        const frame = () => {
          if (performance.now() - start >= 9500) resolve()
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
  )
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  const end = await positions()
  fs.writeFileSync(
    path.join(framesDir, 'capture.json'),
    JSON.stringify({ start, end, frames }, null, 2)
  )
  fs.writeFileSync(
    path.join(framesDir, 'frames.ffconcat'),
    'ffconcat version 1.0\n' +
      frames
        .map(
          ({ file, time }, i) =>
            'file ' +
            file +
            '\nduration ' +
            Math.max(0.001, (frames[i + 1]?.time ?? time + 0.04) - time) +
            '\n'
        )
        .join('')
  )
  expect(frames.length).toBeGreaterThan(1)
  expect(start[0]).not.toBe(end[0])
  expect(start[1]).not.toBe(end[1])
  expect(start[2]).not.toBe(end[2])
  expect(start[3]).toBe(end[3])
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.locator('[data-scene-option=night]').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(scene).toHaveClass(/night/)
  await expect(page.getByTestId('composer-editor')).toHaveCSS('--control-placeholder', '#e4cbaf')
  await capture(page, 'night-plaza')
})

test('Mural custom materials persist through restart of the renderer', async ({
  page,
  piAgentDir,
  workspaceRoot,
  electronApp
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, longId)
  await install(page)
  await page.getByTestId('settings-section-mascot').click()
  const section = (key: string) => page.locator('[data-section=' + key + '] summary').click()
  const control = (key: string) => page.locator('[data-control=' + key + ']')
  const preview = page.getByTestId('theme-scene-preview')
  await page.locator('[data-field=line]').selectOption('1')
  await expect(preview.locator('.inscription small')).toContainText('哥达纲领批判')
  await page.locator('[data-field=line]').selectOption('3')
  await expect(preview.locator('.inscription')).toHaveText('让技术服务于每一个人。')
  await section('frame')
  await control('flagOpacity').press('Home')
  await expect(preview.locator('.flag')).toHaveCSS('opacity', '0')
  await control('flagOpacity').press('ArrowRight')
  await control('flagOpacity').press('PageUp')
  await expect(preview.locator('.flag')).toHaveCSS('opacity', '0.11')
  await section('figures')
  await page.locator('[data-field=finish]').selectOption('granite')
  await section('transit')
  await control('airCount').press('End')
  await control('travel').uncheck()
  await expect(preview.locator('.airship')).toHaveCount(3)
  await capture(page, 'transit-settings')
  await section('garden')
  await control('birds').uncheck()
  await section('display')
  await control('saturation').press('Home')
  await page.locator('a[href="#/workspace"]').click()
  await expect
    .poll(() =>
      page.evaluate(
        async (id) =>
          (await window.piSwitch.settings.get()).themeScenes?.[id]?.mural?.city?.values?.saturation,
        slug
      )
    )
    .toBe(0)
  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden()
  const scene = page.getByTestId('theme-scene').locator('.mural')
  await expect(scene.locator('.art')).toHaveCSS('filter', 'brightness(1) saturate(0)')
  await expect(scene.locator('.monument.granite')).toBeVisible()
  await expect(scene.locator('.airship')).toHaveCount(3)
  await expect(scene.locator('.train')).toHaveCSS('animation-name', 'none')
  await expect(scene.locator('.bird')).toHaveCount(0)
  await expect(scene.locator('.flag')).toHaveCSS('opacity', '0.11')
  await expect(scene.locator('.inscription')).toHaveText('让技术服务于每一个人。')
  await capture(page, 'custom')
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-reset').click()
  await page.locator('a[href="#/workspace"]').click()
  await expect(scene.locator('.art')).toHaveCSS('filter', 'none')
  await expect(scene.locator('.flag')).toHaveCSS('opacity', '1')
  await page.getByTestId('workspace-project-0').click({ button: 'right' })
  const projectMenu = page.getByTestId('project-context-menu')
  await expect(projectMenu).toHaveCSS('background-color', 'rgb(255, 250, 240)')
  await expect(projectMenu.getByRole('menuitem')).toHaveCount(10)
  await capture(page, 'project-menu')
  await page.keyboard.press('Escape')
  const row = page.getByTestId('session-row-' + longId)
  await row.click({ button: 'right' })
  const chatMenu = page.getByTestId('session-context-menu')
  await expect(chatMenu).toHaveCSS('background-color', 'rgb(255, 250, 240)')
  await expect(chatMenu.getByRole('menuitem')).toHaveCount(2)
  await capture(page, 'session-menu')
  await page.keyboard.press('Escape')
  await row.getByRole('button', { name: '对照主题配色', exact: true }).click()
  await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'reading')
})
