import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import type { ElectronApplication } from '@playwright/test'
import { test, expect, startFixtureSession } from './fixtures'

type Recorded = { title: string; body: string }

/** Records the native notifications the main process shows (a real toast cannot be asserted). */
async function recordNotifications(electronApp: ElectronApplication) {
  await electronApp.evaluate(({ Notification }) => {
    const state = globalThis as typeof globalThis & {
      __taskNotifications?: { title: string; body: string }[]
      __taskNotificationInstances?: Notification[]
    }
    state.__taskNotifications = []
    state.__taskNotificationInstances = []
    Notification.isSupported = () => true
    const show = Notification.prototype.show
    Notification.prototype.show = function () {
      state.__taskNotifications!.push({ title: this.title, body: this.body })
      state.__taskNotificationInstances!.push(this)
      return show.call(this)
    }
  })
}

function recorded(electronApp: ElectronApplication): Promise<Recorded[]> {
  return electronApp.evaluate(
    () =>
      (globalThis as typeof globalThis & { __taskNotifications?: Recorded[] })
        .__taskNotifications ?? []
  )
}

/** A local OpenAI-compatible endpoint; `fail` answers with an error instead of a reply. */
async function startProvider(input: { fail: boolean }) {
  const requests: Array<{ finish(): void }> = []
  const server = http.createServer(async (request, response) => {
    for await (const _chunk of request) void _chunk
    if (input.fail) {
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          error: { message: 'Invalid API key provided: fixture', type: 'invalid_request_error' }
        })
      )
      requests.push({ finish: () => undefined })
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.flushHeaders()
    const write = (delta: Record<string, string>, finishReason: 'stop' | null) => {
      response.write(
        'data: ' +
          JSON.stringify({
            id: 'task-notification-' + requests.length,
            object: 'chat.completion.chunk',
            created: 1,
            model: 'gpt-4o',
            choices: [{ index: 0, delta, finish_reason: finishReason }]
          }) +
          '\n\n'
      )
    }
    write({ role: 'assistant', content: 'Notification fixture reply' }, null)
    requests.push({
      finish: () => {
        write({}, 'stop')
        response.end('data: [DONE]\n\n')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, requests, address: server.address() as { port: number } }
}

function writeModels(piAgentDir: string, port: number): void {
  fs.writeFileSync(
    path.join(piAgentDir, 'models.json'),
    JSON.stringify({
      providers: {
        'openai-compatible': {
          api: 'openai-completions',
          apiKey: 'local-fixture-placeholder',
          baseUrl: 'http://127.0.0.1:' + port + '/v1',
          models: [
            {
              id: 'gpt-4o',
              name: 'Notification fixture',
              reasoning: false,
              input: ['text'],
              contextWindow: 128000,
              maxTokens: 4096
            }
          ]
        }
      }
    })
  )
}

async function openSession(page: Parameters<typeof startFixtureSession>[0], title: string) {
  const sessionId = await page.evaluate(async (name) => {
    const session = await window.piSwitch.sessions.create()
    await window.piSwitch.sessions.rename(session.id, name)
    return session.id
  }, title)
  await startFixtureSession(page, {
    sessionId,
    provider: 'openai-compatible',
    modelId: 'gpt-4o'
  })
  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId(`session-row-${sessionId}`).getByRole('button', { name: title }).click()
  return sessionId
}

test('notifies the OS when a task completes and reopens the app on click', async ({
  page,
  piAgentDir,
  electronApp
}) => {
  await recordNotifications(electronApp)
  const provider = await startProvider({ fail: false })
  try {
    writeModels(piAgentDir, provider.address.port)
    await openSession(page, 'Notification fixture')
    const editor = page.getByTestId('composer-editor')
    const chat = page.getByTestId('chat-scroller')
    await editor.fill('生成季度报告')
    await editor.press('Enter')
    await expect.poll(() => provider.requests.length, { timeout: 45_000 }).toBe(1)
    provider.requests[0].finish()
    await expect(chat).toContainText('Notification fixture reply')
    await expect(chat.getByTestId('assistant-loading')).toHaveCount(0)

    await expect
      .poll(() => recorded(electronApp), { timeout: 15_000 })
      .toEqual([expect.objectContaining({ title: '任务完成' })])
    expect((await recorded(electronApp))[0].body).toContain('生成季度报告')

    // Hide the window, then click the notification: the app must come back.
    await electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => !win.webContents.getURL().includes('overlay.html'))
        ?.hide()
    })
    await electronApp.evaluate(() => {
      const state = globalThis as typeof globalThis & {
        __taskNotificationInstances?: Notification[]
      }
      state.__taskNotificationInstances?.[0]?.emit('click')
    })
    await expect
      .poll(() =>
        electronApp.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => !win.webContents.getURL().includes('overlay.html'))
            ?.isVisible()
        )
      )
      .toBe(true)
  } finally {
    await new Promise<void>((resolve) => provider.server.close(() => resolve()))
  }
})

test('notifies the OS when the session fails', async ({ page, piAgentDir, electronApp }) => {
  await recordNotifications(electronApp)
  const provider = await startProvider({ fail: true })
  try {
    writeModels(piAgentDir, provider.address.port)
    await openSession(page, 'Failing fixture')
    const editor = page.getByTestId('composer-editor')
    await editor.fill('执行失败的任务')
    await editor.press('Enter')
    await expect.poll(() => provider.requests.length, { timeout: 45_000 }).toBe(1)
    await expect(page.getByTestId('chat-scroller')).toContainText(/Invalid API key|错误|error/i, {
      timeout: 20_000
    })

    // One report per failed turn, even though the runtime also raises the error.
    await expect.poll(() => recorded(electronApp), { timeout: 15_000 }).toHaveLength(1)
    const [notification] = await recorded(electronApp)
    expect(notification.title).toBe('会话报错')
    expect(notification.body).toContain('执行失败的任务')
  } finally {
    await new Promise<void>((resolve) => provider.server.close(() => resolve()))
  }
})
