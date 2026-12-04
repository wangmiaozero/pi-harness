import fs from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test as base, expect } from './fixtures'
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
