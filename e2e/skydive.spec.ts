import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { defaults } from '../src/shared/skydive'
import { IPC_EVENT } from '../src/shared/ipc/channels'
import { test, expect } from './fixtures'
import { openStreamingProvider } from './streaming-provider'

test('SkyDive opens one idle capsule, isolates the workspace and releases its window', async ({
  page,
  electronApp
}, info) => {
  await page.locator('a[href="#/workspace"]').click()
  await expect(page).toHaveURL(/#\/workspace/)
  const button = page.getByTestId('skydive-trigger').filter({ visible: true })
  await expect(button).toBeEnabled()
  const route = page.url()
  const stats = () =>
    electronApp.evaluate(({ app, BrowserWindow }) => ({
      count: BrowserWindow.getAllWindows().filter((w) =>
        w.webContents.getURL().includes('skydive.html')
      ).length,
      main: app
        .getAppMetrics()
        .filter((p) => p.type === 'Browser')
        .map((p) => ({ cpu: p.cpu.percentCPUUsage, rss: p.memory.workingSetSize }))
    }))
  const toggle = page.getByTestId('workspace-sidebar-toggle')
  const sidebar = page.getByTestId('workspace-sidebar')
  await expect(sidebar).toBeVisible()
  await expect(sidebar.getByTestId('skydive-trigger')).toBeVisible()
  const sidebarWidth = (await sidebar.boundingBox())!.width
  await toggle.click()
  await expect(sidebar).toBeHidden()
  await expect(page.locator('.app-navigation-rail').getByTestId('skydive-trigger')).toBeVisible()
  await toggle.click()
  await expect(sidebar).toBeVisible()
  await expect(button).toHaveCount(1)
  // Exercise native window lifecycle without touching any desktop contents.
  const sample = async () => {
    await stats()
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 0
          const frame = () => {
            if (++frames === 60) resolve()
            else requestAnimationFrame(frame)
          }
          requestAnimationFrame(frame)
        })
    )
    return stats()
  }
  const first = await sample()
  expect(first.count).toBe(0)
  await button.screenshot({ path: info.outputPath('button.png') })
  const opened = electronApp.waitForEvent('window')
  await button.click()
  await expect(button).toHaveAttribute('data-phase', 'open')
  const bar = await opened
  const capsule = bar.getByTestId('sky-capsule')
  await expect(capsule).toBeVisible()
  await expect(button).toHaveAttribute('data-phase', 'open')
  await bar.screenshot({ path: info.outputPath('capsule.png') })
  expect(
    await bar.evaluate(() => ['require', 'process', 'Buffer'].filter((key) => key in window))
  ).toEqual([])
  const openedStats = await stats()
  expect(openedStats.count).toBe(1)
  expect((await sidebar.boundingBox())!.width).toBe(sidebarWidth)
  expect(await bar.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([242, 36])
  expect(
    await bar.evaluate(
      () => navigator.mediaDevices && document.querySelectorAll('audio,video').length
    )
  ).toBe(0)
  expect(await bar.evaluate(() => Object.keys(window.piSwitch!))).toEqual(['agentSettings'])
  expect(
    await bar.evaluate(() =>
      window.piSwitch?.agentSettings.voice.get().then((v) => typeof v.enabled)
    )
  ).toBe('boolean')
  const rejected = await bar.evaluate(async () => {
    const api = (window as unknown as { skyBar: import('../src/shared/skydive').BarAPI }).skyBar
    return api.request({ op: 'requestShell' } as never).then(
      () => false,
      () => true
    )
  })
  expect(rejected).toBe(true)
  await capsule.locator('.title').click()
  await expect(bar.locator('.composer')).toBeVisible()
  await bar.screenshot({ path: info.outputPath('panel.png') })
  const input = bar.locator('textarea')
  const draft = '### SkyDive\n\n- **Markdown**\n- `const x = 1`'
  await input.fill(draft)
  await bar.getByTestId('sky-preview-toggle').click()
  const preview = bar.getByTestId('sky-draft-preview')
  await expect(preview.locator('h3')).toHaveText('SkyDive')
  await expect(preview.locator('strong')).toHaveText('Markdown')
  await expect(preview.locator('code')).toHaveText('const x = 1')
  await bar.screenshot({ path: info.outputPath('preview.png') })
  await bar.getByTestId('sky-preview-toggle').click()
  await expect(input).toHaveValue(draft)
  await bar.locator('section .row').first().locator('button').nth(1).click()
  await expect(button).toHaveAttribute('data-phase', 'paused')
  await bar.locator('section .row').first().locator('button').nth(1).click()
  await expect(button).toHaveAttribute('data-phase', 'open')
  expect(page.url()).toBe(route)
  const closed = bar.waitForEvent('close')
  await button.click()
  await closed
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  const last = await sample()
  expect(last.count).toBe(0)
  await writeFile(info.outputPath('metrics.json'), JSON.stringify({ first, openedStats, last }))
})

test('SkyDive explains disabled controls and routes permission checks through the isolated bar', async ({
  page,
  electronApp
}, info) => {
  await page.locator('a[href="#/workspace"]').click()
  const opened = electronApp.waitForEvent('window')
  await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
  const bar = await opened
  await bar.getByTestId('sky-capsule').locator('.title').click()
  await expect(bar.locator('.composer')).toBeVisible()
  // Simulate macOS on every host. Do not request TCC access or enumerate real windows.
  await electronApp.evaluate(
    ({ BrowserWindow }, { prefs, channel }) => {
      const web = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes('skydive.html')
      )!.webContents
      web.send(channel, { op: 'style', language: 'zh-CN', zoom: 1, tokens: {} })
      web.send(channel, {
        op: 'panel',
        panel: {
          prefs,
          phase: 'open',
          models: [],
          sources: [],
          source: 'display:1',
          mode: 'observe',
          coding: false,
          paused: false,
          control: false,
          controlBlock: 'accessibility',
          privacyApp: 'Electron',
          mic: 'unknown',
          screen: 'granted',
          audit: [],
          chat: []
        } satisfies import('../src/shared/skydive').Panel
      })
    },
    { prefs: defaults, channel: IPC_EVENT.skyPanel }
  )
  const guide = bar.getByTestId('sky-access-guide')
  await expect(guide).toContainText('系统设置 → 隐私与安全性 → 辅助功能')
  await expect(guide).toContainText('Electron')
  await expect(bar.locator('option:disabled')).toHaveCount(2)
  await expect(guide.getByRole('button', { name: '打开系统设置' })).toBeVisible()
  expect(await guide.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  await bar.screenshot({ path: info.outputPath('permissions.png') })
  await guide.getByRole('button', { name: '重新检测' }).click()
  await expect(guide).toHaveCount(0)
  await bar.locator('header button').last().click()
})

test('SkyDive answers a prompt about a shared window using a local vision model', async ({
  page,
  electronApp,
  piAgentDir
}) => {
  const { provider, requests, finishResponse } = await openStreamingProvider(piAgentDir)
  try {
    await electronApp.evaluate(({ desktopCapturer, nativeImage, systemPreferences }) => {
      // Never enumerate windows or send a real screenshot to the fixture.
      const thumbnail = nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 255), {
        width: 64,
        height: 64
      })
      Object.defineProperty(desktopCapturer, 'getSources', {
        value: async () => [{ id: 'window:123:0', name: 'Mock window', thumbnail }]
      })
      Object.defineProperty(systemPreferences, 'getMediaAccessStatus', { value: () => 'granted' })
    })
    await page.locator('a[href="#/workspace"]').click()
    const opened = electronApp.waitForEvent('window')
    await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
    const bar = await opened
    await bar.getByTestId('sky-capsule').locator('.title').click()
    const model = bar.locator('select').first()
    await model.focus()
    await model.selectOption('fixture/fixture')
    await bar.getByRole('button', { name: /共享屏幕|Share screen/ }).click()
    await bar.locator('.picker select').selectOption('window:123:0')
    await bar.locator('.picker .primary').click()
    await expect(bar.locator('.scroll > img')).toBeVisible()
    const input = bar.locator('.composer textarea')
    const sent = once(provider, 'request')
    await input.fill('你能干什么')
    await input.press('Enter')
    await expect(bar.locator('.bubble.user')).toHaveText('你能干什么')
    await sent
    await expect.poll(() => requests.length).toBe(1)
    finishResponse()
    await expect(bar.locator('.bubble.assistant')).toContainText('Local reply')
    await expect(bar.getByRole('alert')).toHaveCount(0)
    expect(JSON.stringify(requests[0].messages)).toContain('data:image/jpeg;base64,')
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})
