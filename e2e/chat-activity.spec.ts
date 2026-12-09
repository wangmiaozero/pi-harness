import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test as base, expect, startFixtureSession } from './fixtures'
import type { Page } from '@playwright/test'
import { IPC_EVENT } from '../src/shared/ipc/channels'
import type { AgentMessage, AssistantMessage } from '../src/shared/types/workspace'

const sessionId = '01a1-compact-tool-activity'

/**
 * Diagnostic captures are opt-in QA artifacts, never part of the assertions.
 * Playwright's screenshot waits for the window to paint a frame; a window that
 * is hidden, minimized or on a locked desktop never answers, so capture must
 * not be able to fail the test.
 */
async function captureQa(page: Page, name: string): Promise<void> {
  const directory = process.env.PI_HARNESS_DESIGN_QA_DIR
  if (!directory) return
  fs.mkdirSync(directory, { recursive: true })
  await page.screenshot({ path: path.join(directory, name) })
}
const test = base.extend({
  piAgentDir: async ({ testUserData, workspaceRoot }, use) => {
    const directory = path.join(testUserData, 'activity-pi')
    fs.cpSync(path.resolve(import.meta.dirname, '../fixtures/mock-pi'), directory, {
      recursive: true
    })
    fs.writeFileSync(
      path.join(testUserData, 'settings.json'),
      JSON.stringify({ theme: 'dark', language: 'zh-CN' })
    )
    seed(directory, workspaceRoot)
    await use(directory)
  }
})

test('shows compact activity with two independent expansion levels', async ({
  page,
  electronApp
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('a[href="#/workspace"]').click()
  await page
    .getByTestId(`session-row-${sessionId}`)
    .getByRole('button', { name: /^检查项目的类型错误/ })
    .click()
  const chat = page.getByTestId('chat-scroller')
  await expect(chat.getByText('我先读取配置文件，再检查类型。', { exact: true })).toBeVisible()
  await expect(chat.getByText('检查完成，请修复示例中的类型错误。', { exact: true })).toBeVisible()
  await expect(chat.getByTestId('assistant-turn')).toHaveCount(1)
  await expect(chat.locator('[data-message-role="assistant"] .message-role-badge')).toHaveCount(1)
  await expect(chat.getByTestId('copy-assistant-message')).toHaveCount(1)
  const group = chat.getByTestId('message-activity')
  const duration = chat.getByTestId('assistant-turn-duration')
  await expect(duration).toHaveAttribute('aria-expanded', 'false')
  await expect(group).toBeHidden()
  await duration.click()
  await expect(group).toBeVisible()
  await expect(group).toHaveAttribute('open')
  await group.locator('summary').first().click()
  await expect(group).toHaveCount(1)
  await expect(group).not.toHaveAttribute('open')
  await expect(group.locator('summary').first()).toContainText('已读取文件')
  await expect(group.locator('summary').first()).toContainText('已运行命令')
  await expect(group.locator('summary').first()).toContainText('失败')
  await expect(chat.locator('pre')).toHaveCount(0)
  const compaction = chat.getByTestId('compaction-details')
  await expect(compaction).not.toHaveAttribute('open')
  await expect(compaction.locator('summary')).toHaveText(/上下文.*压缩|压缩.*完成/)
  await expect(chat).not.toContainText('Internal context summary')
  await captureQa(page, 'activity-collapsed.png')

  await group.locator('summary').first().click()
  const tools = group.locator('.tool-call-hud')
  await expect(tools).toHaveCount(3)
  await expect(tools.nth(0).getByText('package.json', { exact: true })).toBeVisible()
  await expect(tools.nth(2).getByText('pnpm typecheck', { exact: true })).toBeVisible()
  await expect(tools.nth(1)).toHaveAttribute('data-outcome', 'no-match')
  await expect(tools.nth(1).locator('summary')).toContainText('未找到结果')
  await expect(group).toHaveAttribute('data-outcome', 'completed-with-errors')
  await expect(chat.locator('pre')).toHaveCount(0)
  await expect(group.getByTestId('thinking-details')).toHaveCount(0)
  await expect(group.getByText('先检查配置，再运行类型检查。')).toBeVisible()
  await expect(group.getByText('先确认项目的检查命令。')).toBeVisible()
  await captureQa(page, 'activity-first-level.png')

  const summaryY = Math.round((await tools.nth(2).locator('summary').boundingBox())!.y)
  await tools.nth(2).locator('summary').click()
  await expect(tools.nth(2).locator('pre').last()).toContainText('TS2322: Type mismatch')
  await expect(tools.nth(0).locator('pre')).toHaveCount(0)
  await expect
    .poll(async () => Math.round((await tools.nth(2).locator('summary').boundingBox())!.y))
    .toBe(summaryY)
  await expect(chat.locator('[data-message-role="toolResult"]')).toHaveCount(0)
  await captureQa(page, 'activity-second-level.png')
  await group.locator('summary').first().click()
  await expect(tools.nth(2).locator('pre').last()).toBeHidden()
  await group.locator('summary').first().click()
  await expect(tools.nth(2).locator('pre').last()).toBeVisible()

  // Native tool-result images remain available behind the same disclosure.
  await tools.nth(0).locator('summary').click()
  await expect(tools.nth(0).locator('img')).toHaveAttribute('src', /^data:image\/gif;base64,/)
  await tools.nth(0).getByRole('button', { name: '预览图片' }).click()
  await expect(page.getByRole('dialog', { name: '预览图片' })).toBeVisible()
  await page
    .getByRole('dialog', { name: '预览图片' })
    .getByRole('button', { name: '关闭', exact: true })
    .click()

  await page.getByTestId('composer-full-history').click()
  const fullHistory = page.getByRole('dialog', { name: '完整历史' })
  const recordedThinking = fullHistory.getByTestId('thinking-details')
  await expect(recordedThinking).toHaveCount(1)
  await recordedThinking.locator('summary').click()
  await expect(recordedThinking.locator('p')).toBeVisible()
  await expect(recordedThinking.locator('p')).toContainText('先检查配置，再运行类型检查。')
  await expect(recordedThinking.locator('p')).toContainText('先确认项目的检查命令。')
  await fullHistory.getByRole('button', { name: '关闭', exact: true }).click()

  await page.reload()
  await expect(page.getByTestId('startup-animation')).toBeHidden()
  await expect(page.getByTestId('message-activity')).not.toHaveAttribute('open')
  await expect(page.getByTestId('chat-scroller').locator('pre')).toHaveCount(0)
  // Exercise the real event → store → presentation path without a model request.
  async function emit(event: Record<string, unknown>) {
    await electronApp.evaluate(
      ({ BrowserWindow }, payload) => {
        BrowserWindow.getAllWindows()
          .find((window) => window.webContents.getURL().includes('#/workspace'))!
          .webContents.send(payload.channel, { sessionId: payload.sessionId, event: payload.event })
      },
      { channel: IPC_EVENT.agentEvent, sessionId, event }
    )
  }
  // A new prompt starts a new turn. Reusing the completed turn would attach
  // its saved duration/disclosure state to this synthetic live activity.
  await emit({
    type: 'message_end',
    message: { role: 'user', content: 'Continue checking the commands.' }
  })
  await emit({ type: 'agent_start' })
  await expect(chat.getByTestId('assistant-loading')).toBeVisible()
  // Each streamed command must update the same collapsed row, not briefly
  // render below it and collapse back after message_end.
  const activityCount = await chat.getByTestId('message-activity').count()
  let activityBox: { y: number; height: number } | null = null
  for (let index = 0; index < 3; index += 1) {
    const message = {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [
        {
          type: 'toolCall',
          toolCallId: `stable-command-${index}`,
          toolName: 'bash',
          input: { command: `echo ${index} ${'long command argument '.repeat(30)}` }
        }
      ]
    }
    await emit({ type: 'message_start', message })
    await expect(chat.getByTestId('message-activity')).toHaveCount(activityCount + 1)
    const row = chat.getByTestId('message-activity').last()
    await expect(row.locator('summary').first()).toContainText('正在运行')
    await expect(chat.locator('.tool-call-hud')).toHaveCount(0)
    if (!activityBox) {
      activityBox = (await row.boundingBox())!
      await row.evaluate((el) => el.setAttribute('data-stability-marker', 'retained'))
    }
    for (const event of [
      { type: 'message_end', message },
      {
        type: 'message_end',
        message: {
          role: 'toolResult',
          toolCallId: `stable-command-${index}`,
          toolName: 'bash',
          content: [{ type: 'text', text: 'OK' }]
        }
      }
    ]) {
      await expect(row).toHaveAttribute('data-stability-marker', 'retained')
      const before = (await row.boundingBox())!
      expect(Math.abs(before.y - activityBox.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(before.height - activityBox.height)).toBeLessThanOrEqual(1)
      await emit(event)
    }
    await expect(row.locator('summary').first()).toContainText('已运行命令')
    await expect(row).not.toHaveAttribute('open')
    await expect(row).toHaveAttribute('data-stability-marker', 'retained')
    const after = (await row.boundingBox())!
    expect(Math.abs(after.y - activityBox.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.height - activityBox.height)).toBeLessThanOrEqual(1)
  }
  await emit({
    type: 'message_end',
    message: {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [
        {
          type: 'toolCall',
          toolCallId: 'live-tool',
          toolName: 'bash',
          input: { command: 'pnpm check-live' }
        }
      ]
    }
  })
  const live = page.getByTestId('message-activity').last()
  await expect(live.locator('summary').first()).toContainText('正在运行')
  await expect(live).not.toHaveAttribute('open')
  await live.locator('summary').first().focus()
  await page.keyboard.press('Enter')
  const liveTool = live.locator('.tool-call-hud').filter({ hasText: 'pnpm check-live' })
  await expect(liveTool).not.toHaveAttribute('open')
  await liveTool.locator('summary').click()
  await emit({
    type: 'message_end',
    message: {
      role: 'toolResult',
      toolCallId: 'live-tool',
      toolName: 'bash',
      content: [{ type: 'text', text: 'Live checks passed' }]
    }
  })
  await expect(live.locator('summary').first()).toContainText('已运行命令')
  await expect(liveTool.locator('pre').last()).toHaveText('Live checks passed')
  await expect(live).toHaveAttribute('open')
  await expect(liveTool).toHaveAttribute('open')
  await expect(page.getByTestId('assistant-turn')).toHaveCount(2)

  await emit({ type: 'message_end', message: { role: 'user', content: 'Consider the result.' } })
  await emit({ type: 'agent_start' })
  const thinking: AssistantMessage = {
    role: 'assistant',
    model: 'test',
    provider: 'test',
    content: [{ type: 'thinking', thinking: 'Reviewing the result.' }]
  }
  await emit({ type: 'message_start', message: thinking })
  const reasoning = chat.getByTestId('assistant-turn').last().getByTestId('message-activity')
  const reasoningSummary = reasoning.locator(':scope > summary')
  await expect(reasoningSummary).toHaveText('正在思考')
  await reasoningSummary.click()
  await expect(reasoning.getByText('Reviewing the result.', { exact: true })).toBeVisible()
  await expect(reasoning.locator('details')).toHaveCount(0)
  await emit({
    type: 'message_update',
    assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: ' Checking sources.' }
  })
  await expect(reasoning.getByText('Reviewing the result. Checking sources.')).toBeVisible()
  await emit({
    type: 'message_update',
    assistantMessageEvent: {
      type: 'toolcall_start',
      contentIndex: 1,
      id: 'reasoning-tool',
      toolName: 'read'
    }
  })
  await expect(reasoning.locator('.tool-call-hud')).toBeVisible()
  await expect(reasoning.getByText('Reviewing the result. Checking sources.')).toBeVisible()
  await expect(reasoning.getByTestId('thinking-details')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('shows loading before content and follows final output unless the user scrolls up', async ({
  page,
  piAgentDir
}) => {
  const requests: Array<{
    body: string
    writeText(text: string): void
    finish(): void
  }> = []
  const provider = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    const id = 'chat-activity-' + requests.length
    const write = (delta: Record<string, string>, finishReason: 'stop' | null) => {
      response.write(
        'data: ' +
          JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created: 1,
            model: 'gpt-4o',
            choices: [{ index: 0, delta, finish_reason: finishReason }]
          }) +
          '\n\n'
      )
    }
    requests.push({
      body,
      writeText: (text) => write({ role: 'assistant', content: text }, null),
      finish: () => {
        write({}, 'stop')
        response.end('data: [DONE]\n\n')
      }
    })
  })
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const address = provider.address() as { port: number }

  try {
    fs.writeFileSync(
      path.join(piAgentDir, 'models.json'),
      JSON.stringify({
        providers: {
          'openai-compatible': {
            api: 'openai-completions',
            apiKey: 'local-fixture-placeholder',
            baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
            models: [
              {
                id: 'gpt-4o',
                name: 'Activity fixture',
                reasoning: false,
                input: ['text', 'image'],
                contextWindow: 128000,
                maxTokens: 4096
              }
            ]
          }
        }
      })
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    const sessionId = await page.evaluate(async () => {
      const session = await window.piSwitch.sessions.create()
      // Keep background title generation out of the controlled chat stream.
      await window.piSwitch.sessions.rename(session.id, 'Scroll regression fixture')
      return session.id
    })
    await startFixtureSession(page, {
      sessionId,
      provider: 'openai-compatible',
      modelId: 'gpt-4o'
    })
    await page.locator('a[href="#/workspace"]').click()
    await page
      .getByTestId(`session-row-${sessionId}`)
      .getByRole('button', { name: 'Scroll regression fixture' })
      .click()
    const chat = page.getByTestId('chat-scroller')
    const editor = page.getByTestId('composer-editor')
    const turns = chat.getByTestId('assistant-turn')
    const spinner = chat.getByTestId('assistant-loading')
    const distance = () => chat.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
    await expect(turns).toHaveCount(0)

    for (const [index, readingHistory] of [false, true].entries()) {
      const prompt = 'Loading and scrolling ' + readingHistory
      const final = 'Final output ' + readingHistory
      await editor.fill(prompt)
      await editor.press('Enter')
      await expect.poll(() => requests.length).toBe(index + 1)
      const request = requests[index]
      expect(request.body).toContain(prompt)
      if (readingHistory) expect(request.body).toContain('Final output false')
      await expect(spinner).toBeVisible()
      await expect(spinner).toHaveClass(/animate-spin/)
      await expect(turns).toHaveCount(index + 1)
      await expect(turns.last()).not.toContainText(final)

      const rows = Array.from({ length: 90 }, (_, i) => '| ' + i + ' | Markdown output |')
      request.writeText(['| Row | Value |', '| --- | --- |', ...rows, '', final].join('\n'))
      await expect(turns.last().locator('tbody tr')).toHaveCount(rows.length)
      await expect.poll(distance).toBeLessThanOrEqual(24)
      if (readingHistory) {
        await chat.hover()
        await page.mouse.wheel(0, -650)
        await expect.poll(distance).toBeGreaterThan(100)
      }

      request.finish()
      await expect(spinner).toHaveCount(0)
      await expect(chat).toContainText(final)
      if (readingHistory) await expect.poll(distance).toBeGreaterThan(100)
      else await expect.poll(distance).toBeLessThanOrEqual(24)
    }
    await page.getByRole('button', { name: '滚动到底部', exact: true }).click()
    await expect.poll(distance).toBeLessThanOrEqual(24)
    await expect(turns).toHaveCount(2)
    await expect(turns.first()).toContainText('Final output false')
    await captureQa(page, 'reply-complete-at-bottom.png')
  } finally {
    provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.close(() => resolve()))
  }
})

function seed(directory: string, cwd: string) {
  const timestamp = '2026-10-27T12:00:00.000Z'
  const messages: AgentMessage[] = [
    { role: 'user', content: '检查项目的类型错误' },
    {
      role: 'custom',
      customType: 'compaction',
      display: true,
      content: 'Internal context summary\n' + 'Long context\n'.repeat(80)
    },
    {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [{ type: 'text', text: '我先读取配置文件，再检查类型。' }]
    },
    {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [
        { type: 'thinking', thinking: '先检查配置，再运行类型检查。' },
        { type: 'thinking', thinking: '先确认项目的检查命令。' },
        {
          type: 'toolCall',
          toolCallId: 'read-config',
          toolName: 'read',
          input: { path: 'package.json' }
        }
      ]
    },
    {
      role: 'toolResult',
      toolCallId: 'read-config',
      toolName: 'read',
      content: [
        { type: 'text', text: '{"scripts":{"typecheck":"tsc --noEmit"}}' },
        {
          type: 'image',
          mimeType: 'image/gif',
          data: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
        }
      ]
    },
    {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [
        {
          type: 'toolCall',
          toolCallId: 'empty-search',
          toolName: 'bash',
          input: { command: 'rg -n "missing|absent" package.json' }
        }
      ]
    },
    {
      role: 'toolResult',
      toolCallId: 'empty-search',
      toolName: 'bash',
      isError: true,
      content: [{ type: 'text', text: 'Command exited with code 1' }]
    },
    {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      content: [
        {
          type: 'toolCall',
          toolCallId: 'typecheck',
          toolName: 'bash',
          input: { command: 'pnpm typecheck' }
        }
      ]
    },
    {
      role: 'toolResult',
      toolCallId: 'typecheck',
      toolName: 'bash',
      isError: true,
      content: [
        { type: 'text', text: `TS2322: Type mismatch\n${'diagnostic detail\n'.repeat(60)}` }
      ]
    },
    {
      role: 'assistant',
      model: 'test',
      provider: 'test',
      stopReason: 'stop',
      content: [{ type: 'text', text: '检查完成，请修复示例中的类型错误。' }]
    }
  ]
  const sessionDir = path.join(
    directory,
    'sessions',
    `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`
  )
  fs.mkdirSync(sessionDir, { recursive: true })
  fs.writeFileSync(
    path.join(sessionDir, `${timestamp.replaceAll(':', '-')}_${sessionId}.jsonl`),
    [
      { type: 'session', version: 3, id: sessionId, timestamp, cwd },
      ...messages.map((message, index) => ({
        type: 'message',
        id: `activity-${index}`,
        parentId: index ? `activity-${index - 1}` : null,
        timestamp,
        message
      }))
    ]
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n'
  )
}
