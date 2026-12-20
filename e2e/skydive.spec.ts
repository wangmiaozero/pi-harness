import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { capsule as capsuleSize, defaults } from '../src/shared/skydive'
import { IPC_EVENT } from '../src/shared/ipc/channels'
import { test, expect } from './fixtures'
import { openStreamingProvider } from './streaming-provider'

test('SkyDive opens one idle capsule, isolates the workspace and releases its window', async ({
  page,
  electronApp
}, info) => {
  await page.locator('a[href="#/workspace"]').click()
  await expect(page).toHaveURL(/#\/workspace/)
  const rail = page.getByTestId('app-navigation-rail')
  const button = rail.getByTestId('skydive-trigger')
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
  await expect(page.getByTestId('skydive-trigger')).toHaveCount(1)
  await expect(button).toBeVisible()
  const homePosition = await button.boundingBox()
  expect(homePosition!.y).toBeLessThan(
    (await rail.getByTestId('navigation-settings').boundingBox())!.y
  )
  const sidebarWidth = (await sidebar.boundingBox())!.width
  await toggle.click()
  await expect(sidebar).toBeHidden()
  await expect(button).toBeVisible()
  expect(await button.boundingBox()).toEqual(homePosition)
  await toggle.click()
  await expect(sidebar).toBeVisible()
  await expect(page.getByTestId('skydive-trigger')).toHaveCount(1)
  expect(await button.boundingBox()).toEqual(homePosition)
  await rail.screenshot({ path: info.outputPath('home-rail.png') })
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
  expect(await bar.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([
    capsuleSize.width,
    capsuleSize.height
  ])
  expect(await capsule.evaluate((el) => [el.offsetWidth, el.offsetHeight])).toEqual([242, 36])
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
  const picker = bar.locator('.model-picker')
  const chevron = picker.locator('svg')
  await expect(chevron).toHaveCSS('pointer-events', 'none')
  await expect(picker.locator('select')).toHaveCSS('padding-inline-start', '8px')
  const box = (await picker.boundingBox())!
  const arrow = (await chevron.boundingBox())!
  expect(box.x + box.width - arrow.x - arrow.width).toBeCloseTo(9, 0)
  expect(arrow.y + arrow.height / 2).toBeCloseTo(box.y + box.height / 2, 0)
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
  await expect(bar.locator('option:disabled')).toHaveCount(1)
  await expect(guide.getByRole('button', { name: '打开系统设置' })).toBeVisible()
  expect(await guide.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  await expect(bar.locator('.policy input[type="checkbox"]')).toBeVisible()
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
      // Exercise the display control picker on macOS without requesting accessibility access.
      if (process.platform === 'darwin') {
        Object.defineProperty(systemPreferences, 'isTrustedAccessibilityClient', {
          value: () => true
        })
      }
    })
    await page.locator('a[href="#/workspace"]').click()
    const opened = electronApp.waitForEvent('window')
    await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
    const bar = await opened
    await bar.getByTestId('sky-capsule').locator('.title').click()
    const model = bar.getByRole('combobox', { name: /^(模型|Model)$/ })
    await model.focus()
    await model.selectOption('fixture/fixture')
    const share = /^(共享屏幕|Share screen)$/
    await bar.getByRole('button', { name: share }).click()
    const picker = bar.locator('.picker')
    if (process.platform === 'darwin') await expect(picker.getByRole('combobox')).toHaveCount(2)
    const source = picker.getByRole('combobox', { name: share })
    await source.selectOption('window:123:0')
    await expect(source).toHaveValue('window:123:0')
    await picker.getByRole('button', { name: share }).click()
    await expect(bar.locator('.scroll > img')).toBeVisible()
    const input = bar.locator('.composer textarea')
    const native = await electronApp.browserWindow(bar)
    const sent = once(provider, 'request')
    await input.fill('你能干什么')
    await input.press('Enter')
    await expect(bar.locator('.bubble.user')).toHaveText('你能干什么')
    await sent
    // Inspecting the shared window hands the keyboard back to the target.
    if (process.platform === 'darwin') {
      expect(
        await native.evaluate((win) => ({
          top: win.isAlwaysOnTop(),
          visible: win.isVisible(),
          focused: win.isFocused()
        }))
      ).toEqual({ top: true, visible: true, focused: false })
    }
    await expect.poll(() => requests.length).toBe(1)
    finishResponse()
    await expect(bar.locator('.bubble.assistant')).toContainText('Local reply')
    await expect(bar.getByRole('alert')).toHaveCount(0)
    if (process.platform === 'darwin') {
      expect(await native.evaluate((win) => win.isAlwaysOnTop() && !win.isFocused())).toBe(true)
    }
    expect(JSON.stringify(requests[0].messages)).toContain('data:image/jpeg;base64,')
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})

test('SkyDive opens apps and searches with the selected approval level without sharing', async ({
  electronApp,
  page
}, info) => {
  // Observe the OS boundary without launching a real app, capturing a frame or sending a query.
  const calls = await electronApp.evaluateHandle(({ shell, desktopCapturer }) => {
    const calls: string[] = []
    Object.defineProperty(shell, 'openExternal', {
      value: async (url: string) => {
        calls.push(url)
      }
    })
    Object.defineProperty(desktopCapturer, 'getSources', {
      value: async () => {
        calls.push('capture')
        return []
      }
    })
    if (process.platform === 'darwin') {
      const child = process.getBuiltinModule('child_process')!
      const original = child.execFile
      Object.defineProperty(child, 'execFile', {
        value: (file: string, ...args: unknown[]) => {
          if (file !== '/usr/bin/open') return Reflect.apply(original, child, [file, ...args])
          calls.push(JSON.stringify(args[0]))
          const done = args.at(-1) as (error: null) => void
          done(null)
        }
      })
    }
    return calls
  })
  await page.locator('a[href="#/workspace"]').click()
  const opened = electronApp.waitForEvent('window')
  await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
  const bar = await opened
  await bar.getByTestId('sky-capsule').locator('.title').click()
  const input = bar.locator('.composer textarea')
  const dialog = bar.getByTestId('sky-approval')
  const access = bar.getByTestId('sky-access').getByRole('button')
  const list = bar.getByRole('listbox')
  const send = async (message: string) => {
    await input.fill(message)
    await input.press('Enter')
  }
  const native = await electronApp.browserWindow(bar)
  await native.evaluate((win, channel) => {
    win.webContents.send(channel, { op: 'style', language: 'zh-CN', zoom: 1, tokens: {} })
  }, IPC_EVENT.skyPanel)
  await expect(access).toHaveText('完全访问')
  if (process.platform === 'darwin') {
    await send('打开我本地电脑qq')
    await expect(bar.locator('.bubble.local')).toContainText('QQ')
  }
  await send('打开浏览器,搜索b站')
  await expect(bar.locator('.bubble.local').last()).toContainText('b站')
  await expect(dialog).toHaveCount(0)
  if (process.platform === 'darwin') {
    expect(await native.evaluate((win) => win.isAlwaysOnTop() && win.isVisible())).toBe(true)
  }
  const initial = [
    ...(process.platform === 'darwin' ? ['["-a","QQ"]'] : []),
    'https://www.google.com/search?q=b%E7%AB%99'
  ]
  expect(await calls.jsonValue()).toEqual(initial)
  await access.click()
  await expect(list.getByRole('option')).toHaveCount(3)
  await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName('完全访问权限')
  const menuTheme = () => {
    const root = getComputedStyle(document.documentElement)
    return ['--bg-surface-raised', '--text-tertiary', '--permission-warning'].map((token) =>
      root.getPropertyValue(token).trim()
    )
  }
  expect(await bar.evaluate(menuTheme)).toEqual(await page.evaluate(menuTheme))
  await bar.screenshot({ path: info.outputPath('access-menu.png') })
  await list.getByRole('button', { name: '了解更多' }).click()
  await expect(list).toContainText('系统权限')
  await bar.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await access.click()
  await list.getByRole('option', { name: '帮我批准' }).click()
  await expect(access).toHaveText('帮我批准')
  if (process.platform === 'darwin') {
    await send('打开浏览器')
    await expect(bar.locator('.bubble.local').last()).toContainText('Safari')
  }
  await send('打开浏览器,搜索b站')
  await expect(dialog.locator('pre')).toContainText('www.google.com · b站')
  await dialog.locator('button').first().click()
  await expect(dialog).toHaveCount(0)
  await access.click()
  await list.getByRole('option', { name: '请求批准' }).click()
  await expect(access).toHaveText('请求批准')
  await send('打开我本地电脑qq')
  await expect(dialog.locator('pre')).toHaveText(/^qq$/i)
  await bar.screenshot({ path: info.outputPath('local-approval.png') })
  await dialog.locator('button').first().click()
  await expect(dialog).toHaveCount(0)
  await send('打开浏览器,搜索b站')
  await expect(dialog).toBeVisible()
  await dialog.locator('.primary').click()
  await expect(bar.locator('.bubble.local').last()).toContainText('b站')
  await expect(bar.getByRole('alert')).toHaveCount(0)
  await expect(bar.locator('.scroll > img')).toHaveCount(0)
  expect(await calls.jsonValue()).toEqual([
    ...initial,
    ...(process.platform === 'darwin' ? ['["-a","Safari"]'] : []),
    'https://www.google.com/search?q=b%E7%AB%99'
  ])
  await bar.screenshot({ path: info.outputPath('local-results.png') })
  const closed = bar.waitForEvent('close')
  await bar.locator('header button').last().click()
  await closed
  const reopened = electronApp.waitForEvent('window')
  await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
  const next = await reopened
  await next.getByTestId('sky-capsule').locator('.title').click()
  await expect(next.getByTestId('sky-access')).toContainText(/请求批准|Request approval|Ask/i)
})

test('SkyDive sends directly from glass and keeps dismissible replies above the desktop', async ({
  page,
  electronApp,
  piAgentDir
}, info) => {
  const text =
    '我可以帮你：\n搜索网页和资料\n整理文件、写作和编辑\n分析代码、排查问题\n操作应用，也能在屏幕上标注\n\n想试试什么？'
  const { provider, requests, finishResponse } = await openStreamingProvider(piAgentDir, [
    'Hi!',
    text,
    '长回复\n'.repeat(45) + '最后一行'
  ])
  try {
    await page.locator('a[href="#/workspace"]').click()
    const opened = electronApp.waitForEvent('window')
    await page.getByTestId('skydive-trigger').filter({ visible: true }).click()
    const bar = await opened
    const native = await electronApp.browserWindow(bar)
    const through = await native.evaluateHandle((win) => {
      const calls: boolean[] = []
      const set = win.setIgnoreMouseEvents.bind(win)
      win.setIgnoreMouseEvents = (value, options) => {
        calls.push(value)
        set(value, options)
      }
      return calls
    })
    const input = bar.getByTestId('sky-capsule').locator('input')
    await expect(input).toBeVisible()
    const output = bar.getByTestId('sky-output')
    const send = async (value: string) => {
      const expected = requests.length + 1
      const waiting = once(provider, 'request')
      await input.fill(value)
      await input.press('Enter')
      await expect(bar.locator('.activity svg')).toBeVisible()
      await expect(bar.locator('button.halt')).toBeVisible()
      await waiting
      // The HTTP request event precedes body parsing and response setup.
      await expect.poll(() => requests.length).toBe(expected)
    }
    await send('Hello')
    await bar.screenshot({ path: info.outputPath('glass-working.png') })
    finishResponse()
    await expect(output).toHaveText('Hi!')
    await expect(bar.locator('.activity svg')).toHaveCount(0)
    await send('你能帮我做什么？')
    await expect(output).toHaveCount(1)
    finishResponse()
    await expect(output).toHaveCount(2)
    await expect(output.last().locator('p')).toHaveCount(2)
    await expect(output.last()).toContainText('想试试什么？')
    await expect(bar.locator('.composer')).toHaveCount(0)
    await expect(bar.locator('.activity svg')).toHaveCount(0)
    await expect
      .poll(() =>
        bar.evaluate(
          () =>
            document.querySelector('.floating')!.getBoundingClientRect().bottom <= innerHeight + 1
        )
      )
      .toBe(true)
    await bar.mouse.move(4, 64)
    if (process.platform !== 'linux') {
      await expect.poll(async () => (await through.jsonValue()).at(-1)).toBe(true)
    }
    await bar.screenshot({ path: info.outputPath('glass-replies.png') })
    await output.first().locator('.dismiss').click()
    if (process.platform !== 'linux') {
      await expect.poll(async () => (await through.jsonValue()).includes(false)).toBe(true)
    }
    await expect(output).toHaveCount(1)
    await expect(output).toContainText('想试试什么？')
    await output.locator('.dismiss').click()
    await expect(output).toHaveCount(0)
    await expect.poll(() => bar.evaluate(() => innerHeight)).toBe(capsuleSize.height)
    await send('show more')
    finishResponse()
    await expect(output).toContainText('最后一行')
    const words = output.locator('.words')
    expect(await words.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await words.hover()
    await bar.mouse.wheel(0, 220)
    await expect.poll(() => words.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await output.locator('.dismiss').click()
    await expect(output).toHaveCount(0)
    if (process.platform === 'darwin')
      expect(await native.evaluate((win) => win.isAlwaysOnTop())).toBe(true)
    await bar.getByTestId('sky-capsule').locator('.title').click()
    await expect(bar.locator('.bubble.assistant')).toHaveCount(3)
    await expect(bar.locator('.bubble.assistant').first()).toHaveText('Hi!')
  } finally {
    provider.closeAllConnections()
    provider.close()
  }
})
