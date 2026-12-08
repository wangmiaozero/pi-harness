import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import type { ElectronApplication, Page } from '@playwright/test'
import { IPC_INVOKE } from '../src/shared/ipc/channels'
import { test, expect } from './fixtures'

/**
 * The first prompt of a conversation must survive leaving it: a send that Pi
 * has not written yet has no session file to reload from, and a send that races
 * the view switch must still end up in the session Pi created for it.
 */

let replyCount = 0

async function startProvider(): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(async (request, response) => {
    for await (const _chunk of request) {
      /* drain the request body */
    }
    const id = `switch-${++replyCount}`
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const chunk = (delta: Record<string, unknown>, finishReason: string | null) =>
      response.write(
        `data: ${JSON.stringify({
          id,
          object: 'chat.completion.chunk',
          created: 1,
          model: 'fixture',
          choices: [{ index: 0, delta, finish_reason: finishReason }]
        })}\n\n`
      )
    chunk({ role: 'assistant', content: `Reply ${id}` }, null)
    chunk({}, 'stop')
    response.end('data: [DONE]\n\n')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture provider')
  return {
    port: address.port,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}

function writeModels(piAgentDir: string, port: number): void {
  fs.writeFileSync(
    path.join(piAgentDir, 'models.json'),
    JSON.stringify({
      providers: {
        fixture: {
          api: 'openai-completions',
          apiKey: 'local-fixture-placeholder',
          baseUrl: `http://127.0.0.1:${port}/v1`,
          models: [
            {
              id: 'fixture',
              name: 'Session switch fixture',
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

const activeTabId = (page: Page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem('pi-harness.workspace.v1')
    return raw ? ((JSON.parse(raw) as { activeTabId?: string }).activeTabId ?? '') : ''
  })

async function newConversation(page: Page): Promise<string> {
  const add = page.getByTestId('workspace-new-session')
  await expect(add).toBeEnabled()
  const previous = await activeTabId(page)
  await add.click()
  // The click first shows the draft tab and then the persisted conversation.
  await expect
    .poll(async () => {
      const tab = await activeTabId(page)
      return tab !== previous && tab.startsWith('chat:') && tab !== 'chat:new'
    })
    .toBe(true)
  const tab = await activeTabId(page)
  return tab.replace('chat:', '')
}

async function sendAndWaitReply(page: Page, text: string): Promise<void> {
  const composer = page.getByTestId('chat-composer')
  const editor = composer.getByTestId('composer-editor')
  const before = await page.locator('.chat-scroller [data-message-role="user"]').count()
  await editor.fill(text)
  await editor.press('Enter')
  await expect(page.locator('.chat-scroller [data-message-role="user"]')).toHaveCount(before + 1)
  await expect(page.locator('.chat-scroller [data-message-role="user"]').last()).toContainText(text)
  await expect(composer.getByRole('button', { name: /终止|Abort/, exact: true })).toHaveCount(0)
}

async function openConversation(page: Page, sessionId: string): Promise<void> {
  const row = page.getByTestId(`session-row-${sessionId}`)
  await expect(row).toHaveCount(1)
  // A chat Pi has not persisted yet shows a delete button first.
  await row.getByRole('button').last().click()
  await expect.poll(() => activeTabId(page)).toBe(`chat:${sessionId}`)
}

async function importProject(
  page: Page,
  electronApp: ElectronApplication,
  dir: string
): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  await electronApp.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, dir)
  await page.getByTestId('workspace-import-project').click()
  await expect(page.getByTestId('composer-editor')).toBeVisible()
}

async function openWorkspace(
  page: Page,
  piAgentDir: string,
  port: number
): Promise<void> {
  writeModels(piAgentDir, port)
  await page.evaluate(async () => {
    await window.piSwitch.models.list()
    await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
  })
  await page.locator('a[href="#/workspace"]').click()
}

test('keeps prompts while switching between two conversations of one project', async ({
  page,
  piAgentDir
}) => {
  const provider = await startProvider()
  try {
    await openWorkspace(page, piAgentDir, provider.port)
    const first = await newConversation(page)
    await sendAndWaitReply(page, 'first prompt in the same project')
    const second = await newConversation(page)
    await sendAndWaitReply(page, 'second prompt in the same project')

    await openConversation(page, first)
    const users = page.locator('.chat-scroller [data-message-role="user"]')
    await expect(users).toHaveCount(1)
    await expect(users.first()).toContainText('first prompt in the same project')

    await openConversation(page, second)
    await expect(users).toHaveCount(1)
    await expect(users.first()).toContainText('second prompt in the same project')

    // Sending and leaving immediately must not lose either prompt.
    await openConversation(page, first)
    await sendAndWaitReply(page, 'follow-up in the same project')
    await openConversation(page, second)
    await openConversation(page, first)
    await expect(users).toHaveCount(2)
    await expect(users.first()).toContainText('first prompt in the same project')
    await expect(users.last()).toContainText('follow-up in the same project')
  } finally {
    await provider.close()
  }
})

test('keeps prompts while switching between conversations of different projects', async ({
  page,
  electronApp,
  piAgentDir,
  testUserData
}) => {
  const provider = await startProvider()
  const projectA = path.join(testUserData, 'switch-project-a')
  const projectB = path.join(testUserData, 'switch-project-b')
  try {
    await openWorkspace(page, piAgentDir, provider.port)
    await importProject(page, electronApp, projectA)
    const sessionA = await newConversation(page)
    await sendAndWaitReply(page, 'prompt in project a')

    await importProject(page, electronApp, projectB)
    const sessionB = await newConversation(page)
    await sendAndWaitReply(page, 'prompt in project b')

    const users = page.locator('.chat-scroller [data-message-role="user"]')
    await openConversation(page, sessionA)
    await expect(users).toHaveCount(1)
    await expect(users.first()).toContainText('prompt in project a')

    await openConversation(page, sessionB)
    await expect(users).toHaveCount(1)
    await expect(users.first()).toContainText('prompt in project b')

    // A prompt sent in one project must still be there after visiting the other.
    await openConversation(page, sessionA)
    await sendAndWaitReply(page, 'second prompt in project a')
    await openConversation(page, sessionB)
    await expect(users).toHaveCount(1)
    await openConversation(page, sessionA)
    await expect(users).toHaveCount(2)
    await expect(users.first()).toContainText('prompt in project a')
    await expect(users.last()).toContainText('second prompt in project a')
  } finally {
    await provider.close()
  }
})

test('clears the previous conversation as soon as a project new chat is requested', async ({
  page,
  electronApp,
  piAgentDir,
  testUserData
}) => {
  const provider = await startProvider()
  const projectA = path.join(testUserData, 'clear-project-a')
  const projectB = path.join(testUserData, 'clear-project-b')
  try {
    await openWorkspace(page, piAgentDir, provider.port)
    await importProject(page, electronApp, projectA)
    const sessionA = await newConversation(page)
    await sendAndWaitReply(page, 'prompt in the first project')

    await importProject(page, electronApp, projectB)
    await openConversation(page, sessionA)
    const users = page.locator('.chat-scroller [data-message-role="user"]')
    await expect(users).toHaveCount(1)

    // Hold the project binding so the workspace switch cannot finish yet.
    await electronApp.evaluate(({ ipcMain }, channel) => {
      const original = (ipcMain as any)._invokeHandlers.get(channel)
      ipcMain.removeHandler(channel)
      ipcMain.handle(
        channel,
        (...args: any[]) =>
          new Promise((resolve) => {
            ;(globalThis as any).__releaseDraft = () => resolve(original(...args))
          })
      )
      ;(globalThis as any).__restoreDraftHandler = () => {
        ;(globalThis as any).__releaseDraft?.()
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, original)
      }
    }, IPC_INVOKE.workspaceAllowRoot)
    try {
      await page
        .getByTestId('workspace-session-tree')
        .getByTestId(/^workspace-project-group-/)
        .filter({ hasText: 'clear-project-b' })
        .getByRole('button', {
          name: /New session: clear-project-b|新建会话: clear-project-b/
        })
        .click()
      // The transcript has to be gone before the project binding completes.
      await expect(users).toHaveCount(0)
      await expect(page.getByTestId('composer-editor')).toBeVisible()
      await electronApp.evaluate(() => (globalThis as any).__releaseDraft())
      await expect
        .poll(() =>
          page.evaluate(async () =>
            (await window.piSwitch.workspace.getActive())?.folders.map((folder) => folder.name)
          )
        )
        .toEqual(['clear-project-b'])
      // Restore the handler before reopening a conversation of the other project.
      await electronApp.evaluate(() => (globalThis as any).__restoreDraftHandler())
      // The conversation that was left keeps its prompt.
      await openConversation(page, sessionA)
      await expect(users).toHaveCount(1)
      await expect(users.first()).toContainText('prompt in the first project')
    } finally {
      await electronApp.evaluate(() => (globalThis as any).__restoreDraftHandler())
    }
  } finally {
    await provider.close()
  }
})

test('keeps the newest prompt when a stale snapshot is read while the reply is thinking', async ({
  page,
  electronApp,
  piAgentDir
}) => {
  let finish: (() => void) | undefined
  const server = http.createServer(async (request, response) => {
    for await (const _chunk of request) {
      /* drain the request body */
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const chunk = (delta: Record<string, unknown>, finishReason: string | null) =>
      response.write(
        `data: ${JSON.stringify({
          id: 'thinking',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'fixture',
          choices: [{ index: 0, delta, finish_reason: finishReason }]
        })}\n\n`
      )
    // Reasoning first, then hold the answer: the turn stays unfinished.
    chunk({ role: 'assistant', reasoning_content: 'Thinking about it.' }, null)
    finish = () => {
      chunk({ content: 'Local reply' }, null)
      chunk({}, 'stop')
      response.end('data: [DONE]\n\n')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture provider')
  try {
    await openWorkspace(page, piAgentDir, address.port)
    const add = page.getByTestId('workspace-new-session')
    const composer = page.getByTestId('chat-composer')
    const editor = composer.getByTestId('composer-editor')
    const users = page.locator('.chat-scroller [data-message-role="user"]')

    const first = await newConversation(page)
    const second = await newConversation(page)
    await openConversation(page, first)
    await editor.fill('Check the first message')
    await editor.press('Enter')
    await expect(page.locator('.chat-scroller')).toContainText('正在思考')
    await expect(users).toHaveCount(1)

    // Pi writes the turn when it finishes, so a switch during the reply can read
    // a file that does not have this prompt yet.
    const detail = await page.evaluate((id) => window.piSwitch.sessions.get(id), first)
    const stale = {
      ...detail,
      context: {
        ...detail.context,
        messages: detail.context.messages.filter(
          (message) => message.role !== 'user'
        )
      }
    }
    await electronApp.evaluate(
      ({ ipcMain }, { channel, payload }) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, async () => ({ ok: true, data: payload }))
      },
      { channel: IPC_INVOKE.sessionGet, payload: stale }
    )
    await expect(add).toBeEnabled()

    await openConversation(page, second)
    await openConversation(page, first)
    await expect(users).toHaveCount(1)
    await expect(users.first()).toContainText('Check the first message')
  } finally {
    finish?.()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
