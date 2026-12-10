import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { IPC_INVOKE } from '../src/shared/ipc/channels'
import { test, expect } from './fixtures'

for (const [withImage, precreated] of [
  [false, false],
  [true, false],
  [false, true]
]) {
  test(`shows the first submitted message once through native streaming and reload (image: ${withImage}, empty chat: ${precreated})`, async ({
    page,
    electronApp,
    piAgentDir,
    testUserData
  }) => {
    const requests: Array<{ messages: Array<{ role: string; content: unknown }> }> = []
    const starting = path.join(testUserData, 'submission-starting')
    const release = path.join(testUserData, 'submission-release')
    const extensions = path.join(piAgentDir, 'extensions')
    fs.mkdirSync(extensions, { recursive: true })
    fs.writeFileSync(
      path.join(extensions, 'submission-delay.js'),
      `import fs from 'node:fs';
      export default function(pi) { pi.on('before_agent_start', async () => {
        fs.writeFileSync(${JSON.stringify(starting)}, 'ready');
        const deadline = Date.now() + 15000;
        while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < deadline)
          await new Promise(resolve => setTimeout(resolve, 20));
      }); }`
    )
    let finishResponse: (() => void) | undefined
    const provider = http.createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      requests.push(JSON.parse(body))
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const writeChunk = (delta: Record<string, unknown>, finishReason: string | null) => {
        response.write(
          `data: ${JSON.stringify({
            id: `first-message-${requests.length}`,
            object: 'chat.completion.chunk',
            created: 1,
            model: 'fixture',
            choices: [{ index: 0, delta, finish_reason: finishReason }]
          })}\n\n`
        )
      }
      finishResponse = () => {
        writeChunk({}, 'stop')
        response.end('data: [DONE]\n\n')
      }
      writeChunk({ role: 'assistant', content: 'Local reply' }, null)
    })
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve))
    const address = provider.address()
    if (!address || typeof address === 'string') throw new Error('Missing fixture provider')
    fs.writeFileSync(
      path.join(piAgentDir, 'models.json'),
      JSON.stringify({
        providers: {
          fixture: {
            api: 'openai-completions',
            apiKey: 'local-fixture-placeholder',
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
            models: [
              {
                id: 'fixture',
                name: 'First message fixture',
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
    try {
      await page.evaluate(async () => {
        await window.piSwitch.models.list()
        await window.piSwitch.models.setActive({ providerKey: 'fixture', modelId: 'fixture' })
      })
      if (precreated) {
        await electronApp.evaluate(({ ipcMain }, channel) => {
          let release!: () => void
          const restoreGate = new Promise<void>((resolve) => {
            release = resolve
          })
          Object.assign(globalThis, { releaseFirstMessageRestore: release })
          ipcMain.removeHandler(channel)
          ipcMain.handle(channel, async () => {
            await restoreGate
            return { ok: true, data: {} }
          })
        }, IPC_INVOKE.workspaceListSessionBindings)
      }
      await page.locator('a[href="#/workspace"]').click()
      if (precreated) {
        const add = page.getByTestId('workspace-new-session')
        try {
          await expect(add).toBeDisabled()
        } finally {
          await electronApp.evaluate(() => {
            const state = globalThis as typeof globalThis & {
              releaseFirstMessageRestore: () => void
            }
            state.releaseFirstMessageRestore()
          })
        }
        await expect(add).toBeEnabled()
        await add.click()
        await expect(add).toBeEnabled()
        await expect(page.locator('[data-testid^="session-row-"]')).toHaveCount(1)
      }
      const selectedId = await page.evaluate(() =>
        window.piSwitch.sessions.list(true).then(([item]) => item?.id)
      )
      const composer = page.getByTestId('chat-composer')
      const editor = composer.getByTestId('composer-editor')
      const users = page.locator('.chat-scroller [data-message-role="user"]')
      const imageData = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 2605
        canvas.height = 1901
        canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/png').split(',')[1]
      })
      if (withImage) {
        await composer.locator('input[type="file"]').setInputFiles({
          name: 'pixel.png',
          mimeType: 'image/png',
          buffer: Buffer.from(imageData, 'base64')
        })
        await expect(composer.locator('img')).toHaveCount(1)
      }
      await editor.fill('Check the first message')
      await expect(editor).toHaveText('Check the first message')
      await editor.press('Enter')
      // Check the submission lock while the native process is still starting,
      // then again while its before_agent_start hook holds the prompt. Startup
      // includes runtime integrity checks plus Pi's bounded RPC/bridge handshake;
      // the ordinary 15s UI expectation is shorter than that startup path.
      await expect(editor).toHaveAttribute('contenteditable', 'false')
      await expect(composer.getByRole('button', { name: /发送|Send/, exact: true })).toBeDisabled()
      await editor.pressSequentially('must-not-be-appended')
      await expect(editor).toHaveText('Check the first message')
      await expect.poll(() => fs.existsSync(starting), { timeout: 45_000 }).toBe(true)
      await expect(editor).toHaveAttribute('contenteditable', 'false')
      await expect(composer.getByRole('button', { name: /发送|Send/, exact: true })).toBeDisabled()
      fs.writeFileSync(release, 'continue')
      await expect(users).toHaveCount(1)
      if (withImage) await expect(users.locator('img')).toHaveCount(1)

      // Hold the model response open: a final persisted reload would otherwise
      // hide the optimistic/native duplication seen during the first turn.
      await expect.poll(() => requests.length, { timeout: 45_000 }).toBe(1)
      await expect(page.locator('.chat-scroller')).toContainText('Local reply')
      await expect(editor).toHaveAttribute('contenteditable', 'plaintext-only')
      await expect(users).toHaveCount(1)
      const outgoingUsers = requests[0].messages.filter((message) => message.role === 'user')
      expect(outgoingUsers).toHaveLength(1)
      if (withImage) expect(JSON.stringify(outgoingUsers)).toContain('data:image/png;base64,')
      finishResponse!()
      await expect(composer.getByRole('button', { name: /终止|Abort/, exact: true })).toHaveCount(0)
      await expect(page.locator('[data-testid^="session-row-"]')).toHaveCount(1)
      const session = await page.evaluate(() =>
        window.piSwitch.sessions.list(true).then(([item]) => item)
      )
      const detail = await page.evaluate((id) => window.piSwitch.sessions.get(id), session.id)
      if (precreated) expect(session.id).toBe(selectedId)
      expect(detail.context.messages.filter((message) => message.role === 'user')).toHaveLength(1)
      const entries = fs
        .readFileSync(detail.filePath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      const nativeUsers = entries.filter(
        (entry) => entry.type === 'message' && entry.message.role === 'user'
      )
      expect(nativeUsers).toHaveLength(1)
      if (precreated) {
        const menu = page.getByTestId('composer-slash-menu')
        await editor.fill('/')
        await expect(menu).toBeVisible()
        await expect(editor).toHaveAttribute('aria-expanded', 'true')
        await expect(menu.getByRole('option', { name: /^\/compact/ })).toHaveAttribute(
          'aria-selected',
          'true'
        )
        await editor.press('ArrowDown')
        await expect(menu.getByRole('option', { name: /^\/name/ })).toHaveAttribute(
          'aria-selected',
          'true'
        )
        await editor.press('ArrowUp')
        await expect(menu.getByRole('option', { name: /^\/compact/ })).toHaveAttribute(
          'aria-selected',
          'true'
        )
        await editor.fill('/rename')
        await expect(menu.getByRole('option')).toHaveCount(1)
        await editor.press('Tab')
        await expect(editor).toHaveJSProperty('textContent', '/name ')
        await expect(editor).toBeFocused()
        await page.keyboard.insertText('Renamed through command')
        await editor.press('Enter')
        await expect(editor).toBeEmpty()
        await expect(page.getByTestId(`session-row-${session.id}`)).toContainText(
          'Renamed through command'
        )
        await editor.fill('/missing-command argument')
        await editor.press('Enter')
        await expect(menu.getByRole('status')).toContainText(/未知命令|Unknown command/)
        await editor.press('Escape')
        await expect(menu).toBeHidden()
        await expect(editor).toHaveText('/missing-command argument')
        expect(requests).toHaveLength(1)
      }
      if (withImage) {
        expect(nativeUsers[0].message.content).toContainEqual(
          expect.objectContaining({
            type: 'image',
            data: expect.any(String),
            mimeType: 'image/png'
          })
        )
        expect(JSON.stringify(nativeUsers[0])).toContain('[Image: original 2605x1901, displayed at')
      }

      await page.reload()
      await expect(page.getByTestId('startup-animation')).toBeHidden()
      await expect(users).toHaveCount(1)
      if (withImage)
        await expect(users.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/)

      if (withImage) {
        await editor.fill('Draft before recall')
        await editor.evaluate((node) => getSelection()?.collapse(node.firstChild ?? node, 0))
        await editor.press('ArrowUp')
        await expect(editor).toHaveText('Check the first message')
        await expect(composer.locator('img')).toHaveCount(0)
        await editor.press('ArrowDown')
        await expect(editor).toHaveText('Draft before recall')
        await editor.fill('')
        await editor.press('ArrowUp')
        await expect(editor).toHaveText('Check the first message')
        await page.keyboard.insertText(' again without the attachment')
      } else if (precreated) {
        await editor.fill('/missing-command argument')
        await editor.press('Enter')
        await page
          .getByTestId('composer-slash-menu')
          .getByRole('option', { name: /按普通文本发送|Send as text/ })
          .click()
      } else {
        await editor.fill('Check the first message')
      }
      if (!precreated) await editor.press('Enter')
      await expect.poll(() => requests.length).toBe(2)
      if (precreated) {
        const literal = requests[1].messages.filter((message) => message.role === 'user').at(-1)
        expect(JSON.stringify(literal)).toContain('/missing-command argument')
      }
      if (withImage) {
        const recalled = requests[1].messages.filter((message) => message.role === 'user').at(-1)
        expect(JSON.stringify(recalled)).toContain(
          'Check the first message again without the attachment'
        )
        expect(JSON.stringify(recalled)).not.toContain('data:image/png;base64,')
      }
      await expect(users).toHaveCount(2)
      const queuedText = 'Review this follow-up image'
      const laterText = 'Queue the release notes for later'
      const nowText = 'Run this queued check now'
      const queue = page.getByTestId('composer-queue')
      let queuedComposerHeight = 0
      const pending = queue.getByTestId('composer-pending-item')
      const queued = queue.getByTestId('composer-queue-item')
      const lastUserMessage = (index: number) =>
        JSON.stringify(requests[index].messages.filter((message) => message.role === 'user').at(-1))
      if (withImage) {
        await composer.getByTestId('composer-add').click()
        await expect(page.getByTestId('composer-mode-goal')).toBeDisabled()
        await expect(page.getByTestId('composer-mode-plan')).toBeDisabled()
        const attachImage = page.getByTestId('composer-add-image')
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), attachImage.click()])
        await chooser.setFiles({
          name: 'follow-up.png',
          mimeType: 'image/png',
          buffer: Buffer.from(imageData, 'base64')
        })
        await expect(composer.getByAltText('follow-up.png')).toBeVisible()
        await expect(attachImage).toBeHidden()
        await expect(editor).toBeFocused()
        await expect(queue).toBeHidden()
        await editor.pressSequentially(queuedText)
        await expect(editor).toHaveText(queuedText)
        await editor.press('Enter')
        await expect(editor).toBeEmpty()
        await expect(pending).toContainText(queuedText)
        await editor.fill(laterText)
        await editor.press('ControlOrMeta+Enter')
        await expect(editor).toBeEmpty()
        await editor.fill(nowText)
        await editor.press('ControlOrMeta+Enter')
        await expect(editor).toBeEmpty()
        expect(requests).toHaveLength(2)
        const pageLabel = queue.getByTestId('composer-queue-page')
        await expect(pageLabel).toHaveText('2/2')
        await expect(pending).toHaveCount(0)
        await expect(queued).toHaveCount(1)
        await expect(queued.nth(0)).toContainText(nowText)
        await expect(queue.getByTestId('composer-queue-next')).toBeDisabled()
        const lastPageHeight = (await queue.boundingBox())!.height
        await queue.getByTestId('composer-queue-prev').click()
        await expect(pageLabel).toHaveText('1/2')
        await expect(pending).toContainText(queuedText)
        await expect(queued).toHaveCount(1)
        await expect(queued.nth(0)).toContainText(laterText)
        await expect(queue.getByTestId('composer-queue-prev')).toBeDisabled()
        expect((await queue.boundingBox())!.height).toBe(lastPageHeight)
        const queueBox = (await queue.boundingBox())!
        const composerBox = (await composer.boundingBox())!
        expect(queueBox.y + queueBox.height).toBeLessThanOrEqual(composerBox.y)
        const queueOnTop = await queue.evaluate((element) => {
          const box = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(box.x + 12, box.y + box.height / 2))
        })
        expect(queueOnTop).toBe(true)
        await expect
          .poll(() =>
            page.evaluate(() => {
              const spacer = document.querySelector('[data-testid="chat-queue-spacer"]')
              const panel = document.querySelector('[data-testid="composer-queue"]')
              const transcript = spacer?.previousElementSibling
              if (!transcript || !panel) return false
              return (
                transcript.getBoundingClientRect().bottom <= panel.getBoundingClientRect().top + 0.5
              )
            })
          )
          .toBe(true)
        queuedComposerHeight = composerBox.height
      }
      finishResponse!()
      if (withImage) {
        await expect.poll(() => requests.length).toBe(3)
        expect(lastUserMessage(2)).toContain(queuedText)
        expect(lastUserMessage(2)).toContain('data:image/png;base64,')
        await expect(pending).toHaveCount(0)
        await expect(queue.getByTestId('composer-queue-pager')).toHaveCount(0)
        await expect(queued).toHaveCount(2)
        await expect(queued.nth(0)).toContainText(laterText)
        await expect(queued.nth(1)).toContainText(nowText)
        await queued.nth(1).getByTestId('composer-queue-run').click()
        await expect(queue.getByTestId('composer-queue-paused')).toHaveCount(0)
        await expect(queued).toHaveCount(1)
        await expect(pending).toContainText(nowText)
        finishResponse!()
        await expect.poll(() => requests.length).toBe(4)
        expect(lastUserMessage(3)).toContain(nowText)
        expect(lastUserMessage(3)).not.toContain('data:image/png;base64,')
        await expect(pending).toHaveCount(0)
        await expect(queued).toHaveCount(1)
        finishResponse!()
        await expect.poll(() => requests.length).toBe(5)
        expect(lastUserMessage(4)).toContain(laterText)
        await expect(queue).toBeHidden()
        expect((await composer.boundingBox())!.height).toBe(queuedComposerHeight)
        finishResponse!()
      }
      await expect(composer.getByRole('button', { name: /终止|Abort/, exact: true })).toHaveCount(0)
      const messageCount = withImage ? 5 : 2
      await expect(users).toHaveCount(messageCount)

      await composer.getByRole('button', { name: /完整历史|Full history/ }).click()
      const dialog = page.getByRole('dialog', { name: /完整历史|Full history/ })
      await expect(dialog.locator('[data-message-role="user"]')).toHaveCount(messageCount)
      if (withImage)
        await expect(
          dialog
            .locator('[data-message-role="user"]')
            .nth(messageCount - 3)
            .locator('img')
        ).toHaveAttribute('src', /^data:image\/png;base64,/)
      await dialog.getByRole('button', { name: /关闭|Close/ }).click()

      if (precreated) {
        const earlierReply = entries.find(
          (entry) => entry.type === 'message' && entry.message.role === 'assistant'
        )
        await page.evaluate(
          ({ sessionId, targetId }) =>
            window.piSwitch.agent.command(sessionId, { type: 'navigate_tree', targetId }),
          { sessionId: session.id, targetId: earlierReply.id }
        )
        await page.reload()
        await expect(users).toHaveCount(1)
        await editor.click()
        await editor.press('ArrowUp')
        await expect(editor).toHaveText('Check the first message')
      }

      if (withImage) {
        for (const format of ['markdown', 'html'] as const) {
          const output = path.join(testUserData, `first-message.${format}`)
          await electronApp.evaluate(({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath })
          }, output)
          await page.evaluate(({ id, format }) => window.piSwitch.sessions.export(id, format), {
            id: session.id,
            format
          })
          expect(fs.readFileSync(output, 'utf8')).toContain('[Image: image/png]')
        }
      }
    } finally {
      fs.writeFileSync(release, 'continue')
      provider.closeAllConnections()
      await new Promise<void>((resolve) => provider.close(() => resolve()))
    }
  })
}
