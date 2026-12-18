import fs from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
import { selectChristmasFromSettings } from './navigation'
import { IPC_EVENT } from '../src/shared/ipc/channels'
import type { AssistantMessage } from '../src/shared/types/workspace'

const sessionId = '01a0ddce-5d0b-75b1-bb98-role-layout'
const codeSample = '<section>\n  <p>A & B</p>\n</section>'
const historyMath = String.raw`行内公式 $x^2$。

\[\frac{3}{4}\]`

const test = base.extend({
  piAgentDir: async ({ testUserData, workspaceRoot }, use) => {
    const root = path.resolve(import.meta.dirname, '..')
    const piAgentDir = path.join(testUserData, 'mock-pi-role-layout')
    fs.cpSync(path.join(root, 'fixtures', 'mock-pi'), piAgentDir, { recursive: true })
    fs.writeFileSync(
      path.join(testUserData, 'settings.json'),
      JSON.stringify({ theme: 'light', language: 'zh-CN' })
    )
    seedSession(piAgentDir, workspaceRoot)
    await use(piAgentDir)
  }
})

test('places user messages on the right and visually separates agent output', async ({
  page,
  electronApp,
  workspaceRoot
}, testInfo) => {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(
    async ({ root, selectedSessionId }) => {
      await window.piSwitch.workspace.allowRoot(root)
      localStorage.setItem(
        'pi-harness.workspace.v1',
        JSON.stringify({
          projectKey: null,
          pickedCwd: null,
          projectRoots: [],
          tabs: [
            {
              id: `chat:${selectedSessionId}`,
              kind: 'chat',
              title: 'Message roles',
              sessionId: selectedSessionId,
              closable: false
            }
          ],
          activeTabId: `chat:${selectedSessionId}`
        })
      )
    },
    { root: workspaceRoot, selectedSessionId: sessionId }
  )

  await page.locator('a[href="#/workspace"]').click()
  const user = page.locator('[data-message-role="user"]').first()
  const assistant = page.locator('[data-message-role="assistant"]').first()
  const toolResult = page.getByTestId('message-activity').first()
  await expect(user).toBeVisible()
  await expect(assistant).toBeVisible()
  const composer = page.getByTestId('chat-composer')
  const hint = composer.locator('.command-console-hint')
  const tokens = hint.getByTestId('chat-status-tokens')
  await expect(tokens.locator('span')).toHaveText(['7k', '2k'])
  await expect(hint).not.toContainText(/openai-compatible|gpt-4o/i)
  await expect(composer.getByTestId('workspace-model-select')).toContainText(/GPT-4o/i)
  await expect(page.getByTestId('chat-status-hud')).toHaveCount(0)
  const shortcuts = (await hint.locator('p').boundingBox())!
  const details = (await tokens.boundingBox())!
  const input = (await composer.locator('.command-console-input').boundingBox())!
  expect(shortcuts.x + shortcuts.width).toBeLessThan(details.x)
  expect(details.y + details.height / 2).toBeCloseTo(shortcuts.y + shortcuts.height / 2, 0)
  expect(details.x + details.width).toBeCloseTo(input.x + input.width - 8, 0)
  await expect(toolResult).toBeHidden()
  await assistant.getByTestId('assistant-turn-duration').click()
  await expect(toolResult).toBeVisible()
  await expect(page.locator('[data-message-role="assistant"]')).toHaveCount(1)
  await expect(page.locator('.message-hud')).toHaveCount(2)
  await expect(user.locator('.message-role-badge')).toHaveText('我')
  await expect(assistant.locator('.message-role-badge')).toHaveText('助手')
  await expect(assistant.locator('math msup')).toBeVisible()
  await expect(assistant.locator('math[display="block"] mfrac')).toBeVisible()

  // The band centers the transcript; user bubbles shrink-wrap and hug the
  // trailing edge while assistant/tool rows span the full band.
  const [userBox, assistantBox, toolResultBox, userBodyBox] = await Promise.all([
    user.boundingBox(),
    assistant.boundingBox(),
    toolResult.boundingBox(),
    user.locator('.user-message-body').boundingBox()
  ])
  expect(userBox!.x).toBeCloseTo(assistantBox!.x, 0)
  expect(userBox!.width).toBeCloseTo(assistantBox!.width, 0)
  expect(toolResultBox!.x).toBeGreaterThanOrEqual(assistantBox!.x)
  expect(toolResultBox!.x + toolResultBox!.width).toBeLessThanOrEqual(
    assistantBox!.x + assistantBox!.width
  )
  expect(userBodyBox!.x + userBodyBox!.width).toBeCloseTo(assistantBox!.x + assistantBox!.width, 0)
  expect(userBodyBox!.width).toBeLessThan(assistantBox!.width)

  const bandBox = await page.evaluate(() => {
    const band = document.querySelector<HTMLElement>('[data-chat-band]')
    if (!band) throw new Error('Chat band not found')
    const style = getComputedStyle(band)
    return {
      width: band.getBoundingClientRect().width,
      preferredWidth: style.getPropertyValue('--chat-content-max-width').trim()
    }
  })
  expect(bandBox.width).toBeLessThanOrEqual(761)
  expect(bandBox.preferredWidth).toBe('760px')

  const colors = await page.evaluate(() => {
    const userBody = document.querySelector<HTMLElement>('.user-message-body')
    const assistantBody = document.querySelector<HTMLElement>('.assistant-message-body')
    if (!userBody || !assistantBody) throw new Error('Message bodies not found')
    const userStyle = getComputedStyle(userBody)
    const assistantStyle = getComputedStyle(assistantBody)
    return {
      userBackground: userStyle.backgroundColor,
      userTrailingCorner: userStyle.borderBottomRightRadius,
      userLeadingCorner: userStyle.borderBottomLeftRadius,
      assistantBackground: assistantStyle.backgroundColor,
      assistantTrailingCorner: assistantStyle.borderBottomRightRadius,
      assistantLeadingCorner: assistantStyle.borderBottomLeftRadius
    }
  })
  expect(colors.userBackground).not.toBe(colors.assistantBackground)
  // Borderless bubbles distinguish roles through their fill and opposing tails.
  expect(parseFloat(colors.userTrailingCorner)).toBeLessThan(parseFloat(colors.userLeadingCorner))
  expect(parseFloat(colors.assistantLeadingCorner)).toBeLessThan(
    parseFloat(colors.assistantTrailingCorner)
  )

  const qaDir = process.env.PI_HARNESS_DESIGN_QA_DIR ?? testInfo.outputDir
  fs.mkdirSync(qaDir, { recursive: true })
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await page.screenshot({ path: path.join(qaDir, 'chat-message-role-layout.png') })

  await electronApp.evaluate(({ clipboard }) => {
    clipboard.writeText = (text: string) => {
      Reflect.set(globalThis, 'copiedMessageCode', text)
    }
  })
  const block = assistant.locator('.chat-code-block')
  await expect(block.getByTestId('toggle-message-code')).toHaveCount(0)
  const copyCode = block.getByRole('button', { name: '复制代码', exact: true })
  await expect(copyCode).toBeVisible()
  const blockBox = (await block.boundingBox())!
  const buttonBox = (await copyCode.boundingBox())!
  expect(buttonBox.x).toBeGreaterThan(blockBox.x + blockBox.width / 2)
  expect(buttonBox.y).toBeGreaterThan(blockBox.y + blockBox.height / 2)
  expect(buttonBox.x + buttonBox.width).toBeLessThan(blockBox.x + blockBox.width)
  expect(buttonBox.y + buttonBox.height).toBeLessThan(blockBox.y + blockBox.height)
  await copyCode.click()
  await expect(copyCode).toHaveAttribute('title', '已复制到剪贴板')
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'copiedMessageCode')))
    .toBe(codeSample)

  await page.locator('a[href="#/settings"]').click()
  const userNameInput = page.getByTestId('user-name-input')
  const assistantNameInput = page.getByTestId('assistant-name-input')
  await expect(userNameInput).toHaveValue('我')
  await expect(assistantNameInput).toHaveValue('助手')
  await userNameInput.fill('阿明')
  await assistantNameInput.fill('小策')
  await assistantNameInput.blur()
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.piSwitch.settings
          .get()
          .then(({ userName, assistantName }) => ({ userName, assistantName }))
      )
    )
    .toEqual({ userName: '阿明', assistantName: '小策' })
  await page.screenshot({ path: path.join(qaDir, 'chat-name-settings.png') })

  await page.locator('a[href="#/workspace"]').click()
  await expect(page.locator('[data-message-role="user"] .message-role-badge').first()).toHaveText(
    '阿明'
  )
  await expect(
    page.locator('[data-message-role="assistant"] .message-role-badge').first()
  ).toHaveText('小策')
  await page.screenshot({ path: path.join(qaDir, 'chat-message-custom-names.png') })

  expect(pageErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test.describe('Christmas skin', () => {
  test.use({ christmasTheme: true })

  test('layers Christmas lights over the header and keeps snow clear of chat text', async ({
    page,
    workspaceRoot
  }, testInfo) => {
    await selectChristmasFromSettings(page)

    await openHistory(page, workspaceRoot)
    const effects = page.getByTestId('christmas-snow-panel-toggle')
    const panel = page.getByTestId('christmas-snow-panel-card')
    await effects.click()
    const autoPlow = panel.getByRole('switch', { name: '自动铲雪车', exact: true })
    await autoPlow.click()
    await expect(autoPlow).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()

    const bubble = page.getByTestId('assistant-turn').locator('.assistant-message-body').last()
    const paragraph = bubble.locator('p').first()
    const code = bubble.locator('.chat-code-block > pre')
    const userBubble = page.locator('[data-message-role="user"] [data-snow-surface]')
    await expect(paragraph).toBeVisible()
    await expect(paragraph).toHaveText(/^已将用户消息放到右侧/)
    await expect(code).toBeVisible()

    for (const [width, height] of [
      [1440, 900],
      [1024, 662]
    ]) {
      await page.setViewportSize({ width, height })
      await paragraph.scrollIntoViewIfNeeded()
      // A resize can move the transcript between separate Playwright geometry reads.
      const insets = await bubble.evaluate((element) => {
        const paragraph = element.querySelector('p')
        const code = element.querySelector('.chat-code-block > pre')
        if (!paragraph || !code) throw new Error('Expected the assistant paragraph and code block')
        const body = element.getBoundingClientRect()
        const text = paragraph.getBoundingClientRect()
        const block = code.getBoundingClientRect()
        return {
          textLeft: text.left - body.left,
          textTop: text.top - body.top,
          codeLeft: block.left - body.left,
          codeRight: body.right - block.right,
          codeBottom: body.bottom - block.bottom
        }
      })
      expect(insets.textLeft).toBeGreaterThanOrEqual(16)
      expect(insets.textTop).toBeGreaterThanOrEqual(12)
      expect(insets.codeLeft).toBeGreaterThanOrEqual(16)
      expect(insets.codeRight).toBeGreaterThanOrEqual(16)
      expect(insets.codeBottom).toBeGreaterThanOrEqual(12)

      await userBubble.scrollIntoViewIfNeeded()
      await expect
        .poll(() => christmasDecorations(page))
        .toMatchObject({
          headerLights: true,
          headerLightsFlushWithContent: true,
          composerLights: true,
          groundSnow: true,
          composerSnow: true,
          composerAtBottom: true,
          transcriptClearance: 40,
          tokensInHint: true,
          covered: []
        })
    }

    await effects.click()
    await panel.getByTestId('christmas-action-burst').click()
    await page.keyboard.press('Escape')
    await expect.poll(() => christmasDecorations(page)).toMatchObject({
      groundSnowCenter: true,
      composerSnowSettled: true,
      composerAtBottom: true,
      transcriptClearance: 40,
      covered: []
    })
    await page.screenshot({ path: testInfo.outputPath('christmas-lower-snow.png') })

    await effects.click()
    const plow = panel.getByTestId('christmas-action-plow')
    await expect(plow).toBeVisible()
    await christmasDecorations(page, true)
    await plow.click()
    await page.keyboard.press('Escape')
    await expect.poll(() => christmasDecorations(page)).toMatchObject({
      groundPlow: true,
      composerPlow: true,
      covered: []
    })
    await page.screenshot({ path: testInfo.outputPath('christmas-workspace-plows.png') })

    const sidebar = page.getByTestId('workspace-sidebar')
    const sessionRows = sidebar.getByTestId(/^session-row-/)
    const sessionCount = await sessionRows.count()
    await sidebar.getByTestId('workspace-new-session').click()
    await expect(sessionRows).toHaveCount(sessionCount + 1)
  })
})

test('renders chat formulas as their closing delimiters stream in', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  await openHistory(page, workspaceRoot)
  const chat = page.getByTestId('chat-scroller')

  const prefix = '正在计算 $2+2=4'
  const delta = '$\n\n$$\n\\frac{1}{2}\n$$'
  const reply: AssistantMessage = {
    role: 'assistant',
    model: 'test',
    provider: 'test',
    content: [{ type: 'text', text: prefix }]
  }
  await emitAgentEvent(electronApp, {
    type: 'message_end',
    message: { role: 'user', content: '请计算。' }
  })
  await emitAgentEvent(electronApp, { type: 'agent_start' })
  await emitAgentEvent(electronApp, { type: 'message_start', message: reply })
  const live = chat.getByTestId('assistant-turn').last()
  await expect(live).toContainText(prefix)
  await expect(live.locator('math')).toHaveCount(0)

  await emitAgentEvent(electronApp, {
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta }
  })
  await expect(live.locator('math annotation').first()).toHaveText('2+2=4')
  await expect(live.locator('math[display="block"] mfrac')).toBeVisible()
  await expect(live.locator('math')).toHaveCount(2)
  await expect(live.getByTestId('assistant-loading')).toBeVisible()
})

test('renders Mermaid diagrams and data charts after a reply finishes', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  await openHistory(page, workspaceRoot)
  const source = [
    '```mermaid\nflowchart LR\n  A[Start] --> B[Finish]\n```',
    '```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n```',
    '```mermaid\nxychart\n  title 销量\n  x-axis ["一月", "二月", "三月"]\n  bar [12, 16, 15]\n  line [10, 14, 18]\n```',
    '```mermaid\n%% Completion times\nxychart-beta horizontal\n  line [3, 2, 1]\n```',
    '```mermaid\nflowchart LR\n  ???\n```',
    '```mermaid\nxychart\n  bar [1, invalid]\n```'
  ].join('\n\n')
  const reply: AssistantMessage = {
    role: 'assistant',
    model: 'test',
    provider: 'test',
    content: [{ type: 'text', text: source }],
    stopReason: 'stop'
  }
  await emitAgentEvent(electronApp, {
    type: 'message_end',
    message: { role: 'user', content: '请画出流程和时序图。' }
  })
  await emitAgentEvent(electronApp, { type: 'agent_start' })
  await emitAgentEvent(electronApp, { type: 'message_start', message: reply })

  const turn = page.getByTestId('chat-scroller').getByTestId('assistant-turn').last()
  const diagrams = turn.getByTestId('chat-mermaid-diagram')
  await expect(turn.locator('pre')).toHaveCount(6)
  await expect(diagrams).toHaveCount(0)

  await emitAgentEvent(electronApp, { type: 'message_end', message: reply })
  await expect(diagrams).toHaveCount(4)
  await diagrams.evaluateAll((images) =>
    Promise.all(images.map((image) => (image as HTMLImageElement).decode()))
  )
  const charts = await diagrams.evaluateAll((images) =>
    images.slice(2).map((image) => {
      const svg = decodeURIComponent((image as HTMLImageElement).src.split(',')[1])
      const chart = new DOMParser().parseFromString(svg, 'image/svg+xml')
      return {
        bars: Array.from(chart.querySelectorAll('path.xychart-bar'), (bar) => [
          bar.getAttribute('data-label'),
          bar.getAttribute('data-value')
        ]),
        lines: chart.querySelectorAll('path.xychart-line').length
      }
    })
  )
  expect(charts).toEqual([
    {
      bars: [
        ['一月', '12'],
        ['二月', '16'],
        ['三月', '15']
      ],
      lines: 1
    },
    { bars: [], lines: 1 }
  ])
  await expect(turn.locator('pre:visible')).toHaveText([
    'flowchart LR\n  ???',
    'xychart\n  bar [1, invalid]'
  ])
  await expect(turn.getByTestId('copy-message-code')).toHaveCount(6)
})

test('folds long code blocks as they stream and copies the complete code', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  await openHistory(page, workspaceRoot)
  const lines = Array.from({ length: 60 }, (_, index) => `const item${index + 1} = 'A & B'`)
  const preview = lines.slice(0, 20).join('\n')
  const fullCode = lines.join('\n')
  const reply: AssistantMessage = {
    role: 'assistant',
    model: 'test',
    provider: 'test',
    content: [{ type: 'text', text: `\`\`\`ts\n${preview}` }]
  }
  await emitAgentEvent(electronApp, {
    type: 'message_end',
    message: { role: 'user', content: '请给出完整代码。' }
  })
  await emitAgentEvent(electronApp, { type: 'agent_start' })
  await emitAgentEvent(electronApp, { type: 'message_start', message: reply })

  const turn = page.getByTestId('chat-scroller').getByTestId('assistant-turn').last()
  const code = turn.locator('pre code')
  const toggle = turn.getByTestId('toggle-message-code')
  await expect(code).toHaveText(preview)
  await expect(toggle).toHaveCount(0)

  await emitAgentEvent(electronApp, {
    type: 'message_update',
    assistantMessageEvent: {
      type: 'text_delta',
      contentIndex: 0,
      delta: `\n${lines.slice(20).join('\n')}\n\`\`\``
    }
  })
  await expect(toggle).toHaveAccessibleName('展开代码')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(code).toHaveText(preview)

  await electronApp.evaluate(({ clipboard }) => {
    clipboard.writeText = (text: string) => Reflect.set(globalThis, 'foldedCodeCopy', text)
  })
  await turn.getByTestId('copy-message-code').click()
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'foldedCodeCopy')))
    .toBe(fullCode)

  await toggle.press('Enter')
  await expect(toggle).toHaveAccessibleName('收起代码')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(code).toHaveText(fullCode)
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(code).toHaveText(preview)
})

async function openHistory(page: Page, workspaceRoot: string) {
  await page.evaluate((root) => window.piSwitch.workspace.allowRoot(root), workspaceRoot)
  await page.locator('a[href="#/workspace"]').click()
  await page
    .getByTestId(`session-row-${sessionId}`)
    .getByRole('button', { name: /优化对话区域/ })
    .click()
  await expect(
    page.getByTestId('chat-scroller').getByText('行内公式', { exact: false })
  ).toBeVisible()
}

async function christmasDecorations(page: Page, observeManualPlow = false) {
  return page.getByTestId('christmas-snow-overlay').evaluate((element, observeManualPlow) => {
    const canvas = element as HTMLCanvasElement & {
      observedPlows?: { groundPlow: boolean; composerPlow: boolean }
    }
    const context = canvas.getContext('2d')!
    const frame = canvas.getBoundingClientRect()
    const scale = canvas.width / frame.width
    const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
    const pixels = (region: DOMRect) => {
      const left = Math.ceil((region.left - frame.left) * scale) + 1
      const top = Math.ceil((region.top - frame.top) * scale) + 1
      const right = Math.floor((region.right - frame.left) * scale) - 1
      const bottom = Math.floor((region.bottom - frame.top) * scale) - 1
      if (right <= left || bottom <= top) return new Uint8ClampedArray(0)
      return context.getImageData(left, top, right - left, bottom - top).data
    }
    const hasLight = (region: DOMRect) => {
      const colors = pixels(region)
      for (let i = 0; i < colors.length; i += 4) {
        const red = colors[i]
        const green = colors[i + 1]
        const blue = colors[i + 2]
        const alpha = colors[i + 3]
        if (alpha >= 128 && Math.max(red, green, blue) - Math.min(red, green, blue) > 70)
          return true
      }
      return false
    }
    const composer = bounds('[data-testid="chat-composer"]')
    const draft = bounds('[data-testid="chat-composer"] .composer-band')
    const transcript = bounds('[data-chat-band]')
    const hint = bounds('.command-console-hint')
    const scroller = bounds('[data-testid="chat-scroller"]')
    const titlebar = bounds('.app-titlebar')
    const headerLights = bounds('[data-testid="christmas-titlebar-trim"]')
    const navigation = bounds('[data-testid="app-navigation-rail"]')
    const sidebar = bounds('[data-testid="workspace-sidebar"]')
    const workspaceMain = bounds('[data-testid="workspace-main"]')
    const newSession = bounds('[data-testid="workspace-new-session"]')
    const hasHeaderLightOver = (rect: DOMRect) => {
      const top = Math.max(rect.top, headerLights.top)
      const bottom = Math.min(rect.bottom, headerLights.bottom)
      return bottom > top && hasLight(new DOMRect(rect.left, top, rect.width, bottom - top))
    }

    const hasSnow = (left: number, baseline: number, width: number) => {
      const colors = pixels(new DOMRect(left, baseline - 4, width, 4))
      let snow = 0
      for (let i = 0; i < colors.length; i += 4) {
        if (
          colors[i] >= 200 &&
          colors[i + 1] >= 215 &&
          colors[i + 2] >= 230 &&
          colors[i + 3] >= 215
        )
          snow += 1
      }
      return snow >= 12 * scale
    }
    const centerLeft = composer.left + composer.width * 0.25
    const centerWidth = composer.width * 0.5
    const composerDrift = pixels(new DOMRect(centerLeft, composer.top - 5, centerWidth, 6))
    // Settled snow has a blue gradient along the ledge. Passing flakes there are translucent.
    const composerSnowSettled = composerDrift.some(
      (red, i) =>
        i % 4 === 0 &&
        red >= 195 &&
        composerDrift[i + 1] >= 215 &&
        composerDrift[i + 2] >= 230 &&
        composerDrift[i + 2] - red >= 12 &&
        composerDrift[i + 3] >= 240
    )
    const hasPlow = (top: number, baseline: number) => {
      const left = transcript.left + transcript.width * 0.15
      const colors = pixels(new DOMRect(left, top, transcript.width * 0.7, baseline - top))
      const hasColor = (red: number, green: number, blue: number) =>
        colors.some(
          (channel, i) =>
            i % 4 === 0 &&
            channel === red &&
            colors[i + 1] === green &&
            colors[i + 2] === blue &&
            colors[i + 3] >= 240
        )
      // Paint, cab windows and wheels all need to be visible during the pass.
      return hasColor(217, 52, 43) && hasColor(143, 208, 255) && hasColor(30, 32, 38)
    }
    if (observeManualPlow) {
      const button = document.querySelector('[data-testid="christmas-action-plow"]')
      if (!button) throw new Error('Manual plow button not found')
      const observed = { groundPlow: false, composerPlow: false }
      canvas.observedPlows = observed
      const captureFrame = () => {
        if (!canvas.isConnected) return
        observed.groundPlow ||= hasPlow(frame.bottom - 50, frame.bottom)
        observed.composerPlow ||= hasPlow(composer.top - 33, composer.top)
        if (!observed.groundPlow || !observed.composerPlow) requestAnimationFrame(captureFrame)
      }
      // Both passes must be observed from the click, even while Playwright closes the panel.
      button.addEventListener('click', () => requestAnimationFrame(captureFrame), { once: true })
    }
    return {
      headerLights: [navigation, newSession, workspaceMain].every(hasHeaderLightOver),
      headerLightsFlushWithContent: [headerLights, navigation, sidebar, workspaceMain].every(
        (rect) => Math.abs(rect.top - titlebar.bottom) < 0.5
      ),
      composerLights: hasLight(
        new DOMRect(composer.left, composer.top, composer.width, draft.top - composer.top)
      ),
      groundSnow: hasSnow(frame.left, frame.bottom, frame.width),
      composerSnow: hasSnow(composer.left, composer.top, composer.width),
      groundSnowCenter: hasSnow(centerLeft, frame.bottom, centerWidth),
      composerSnowSettled,
      ...canvas.observedPlows,
      composerAtBottom: composer.bottom === frame.bottom,
      transcriptClearance: Math.round(composer.top - scroller.bottom),
      tokensInHint: (() => {
        const tokens = bounds('[data-testid="chat-status-tokens"]')
        return tokens.top >= hint.top && tokens.bottom <= hint.bottom && tokens.right <= hint.right
      })(),
      // Keep snow clear of the message bubble.
      covered: ['[data-message-role="user"] [data-snow-surface]'].filter((selector) => {
        const element = document.querySelector(selector)!
        let region = element.getBoundingClientRect()
        if (element.closest('[data-testid="chat-scroller"]')) {
          const top = Math.max(region.top, scroller.top)
          const bottom = Math.min(region.bottom, scroller.bottom)
          if (bottom - top < 3) return false
          region = new DOMRect(region.left, top, region.width, bottom - top)
        }
        return pixels(region).some((alpha, i) => i % 4 === 3 && alpha > 0)
      })
    }
  }, observeManualPlow)
}

async function emitAgentEvent(electronApp: ElectronApplication, event: Record<string, unknown>) {
  await electronApp.evaluate(
    ({ BrowserWindow }, payload) => {
      BrowserWindow.getAllWindows()
        .find((window) => window.webContents.getURL().includes('#/workspace'))!
        .webContents.send(payload.channel, { sessionId: payload.sessionId, event: payload.event })
    },
    { channel: IPC_EVENT.agentEvent, sessionId, event }
  )
}

function seedSession(piAgentDir: string, workspaceRoot: string): void {
  const safePath = `--${path
    .resolve(workspaceRoot)
    .replace(/^[/\\]/, '')
    .replace(/[/\\:]/g, '-')}--`
  const sessionDir = path.join(piAgentDir, 'sessions', safePath)
  const timestamp = '2026-09-28T12:00:00.000Z'
  fs.mkdirSync(sessionDir, { recursive: true })
  fs.writeFileSync(
    path.join(sessionDir, `2026-09-28T12-00-00-000Z_${sessionId}.jsonl`),
    [
      { type: 'session', version: 3, id: sessionId, timestamp, cwd: workspaceRoot },
      {
        type: 'message',
        id: 'role-layout-user',
        parentId: null,
        timestamp,
        message: {
          role: 'user',
          content: '请优化对话区域，让用户和 Agent 的消息更容易区分。',
          timestamp: Date.parse(timestamp)
        }
      },
      {
        type: 'message',
        id: 'role-layout-tool-result',
        parentId: 'role-layout-user',
        timestamp: '2026-09-28T12:00:00.500Z',
        message: {
          role: 'toolResult',
          toolCallId: 'role-layout-tool-call',
          toolName: 'write',
          content: [{ type: 'text', text: '已写入示例文件' }]
        }
      },
      {
        type: 'message',
        id: 'role-layout-empty-assistant',
        parentId: 'role-layout-tool-result',
        timestamp: '2026-09-28T12:00:00.750Z',
        message: {
          role: 'assistant',
          model: 'gpt-5',
          provider: 'openai',
          stopReason: 'stop',
          content: [{ type: 'text', text: '   \n' }]
        }
      },
      {
        type: 'message',
        id: 'role-layout-assistant',
        parentId: 'role-layout-empty-assistant',
        timestamp: '2026-09-28T12:00:01.000Z',
        message: {
          role: 'assistant',
          model: 'gpt-5',
          provider: 'openai',
          stopReason: 'stop',
          usage: {
            input: 7200,
            output: 2400,
            cacheRead: 0,
            cacheWrite: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
          },
          content: [
            {
              type: 'text',
              text: `已将用户消息放到右侧，并为用户与 Agent 使用不同的背景、气泡形状和角色标签。\n\n- 用户：强调色气泡\n- Agent：中性面板气泡\n\n${historyMath}\n\n\`\`\`html\n${codeSample}\n\`\`\``
            }
          ]
        }
      }
    ]
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n'
  )
}
