import { openOverflowPage } from '../navigation'
import { openStreamingProvider } from '../streaming-provider'
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage, type Page } from '../fixtures'
import { VIEWPORT } from './helpers'
import { setupScenePack, setupProject, id, longId, shellId, scrollSample } from './scene-helpers'
const slug = 'misty-jiangnan'
const { output, install, capture, name } = setupScenePack(slug, 'christmas')
const file = (s: string) => path.join(output, s)

async function tap(page: Page) {
  await page.evaluate(() => {
    const create = AudioContext.prototype.createDynamicsCompressor
    AudioContext.prototype.createDynamicsCompressor = function () {
      const node = create.call(this)
      const analyser = node.connect(this.createAnalyser())
      const stream = node.connect(this.createMediaStreamDestination())
      const recorder = new MediaRecorder(stream.stream)
      const parts: Blob[] = []
      recorder.ondataavailable = (e) => parts.push(e.data)
      const recording = new Promise<string>((resolve) => {
        recorder.onstop = async () => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1]!)
          reader.readAsDataURL(new Blob(parts))
        }
      })
      recorder.start()
      Object.assign(window, {
        probe: {
          ctx: this,
          recording,
          recorder,
          level() {
            const a = new Float32Array(analyser.fftSize)
            analyser.getFloatTimeDomainData(a)
            return Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length)
          }
        }
      })
      return node
    }
  })
}
declare global {
  interface Window {
    probe: {
      ctx: AudioContext
      recording: Promise<string>
      recorder: MediaRecorder
      level: () => number
    }
  }
}
test('Canal workspace and offline mix', async ({
  page,
  piAgentDir,
  workspaceRoot,
  electronApp,
  testUserData
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  for (const session of [id, longId]) await mockSessionContextUsage(electronApp, session)
  await install(page)
  const market = () => page.getByTestId('settings-section-market').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  const root = page.locator('html')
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

  await page.getByTestId('market-tab-theme').click()
  await card.locator('img').evaluate((img) => img.decode())
  await capture(page, 'market')
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  const play = page.getByTestId('ambient-play')
  await workspace()
  await expect(play).toHaveAttribute('data-status', 'paused')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'empty')
  await tap(page)
  await page.context().setOffline(true)
  await play.click()
  await expect(play).toHaveAttribute('data-status', 'playing')
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.0001)
  await capture(page, 'playing')
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await page.mouse.move(10, 380)
  await capture(page, 'workspace')
  await page
    .locator('.assistant-message-body pre')
    .first()
    .screenshot({ path: file('markdown.png') })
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

  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  await page.locator('.sound-volume button').first().click()
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeLessThan(0.00001)
  await page.locator('.sound-volume button').first().click()
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)

  await page.getByTestId('ambient-open').click()
  await page.locator('[data-track=willow]').fill('22')
  await page.locator('[data-track=boat]').fill('12')
  await capture(page, 'mix')
  await page.getByTestId('ambient-source').selectOption('spring')
  await page.getByTestId('ambient-mode').selectOption('compact')
  await page.keyboard.press('Escape')
  await capture(page, 'compact')
  await page
    .getByTestId('session-row-' + longId)
    .getByRole('button', { name: '对照主题配色', exact: true })
    .click()
  await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
  await capture(page, 'long')
  const samples = [await scrollSample(page)]
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  await page
    .getByTestId('session-row-' + id)
    .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
    .click()
  await settings()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await capture(page, 'personalize')
  await page.locator('.river-options').scrollIntoViewIfNeeded()
  await capture(page, 'poetry')
  await page.locator('.ambient-options').last().scrollIntoViewIfNeeded()
  await capture(page, 'weather')
  await page.getByTestId('ambient-mode').selectOption('full')
  await page.locator('[data-scene-option=night]').click()
  await capture(page, 'settings')
  await workspace()
  await expect(page.locator('.river.night')).toBeVisible()
  await capture(page, 'night')
  const options = async () => {
    await settings()
    await page.getByTestId('settings-section-mascot').click()
  }
  await options()
  await page.locator('[data-scene-option=spring]').click()
  await workspace()
  await expect(page.locator('.river')).toHaveCSS('background-image', /spring.webp/)
  await capture(page, 'spring')
  for (const preset of ['lake', 'temple', 'canal', 'ink']) {
    await options()
    await page.locator('[data-scene-option=' + preset + ']').click()
    await workspace()
    await expect(page.locator('.river')).toHaveCSS('background-image', new RegExp(preset + '.webp'))
    await capture(page, preset)
  }
  await options()
  await page.locator('[data-scene-option=day]').click()
  await page.getByTestId('ambient-still').check()
  await workspace()
  await expect(page.locator('.river.live')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  await capture(page, 'static')
  await options()
  await page.getByTestId('ambient-focus').check()
  await workspace()
  await capture(page, 'focus')
  await options()
  await page.getByTestId('scene-reset').click()
  await workspace()
  await expect(page.locator('.river.live')).toBeVisible()
  await expect(play).toHaveAttribute('data-status', 'playing')
  const recording = await page.evaluate(() => {
    window.probe.recorder.stop()
    return window.probe.recording
  })
  fs.writeFileSync(file('mix.webm'), Buffer.from(recording, 'base64'))
  await page.getByTestId('ambient-open').click()
  await page.getByTestId('ambient-minutes').fill('0.03')
  await page.keyboard.press('Escape')
  await expect(play).toHaveAttribute('data-status', 'paused')
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeLessThan(0.00001)
  await play.click()
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  const mainWindow = await electronApp.browserWindow(page)
  await mainWindow.evaluate((w) => w.hide())
  await expect.poll(() => mainWindow.evaluate((w) => w.isVisible())).toBe(false)
  const before = await page.evaluate(() => window.probe.ctx.currentTime)
  await expect
    .poll(() => page.evaluate(() => window.probe.ctx.currentTime))
    .toBeGreaterThan(before + 0.5)
  const background = await page.evaluate(() => ({
    hidden: document.hidden,
    active: !!document.querySelector('.river.live'),
    level: window.probe.level()
  }))
  fs.writeFileSync(file('hidden.json'), JSON.stringify(background))
  expect(background.level).toBeGreaterThan(0.0001)
  await mainWindow.evaluate((w) => w.show())
  await expect.poll(() => page.evaluate(() => document.hidden)).toBe(false)
  await page.context().setOffline(false)
  await options()
  await page.locator('[data-mascot-option="none"]').click()
  await workspace()
  await expect(root).not.toHaveAttribute('data-visual-skin', slug)
  await expect(page.locator('.river,.sound-card')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.probe.ctx.state)).toBe('closed')
  await capture(page, 'cleanup')
  const profile = async () => {
    await page
      .getByTestId('session-row-' + longId)
      .getByRole('button', { name: '对照主题配色', exact: true })
      .click()
    samples.push(await scrollSample(page))
  }
  await profile()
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

  await profile()
  fs.writeFileSync(file('scroll.json'), JSON.stringify(samples, null, 2))
  await options()
  await page.locator('[data-mascot-option="none"]').click()
  await market()
  await page.getByTestId('market-tab-theme').click()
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
if (process.env.RIVER_SOAK === '1') {
  test('One hour ambient playback profile', async ({ page, electronApp, startupMetrics }) => {
    test.setTimeout(3700000)
    await page.setViewportSize(VIEWPORT)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await install(page)
    await page.locator('a[href="#/workspace"]').click()
    await tap(page)
    await page.context().setOffline(true)
    await page.getByTestId('ambient-play').click()
    await page.getByTestId('ambient-open').click()
    await page.locator('[data-track=willow]').fill('22')
    await page.locator('[data-track=boat]').fill('12')
    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.0001)
    await page.evaluate(() => {
      window.probe.recorder.stop()
    })
    const start = performance.now()
    const samples = []
    const metrics = () =>
      electronApp.evaluate(({ app }) =>
        app
          .getAppMetrics()
          .filter((m) => ['Tab', 'GPU'].includes(m.type))
          .map((m) => [m.type, m.cpu.percentCPUUsage, m.memory.workingSetSize])
      )
    await metrics()
    while (performance.now() - start < 3600000) {
      const reading = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const start = performance.now()
            let frames = 0,
              low = Infinity,
              peak = 0
            let done = false
            function tick() {
              if (!done) {
                frames++
                requestAnimationFrame(tick)
              }
            }
            tick()
            const sample = setInterval(() => {
              const level = window.probe.level()
              low = Math.min(low, level)
              peak = Math.max(peak, level)
              const elapsed = performance.now() - start
              if (elapsed >= 60000) {
                done = true
                clearInterval(sample)
                resolve({
                  low,
                  peak,
                  fps: (frames * 1000) / elapsed,
                  elapsed,
                  clock: window.probe.ctx.currentTime,
                  state: window.probe.ctx.state,
                  visible: !document.hidden,
                  live: !!document.querySelector('.river.live')
                })
              }
            }, 1000)
          })
      )
      samples.push({
        seconds: (performance.now() - start) / 1000,
        reading,
        processes: await metrics()
      })
      fs.writeFileSync(file('hour.json'), JSON.stringify({ startupMetrics, samples }, null, 2))
    }
    expect(await page.evaluate(() => window.probe.ctx.currentTime)).toBeGreaterThanOrEqual(3600)
    await expect(page.getByTestId('ambient-play')).toHaveAttribute('data-status', 'playing')
  })
}

if (process.env.RIVER_DEMO === '1') {
  test('Canal recording and track boundaries', async ({
    page,
    electronApp,
    workspaceRoot,
    piAgentDir
  }) => {
    await page.setViewportSize({ width: 1920, height: 1200 })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    setupProject(piAgentDir, workspaceRoot)
    await mockSessionContextUsage(electronApp, id)
    await install(page)
    const workspace = () => page.locator('a[href="#/workspace"]').click()
    await workspace()
    await page
      .getByTestId('session-row-' + id)
      .getByRole('button', { name: '怎样让桌面工作台看起来更舒适', exact: true })
      .click()
    await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
    await tap(page)
    await page.context().setOffline(true)
    await page.evaluate(() => {
      const create = AudioContext.prototype.createBufferSource
      const voices: AudioBufferSourceNode[] = []
      AudioContext.prototype.createBufferSource = function () {
        const n = create.call(this)
        voices.push(n)
        return n
      }
      Object.assign(window, { voices })
    })
    const cdp = await page.context().newCDPSession(page)
    const frames: number[] = []
    const dir = file('frames')
    fs.mkdirSync(dir, { recursive: true })
    cdp.on('Page.screencastFrame', (e) => {
      void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId })
      fs.writeFileSync(path.join(dir, frames.length + '.jpg'), Buffer.from(e.data, 'base64'))
      frames.push(e.metadata.timestamp)
    })
    const play = page.getByTestId('ambient-play')
    await play.click()
    await expect(play).toHaveAttribute('data-status', 'playing')
    await page.mouse.move(0, 0)
    const offset = await page.evaluate(() => window.probe.ctx.currentTime)
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 91,
      maxWidth: 1920,
      maxHeight: 1200,
      everyNthFrame: 2
    })
    const until = (seconds: number) =>
      page.evaluate(
        (sec) =>
          new Promise<void>((resolve) => {
            function sample() {
              if (window.probe.ctx.currentTime >= sec) resolve()
              else requestAnimationFrame(sample)
            }
            sample()
          }),
        seconds
      )
    await until(2)
    await capture(page, 'cover')
    await until(6)
    await page.getByTestId('ambient-open').click()
    await page.locator('[data-track=boat]').fill('22')
    await until(10)
    await page.keyboard.press('Escape')
    await page.mouse.move(0, 0)
    await until(14)
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-mascot').click()
    await expect(page.getByText('烟雨江南 · 小楼听雨', { exact: true }).first()).toBeVisible()
    await page.locator('[data-scene-option=night]').click()
    await workspace()
    await page.mouse.move(0, 0)
    await expect(page.locator('.river.night')).toBeVisible()
    await until(26)
    await capture(page, 'night-wide')
    await until(35)
    await cdp.send('Page.stopScreencast')
    fs.writeFileSync(file('frames.json'), JSON.stringify({ offset, frames }))
    const recording = await page.evaluate(() => {
      window.probe.recorder.stop()
      return window.probe.recording
    })
    fs.writeFileSync(file('live.webm'), Buffer.from(recording, 'base64'))
    await page.getByTestId('ambient-open').click()
    const tracks = page.locator('dialog[open] [data-track]')
    await expect(tracks).toHaveCount(13)
    const order: string[] = []
    for (const track of await tracks.all()) {
      const key = await track.getAttribute('data-track')
      if (key) order.push(key)
      await track.fill('100')
    }
    await page.locator('dialog[open] input[type=range]').first().fill('100')
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { voices: AudioBufferSourceNode[] }).voices.length
        )
      )
      .toBe(13)
    const inspection = await page.evaluate(async () => {
      const voices = (window as unknown as { voices: AudioBufferSourceNode[] }).voices
      const boundaries = voices.map((n) => {
        const b = n.buffer!
        const a = b.getChannelData(0)
        const end = Math.round(n.loopEnd * b.sampleRate),
          start = Math.round(n.loopStart * b.sampleRate)
        let peak = 0,
          maxStep = 0
        for (let j = 1; j < a.length; j++) {
          peak = Math.max(peak, Math.abs(a[j]!))
          maxStep = Math.max(maxStep, Math.abs(a[j]! - a[j - 1]!))
        }
        return {
          duration: b.duration,
          bytes: b.length * b.numberOfChannels * 4,
          loop: n.loop,
          start,
          end,
          peak,
          maxStep,
          seam: Math.abs(a[end - 1]! - a[start]!)
        }
      })
      const start = window.probe.ctx.currentTime
      let min = Infinity,
        max = 0
      while (window.probe.ctx.currentTime - start < 4) {
        const rms = window.probe.level()
        min = Math.min(min, rms)
        max = Math.max(max, rms)
        await new Promise(requestAnimationFrame)
      }
      return { boundaries, min, max }
    })
    fs.writeFileSync(file('audio.json'), JSON.stringify({ order, ...inspection }, null, 2))
    for (const b of inspection.boundaries) {
      expect(b.loop).toBeTruthy()
      expect(b.peak).toBeGreaterThan(0.001)
      expect(b.seam).toBeLessThanOrEqual(b.maxStep)
    }
    expect(inspection.max).toBeLessThan(1)
    const local = path.resolve(
      process.env.PI_HARNESS_PACKAGES_DIR ?? '../pi-Harness-packages',
      'theme-' + slug,
      'assets/audio/drops.mp3'
    )
    await page.locator('dialog[open] input[type=file]').setInputFiles(local)
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { voices: AudioBufferSourceNode[] }).voices.length
        )
      )
      .toBe(14)
    await page.keyboard.press('Escape')
    await play.click()
    await expect.poll(() => page.evaluate(() => window.probe.level())).toBeLessThan(0.00001)
  })
}

test('River preferences and local streaming', async ({
  page,
  piAgentDir,
  workspaceRoot,
  electronApp
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, shellId)
  await install(page)
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  await page.getByTestId('market-tab-theme').click()
  const card = page.locator(`[data-market-package="${name}"]`)
  await card.locator('img').evaluate((img) => img.decode())
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'market')
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-options').scrollIntoViewIfNeeded()
  await capture(page, 'personalize')
  const controls = page.locator('.river-options')
  await controls.locator('select').first().selectOption('-1')
  await controls.locator('textarea').fill('半窗烟雨，一盏清茶。')
  await controls.locator('[data-river-control=boat]').uncheck()
  await expect(page.getByTestId('theme-scene-preview').locator('.vessel')).toHaveCount(0)
  await controls.locator('[data-river-control=boat]').check()
  await expect(page.getByTestId('theme-scene-preview').locator('.vessel')).toBeVisible()
  await controls.locator('textarea').scrollIntoViewIfNeeded()
  await capture(page, 'poetry')
  await page.getByTestId('ambient-weather').selectOption('spring')
  await page.getByText('声音跟随天气', { exact: true }).click()
  await page.getByTestId('ambient-weather').scrollIntoViewIfNeeded()
  await capture(page, 'weather')
  await workspace()
  await expect(page.locator('.verse')).toContainText('半窗烟雨')
  await expect(page.locator('.sound-name')).toContainText('连续春雨')
  await capture(page, 'custom')
  await page.getByTestId('ambient-open').click()
  await expect(page.locator('.presets button')).toHaveCount(7)
  await page.locator('.presets').getByText('寒山钟声').click()
  await expect(page.locator('[data-track=bell]')).toHaveValue('0')
  await expect(page.locator('[data-track=river]')).toHaveValue('22')
  await capture(page, 'mix')
  await page.keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.river.live')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.locator('.river.live')).toBeVisible()
  await tap(page)
  await page.getByTestId('ambient-play').click()
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  const provider = await openStreamingProvider(piAgentDir)
  try {
    await page.evaluate(async () => {
      await window.piSwitch.models.list()
      await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
    })
    await page
      .getByTestId('session-row-' + shellId)
      .getByRole('button', { name: '检查工作区文件', exact: true })
      .click()
    await expect(page.locator('.assistant-message-body')).toContainText('有新的修改')
    await page.getByTestId('workspace-new-session').click()
    await expect(page.getByTestId('chat-scroller')).not.toContainText('有新的修改')
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    const editor = page.getByTestId('composer-editor')
    await editor.fill('检查流式输出')
    const started = performance.now()
    await editor.press('Enter')
    await expect.poll(() => provider.requests.length).toBe(1)
    await expect(page.getByTestId('chat-scroller')).toContainText('Local reply')
    fs.writeFileSync(
      file('stream.json'),
      JSON.stringify({
        firstReplyMs: performance.now() - started,
        level: await page.evaluate(() => window.probe.level())
      })
    )
    await capture(page, 'streaming')
    provider.finishResponse()
    await expect(
      page.getByTestId('chat-composer').getByRole('button', { name: /终止|Abort/, exact: true })
    ).toHaveCount(0)
  } finally {
    provider.provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.provider.close(() => resolve()))
  }
  await settings()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('scene-reset').click()
  await capture(page, 'settings')
  await workspace()
  await expect(page.locator('.verse')).toContainText('小楼一夜听春雨')
  await page.evaluate(() => window.probe.recorder.stop())
})

test('River workspace file, shell and git', async ({
  page,
  piAgentDir,
  workspaceRoot,
  electronApp
}) => {
  await page.setViewportSize(VIEWPORT)
  setupProject(piAgentDir, workspaceRoot)
  await mockSessionContextUsage(electronApp, shellId)
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await tap(page)
  await page.getByTestId('ambient-play').click()
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)
  await page
    .getByTestId('session-row-' + shellId)
    .getByRole('button', { name: '检查工作区文件', exact: true })
    .click()
  await expect(page.locator('.assistant-message-body')).toContainText('有新的修改')
  await page.getByTestId('workspace-toggle-files').click()
  await page.getByRole('button', { name: 'theme.ts', exact: true }).click()
  await expect(page.getByTestId('file-code-view')).toContainText('paper')
  await capture(page, 'files')
  await page.getByTestId('workspace-collapse-files').click()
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
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.001)

  await page.evaluate(() => window.probe.recorder.stop())
})
