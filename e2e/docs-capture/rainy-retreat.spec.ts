import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage, type Page } from '../fixtures'
import { VIEWPORT } from './helpers'
import { setupScenePack, setupProject, id, shellId, longId, scrollSample } from './scene-helpers'
import { openOverflowPage } from '../navigation'
import { openStreamingProvider } from '../streaming-provider'
const baseline = process.env.RETREAT_BASELINE === '1'
const slug = 'rainy-retreat'
const { output, install, capture, name } = setupScenePack(
  slug,
  ...(baseline ? ['summer-konbini'] : [])
)
const file = (s: string) => path.join(output, s)

async function tap(page: Page) {
  await page.evaluate(() => {
    const starts: { seam: number; rate: number; duration: number }[] = []
    const original = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, duration?: number) {
      if (this.loop && this.buffer) {
        const b = this.buffer
        const a = Math.round(this.loopStart * b.sampleRate),
          z = Math.round(this.loopEnd * b.sampleRate)
        let ratio = 0
        for (let i = 0; i < b.numberOfChannels; i++) {
          const samples = b.getChannelData(i)
          let sum = 0
          for (let j = a; j < a + 2048; j++) sum += (samples[j + 1]! - samples[j]!) ** 2
          ratio = Math.max(
            ratio,
            Math.abs(samples[a]! - samples[z - 1]!) / Math.max(0.000001, Math.sqrt(sum / 2048))
          )
        }
        starts.push({ seam: ratio, rate: b.sampleRate, duration: this.loopEnd - this.loopStart })
      }
      if (duration === undefined) original.call(this, when, offset)
      else original.call(this, when, offset, duration)
    }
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
          starts,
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
      starts: { seam: number; rate: number; duration: number }[]
      ctx: AudioContext
      recording: Promise<string>
      recorder: MediaRecorder
      level: () => number
    }
  }
}
test('Forest workspace and offline mix', async ({
  page,
  piAgentDir,
  workspaceRoot,
  electronApp
}) => {
  await page.setViewportSize(VIEWPORT)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  setupProject(piAgentDir, workspaceRoot)
  for (const session of [id, longId]) await mockSessionContextUsage(electronApp, session)
  await install(page)
  const workspace = () => page.locator('a[href="#/workspace"]').click()
  const settings = () => page.locator('a[href="#/settings"]').click()
  const play = page.getByTestId('ambient-play')
  await workspace()
  await expect(play).toHaveAttribute('data-status', 'paused')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await capture(page, 'empty')
  const frames: string[] = []
  const cdp = await page.context().newCDPSession(page)
  let previous = 0
  const directory = file('frames')
  fs.mkdirSync(directory, { recursive: true })
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined)
    const now = metadata.timestamp ?? 0
    if (now - previous < 0.066) return
    if (previous) frames.push('duration ' + (now - previous))
    previous = now
    const jpg = 'frame-' + frames.length + '.jpg'
    fs.writeFileSync(path.join(directory, jpg), Buffer.from(data, 'base64'))
    frames.push('file ' + jpg)
  })
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 88,
    maxWidth: 1600,
    maxHeight: 1000,
    everyNthFrame: 3
  })
  await tap(page)
  await page.context().setOffline(true)
  await play.click()
  await expect(play).toHaveAttribute('data-status', 'playing')
  await expect.poll(() => page.evaluate(() => window.probe.level())).toBeGreaterThan(0.0001)
  await capture(page, 'playing')
  const originalContext = await page.evaluateHandle(() => window.probe.ctx)
  const count = () => page.evaluate(() => window.probe.starts.length)
  const level = () => page.evaluate(() => window.probe.level())
  const active = () =>
    page.evaluate((ctx) => ctx === window.probe.ctx && ctx.state === 'running', originalContext)
  const stats: Record<string, unknown> = {}
  const clip = async (key: string, x: number, y: number, width: number, height: number) =>
    page.screenshot({ path: file(key + '.png'), clip: { x, y, width, height }, scale: 'css' })
  for (const [key, x, y, w, h] of [
    ['arched-window', 494, 0, 1106, 650],
    ['rain', 850, 100, 380, 490],
    ['droplets', 886, 250, 330, 280],
    ['desk', 317, 475, 526, 337],
    ['books', 0, 0, 462, 790],
    ['coffee', 515, 590, 210, 227],
    ['cat', 1040, 635, 560, 264],
    ['cabin', 1270, 345, 290, 250],
    ['player', 1268, 89, 332, 153]
  ] as const)
    await clip(key, x, y, w, h)
  await page
    .getByTestId('session-row-' + id)
    .locator('button[title].text-left')
    .click()
  await expect(page.locator('.assistant-message-body pre code')).toContainText('Aurora Studio')
  await capture(page, 'workspace')
  expect(await active()).toBe(true)
  expect(await count()).toBe(1)
  await page
    .locator('.assistant-message-body pre')
    .first()
    .screenshot({ path: file('markdown.png') })
  const control = page.locator('.sound-volume input')
  await control.fill('0')
  await expect.poll(level).toBeLessThan(0.000001)
  await control.fill('30')
  await expect.poll(level).toBeGreaterThan(0.0001)
  stats.afterVolume = await level()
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
  ] as const) {
    await page.setViewportSize({ width, height })
    await capture(page, width === 1024 ? 'small' : 'wide')
  }
  await page.setViewportSize(VIEWPORT)
  await page.getByTestId('ambient-open').click()
  await page.locator('[data-track=wind]').fill('20')
  await page.locator('[data-track=cat]').fill('12')
  await expect.poll(count).toBe(3)
  await capture(page, 'mix')
  await page.getByTestId('ambient-source').selectOption('forest')
  await expect.poll(count).toBe(4)
  await page.getByTestId('ambient-source').scrollIntoViewIfNeeded()
  await capture(page, 'source')
  await page.getByTestId('ambient-minutes').fill('30')
  await capture(page, 'timer')
  await page.getByTestId('ambient-mode').selectOption('compact')
  await page.keyboard.press('Escape')
  await capture(page, 'compact')
  await page
    .getByTestId('session-row-' + longId)
    .locator('button[title].text-left')
    .click()
  await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
  await capture(page, 'long-session')
  await cdp.send('Page.stopScreencast')
  await cdp.detach()
  fs.writeFileSync(path.join(directory, 'frames.txt'), frames.join('\n'))
  stats.scroll = await scrollSample(page)
  expect(await active()).toBe(true)
  expect(await count()).toBe(4)
  await settings()
  await capture(page, 'settings')
  await page.getByTestId('settings-section-mascot').click()
  const options = page.getByTestId('scene-options')
  await options.scrollIntoViewIfNeeded()
  await capture(page, 'personalize')
  await options.locator('.ambient-options').scrollIntoViewIfNeeded()
  await capture(page, 'weather')
  await options.getByTestId('ambient-mode').selectOption('full')
  await page.locator('[data-scene-option=day]').click()
  await expect(page.getByTestId('theme-scene-preview')).toHaveAttribute('style', /day.webp/)
  await workspace()
  await page.getByTestId('workspace-new-session').click()
  await expect(page.getByTestId('theme-scene')).toHaveAttribute('style', /day.webp/)
  await capture(page, 'afternoon')
  expect(await active()).toBe(true)
  const personalize = async () => {
    await settings()
    await page.getByTestId('settings-section-mascot').click()
  }
  await personalize()
  await options.getByTestId('ambient-still').check()
  await workspace()
  await expect(page.locator('.window-art.live')).toHaveCount(0)
  await expect.poll(level).toBeGreaterThan(0.0001)
  await capture(page, 'still')
  await personalize()
  await options.getByTestId('ambient-focus').check()
  await workspace()
  await capture(page, 'focus')
  await personalize()
  await options.getByTestId('ambient-focus').uncheck()
  await options.getByTestId('ambient-still').uncheck()
  for (const key of ['cat', 'coffee', 'cabin', 'lantern'])
    await options.locator('[data-object=' + key + ']').uncheck()
  await workspace()
  await expect(page.locator('.clean')).toHaveCount(4)
  await capture(page, 'clear')
  await personalize()
  await page.getByTestId('scene-reset').click()
  await workspace()
  await expect(page.locator('.clean')).toHaveCount(0)
  await expect(page.locator('.window-art.live')).toBeVisible()
  expect(await active()).toBe(true)
  await page.getByTestId('ambient-open').click()
  await page.getByTestId('ambient-minutes').fill('0.025')
  await page.keyboard.press('Escape')
  await expect(play).toHaveAttribute('data-status', 'paused')
  await expect.poll(level).toBeLessThan(0.00001)
  stats.afterTimer = await level()
  stats.voices = await page.evaluate(() => window.probe.starts)
  fs.writeFileSync(file('audio.json'), JSON.stringify(stats, null, 2))
  const recording = await page.evaluate(() => {
    window.probe.recorder.stop()
    return window.probe.recording
  })
  fs.writeFileSync(file('mix.webm'), Buffer.from(recording, 'base64'))
  await play.click()
  await expect.poll(level).toBeGreaterThan(0.0001)
  await personalize()
  await page.locator('[data-mascot-option="none"]').click()
  await workspace()
  await expect.poll(() => page.evaluate((ctx) => ctx.state, originalContext)).toBe('closed')
  await expect(page.locator('.window-art,.sound-card')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveAttribute('data-visual-skin', slug)
  await capture(page, 'cleanup')
})

// Native hide/restore needs a regular Electron launch. Playwright forces focus on the page.
test('Offline sound bank and local file', async ({ page, electronApp }) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  await page.locator('a[href="#/workspace"]').click()
  await tap(page)
  await page.context().setOffline(true)
  await electronApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.setAudioMuted(true))
  )
  const play = page.getByTestId('ambient-play')
  await play.click()
  await expect(play).toHaveAttribute('data-status', 'playing')
  await page.getByTestId('ambient-open').click()
  const menu = page.getByTestId('ambient-source')
  const ids = await menu
    .locator('option')
    .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value))
  expect(ids).toHaveLength(16)
  const count = () => page.evaluate(() => window.probe.starts.length)
  for (const [i, id] of ids.entries()) {
    await menu.selectOption(id)
    await expect.poll(count).toBe(i + 1)
  }
  const voices = await page.evaluate(() => window.probe.starts)
  fs.writeFileSync(
    file('loops.json'),
    JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, voices[i]])), null, 2)
  )
  for (const v of voices) {
    expect(v.duration).toBeGreaterThan(1)
    expect(v.seam).toBeLessThan(6)
  }
  const picker = page.locator('.mixer input[type=file]')
  await picker.setInputFiles({
    name: 'bad.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('bad')
  })
  await expect(page.locator('.mixer [role=alert]')).toBeVisible()
  const packages = path.resolve(process.env.PI_HARNESS_PACKAGES_DIR ?? '../pi-Harness-packages')
  await picker.setInputFiles(path.join(packages, 'theme-rainy-retreat/assets/audio/birds.mp3'))
  await expect.poll(count).toBe(ids.length + 1)
  await page.locator('.presets button').first().click()
  await expect.poll(count).toBe(ids.length + 5)
  await expect(page.locator('[data-track=glass]')).toHaveValue('25')
  await page.getByLabel('声音跟随天气').check()
  await page.getByTestId('ambient-weather').selectOption('heavy')
  await expect(menu).toHaveValue('heavy')
  await page.keyboard.press('Escape')
  await play.click()
  await expect(play).toHaveAttribute('data-status', 'paused')
  await page.evaluate(() => window.probe.recorder.stop())
  await page.reload()
  await expect(play).toHaveAttribute('data-status', 'paused')
  await page.getByTestId('ambient-open').click()
  await expect(menu).toHaveValue('heavy')
  await expect(page.locator('.mixer')).not.toContainText('birds.mp3')
})
test('Local market update and unload', async ({ page, testUserData }) => {
  await page.setViewportSize(VIEWPORT)
  await install(page)
  const indexFile = path.join(testUserData, 'market', 'index.json')
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  index.themes[slug].version = '0.9.0'
  fs.writeFileSync(indexFile, JSON.stringify(index))
  expect((await page.evaluate(() => window.piSwitch.market.refresh())).themes[0]).toMatchObject({
    updateAvailable: true
  })
  expect(await page.evaluate((pkg) => window.piSwitch.market.install(pkg), name)).toMatchObject({
    updated: true,
    packId: slug,
    version: '1.0.0'
  })
  await page.locator('a[href="#/workspace"]').click()
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-market').click()
  await page.getByTestId('market-tab-theme').click()
  const card = page.locator('[data-market-package="' + name + '"]')
  await card.scrollIntoViewIfNeeded()
  await card.locator('img').evaluate((img) => img.decode())
  await capture(page, 'market')
  await card.getByRole('button', { name: '卸载' }).click()
  await expect(card.getByRole('button', { name: '安装', exact: true })).toBeEnabled()
  expect((await page.evaluate(() => window.piSwitch.market.installed())).themes).toHaveLength(0)
  expect(fs.existsSync(path.join(testUserData, 'market', 'themes', slug))).toBe(false)
})
if (process.env.RETREAT_SOAK === '1') {
  test('One hour ambient playback profile', async ({ page, electronApp, startupMetrics }) => {
    test.setTimeout(3700000)
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) {
        w.webContents.setAudioMuted(true)
        w.webContents.on('render-process-gone', (_, details) =>
          console.warn('renderer stopped', details.reason)
        )
        w.on('close', () => console.warn('window close', Date.now()))
      }
    })
    await page.setViewportSize(VIEWPORT)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await install(page)
    await page.locator('a[href="#/workspace"]').click()
    await tap(page)
    await page.context().setOffline(true)
    await page.getByTestId('ambient-play').click()
    await page.getByTestId('ambient-open').click()
    await page.locator('[data-track=wind]').fill('22')
    await page.locator('[data-track=cat]').fill('12')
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
                  live: !!document.querySelector('.window-art.live')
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

if (baseline)
  test('Compare three workspaces with streaming and rain', async ({
    page,
    electronApp,
    workspaceRoot,
    piAgentDir,
    startupMetrics
  }) => {
    await page.setViewportSize(VIEWPORT)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    setupProject(piAgentDir, workspaceRoot)
    for (const session of [shellId, longId]) await mockSessionContextUsage(electronApp, session)
    const workspace = () => page.locator('a[href="#/workspace"]').click()
    const settings = () => page.locator('a[href="#/settings"]').click()
    const begin = performance.now()
    await install(page)
    const installFlowMs = performance.now() - begin
    await workspace()
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.webContents.setAudioMuted(true))
    )
    await tap(page)
    await page.getByTestId('ambient-play').click()
    await page.getByTestId('ambient-open').click()
    await page.locator('[data-track=wind]').fill('20')
    await page.locator('[data-track=cat]').fill('12')
    await expect.poll(() => page.evaluate(() => window.probe.starts.length)).toBe(3)
    await page.keyboard.press('Escape')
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

      for (const [i, style] of ['rainy-retreat', 'summer-konbini', 'none'].entries()) {
        const t = performance.now()
        if (i) {
          await settings()
          if (i === 1) {
            await page.getByTestId('settings-section-market').click()
            const pkg = '@piharness/theme-summer-konbini'
            await page.getByTestId('market-tab-theme').click()
            const card = page.locator('[data-market-package="' + pkg + '"]')
            await card.getByRole('button', { name: '安装', exact: true }).click()
            await expect(card.getByRole('button', { name: '卸载' })).toBeVisible()
            await page.getByTestId('market-tab-installed').click()
            await page
              .locator('[data-market-installed="' + pkg + '"]')
              .getByRole('button', { name: '应用' })
              .click()
            await expect(page.locator('html')).toHaveAttribute('data-visual-skin', style)
            await expect.poll(() => page.evaluate(() => window.probe.ctx.state)).toBe('closed')
          } else {
            await page.getByTestId('settings-section-mascot').click()
            await page.locator('[data-mascot-option="none"]').click()
            await expect(page.locator('html')).not.toHaveAttribute('data-visual-skin', /.+/)
          }
          await workspace()
        }
        const switchFlowMs = i ? performance.now() - t : null
        await page
          .getByTestId('session-row-' + longId)
          .locator('button[title].text-left')
          .click()
        await expect(page.getByTestId('chat-scroller')).toContainText('第 150 轮')
        await metrics()
        const idleFrames = await page.evaluate(async () => {
          let draws = 0,
            frames = 0
          const canvas = document.querySelector('.theme-scene canvas')
          const original = CanvasRenderingContext2D.prototype.clearRect
          CanvasRenderingContext2D.prototype.clearRect = function (...args) {
            if (this.canvas === canvas) draws++
            original.apply(this, args)
          }
          const start = performance.now()
          while (performance.now() - start < 5000) {
            await new Promise(requestAnimationFrame)
            frames++
          }
          const seconds = (performance.now() - start) / 1000
          CanvasRenderingContext2D.prototype.clearRect = original
          return { seconds, frames, draws, canvasFps: draws / seconds, pageFps: frames / seconds }
        })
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
        if (i === 0) {
          await capture(page, 'streaming')
          const recorded = await page.evaluate(() => {
            window.probe.recorder.stop()
            return window.probe.recording
          })
          expect(await page.evaluate(() => window.probe.starts.length)).toBe(3)
          fs.writeFileSync(file('continuous.webm'), Buffer.from(recorded, 'base64'))
        }
        provider.finishResponse()
        await expect(
          page.getByTestId('chat-composer').getByRole('button', { name: /终止|Abort/, exact: true })
        ).toHaveCount(0)
        samples[style] = { switchFlowMs, idleFrames, idle, scroll, active, firstReplyMs }
        fs.writeFileSync(
          path.join(output, 'performance.json'),
          JSON.stringify({ startupMetrics, installFlowMs, messages: 300, samples }, null, 2)
        )
      }
    } finally {
      provider.provider.closeAllConnections()
      await new Promise<void>((resolve) => provider.provider.close(() => resolve()))
    }
  })
