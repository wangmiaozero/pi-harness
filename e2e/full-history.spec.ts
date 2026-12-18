import fs from 'node:fs'
import path from 'node:path'
import { test, expect, mockSessionContextUsage } from './fixtures'

test.use({ themePacks: true })
const attachedGif = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='

test('renders full history inside the themed Pi-Harness dialog', async ({
  page,
  electronApp,
  piAgentDir,
  workspaceRoot
}, testInfo) => {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  const sessionId = '01a05784-c8cd-7200-97fb-581f0caf60eb'
  seedHistorySession(piAgentDir, workspaceRoot, sessionId)
  await mockSessionContextUsage(electronApp, sessionId)

  await page.setViewportSize({ width: 1869, height: 1050 })
  await page.locator('a[href="#/settings"]').click()
  await page.getByTestId('settings-section-mascot').click()
  await page.getByTestId('mascot-unlock-answer').fill('1024')
  await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
  await page.locator('[data-mascot-option="starshipCockpit"]').click()
  await expect(page.locator('html')).toHaveAttribute('data-visual-skin', 'starship-cockpit')

  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-refresh').click()
  await page
    .getByTestId(`session-row-${sessionId}`)
    .getByRole('button', { name: '历史弹窗样式验证', exact: true })
    .click()
  await expect(page.locator('[data-message-role="assistant"]').first()).toBeVisible()
  await expect(page.locator('[data-message-role="user"] img')).toHaveAttribute(
    'src',
    /^data:image\/gif;base64,/
  )
  await expect(page.locator('[data-message-role="assistant"] img')).toHaveAttribute(
    'src',
    /^data:image\/png;base64,/
  )

  const composer = page.getByTestId('chat-composer')
  const contextUsage = composer.getByTestId('composer-context-usage')
  await expect(contextUsage).toHaveText('34%')
  const scroller = page.getByTestId('chat-scroller')
  const hint = composer.locator('.command-console-hint')
  await expect(hint).toBeVisible()
  const sessionHud = page.getByRole('region', { name: /会话信息|Session info/ })
  const scrollTop = () => scroller.evaluate((element) => element.scrollTop)
  const layout = () =>
    Promise.all([composer.boundingBox(), hint.boundingBox(), scroller.boundingBox(), scrollTop()])

  // Late-rendered history grows the scroll height after the click and can
  // park scrollTop above 0 forever — the poll then races the renderer and
  // loses. Wait until every seeded message has mounted first: once the
  // render settles, the scroll position stops moving and the click below
  // deterministically reaches the top.
  await expect(scroller.locator('[data-message-role="user"]')).toHaveCount(13)
  await expect(scroller.locator('[data-message-role="assistant"]')).toHaveCount(13)
  // Leave follow-latest mode before measuring a reader's position. At the
  // bottom, late rendering of history can legitimately change scrollTop.
  await page.getByTestId('chat-scroll-top').click()
  await expect.poll(scrollTop).toBe(0)
  await scroller.evaluate((element) => element.scrollTo({ top: 160, behavior: 'instant' }))
  await expect.poll(scrollTop).toBe(160)
  const before = await layout()
  await expect(contextUsage).toHaveAttribute('aria-expanded', 'false')
  await contextUsage.click()
  await expect(contextUsage).toHaveAttribute('aria-expanded', 'true')
  await expect(sessionHud).toHaveCSS('opacity', '1')
  expect(await layout()).toEqual(before)
  const sessionBox = (await sessionHud.boundingBox())!
  expect(sessionBox.y + sessionBox.height).toBeLessThanOrEqual(before[0]!.y)
  await contextUsage.click()
  await expect(sessionHud).toBeHidden()
  expect(await layout()).toEqual(before)

  const windowCount = electronApp.windows().length
  const fullHistory = composer.getByRole('button', { name: /完整历史|Full history/ })
  await expect(fullHistory).toHaveText('')
  await fullHistory.click()

  const dialog = page.getByRole('dialog', { name: /完整历史|Full history/ })
  const history = page.getByTestId('full-history-dialog')
  await expect(dialog).toBeVisible()
  await expect(history).toBeVisible()
  await expect(dialog).toContainText('历史弹窗样式验证')
  await expect(dialog.locator('[data-message-role="user"]')).toHaveCount(13)
  await expect(dialog.locator('[data-message-role="assistant"]')).toHaveCount(13)
  await expect(dialog.locator('[data-message-role="assistant"] img')).toHaveAttribute(
    'src',
    /^data:image\/png;base64,/
  )
  await expect(dialog).not.toContainText(`# ${sessionId}`)
  expect(electronApp.windows()).toHaveLength(windowCount)

  const dialogBox = await dialog.boundingBox()
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  expect(dialogBox!.width).toBeLessThanOrEqual(Math.min(822, viewport.width * 0.92 + 2))
  expect(dialogBox!.height).toBeLessThanOrEqual(viewport.height * 0.85 + 2)
  await expect
    .poll(() =>
      history.evaluate((element) => {
        const scrollRegion = element.parentElement
        if (!scrollRegion) return false
        const style = getComputedStyle(scrollRegion)
        return style.overflowY === 'auto' && scrollRegion.scrollHeight > scrollRegion.clientHeight
      })
    )
    .toBe(true)

  await page.screenshot({ path: path.join(testInfo.outputDir, 'full-history-starship.png') })
  await dialog.getByRole('button', { name: /关闭|Close/ }).click()
  await expect(dialog).toHaveCount(0)
  await page.setViewportSize({ width: 960, height: 700 })
  for (const button of [
    fullHistory,
    contextUsage,
    composer.getByRole('button', { name: /发送|Send/, exact: true })
  ]) {
    await expect(button).toBeInViewport({ ratio: 1 })
  }
  await contextUsage.click()
  await expect(sessionHud).toBeInViewport({ ratio: 1 })
  expect(pageErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('zooms, copies and downloads an image from the chat preview', async ({
  page,
  electronApp,
  piAgentDir,
  testUserData,
  workspaceRoot
}) => {
  const sessionId = '01a05784-c8cd-7200-97fb-581f0caf60ec'
  seedHistorySession(piAgentDir, workspaceRoot, sessionId)

  const output = path.join(testUserData, 'downloaded-chat-image.gif')
  await electronApp.evaluate(({ BrowserWindow, clipboard, nativeImage }, destination) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.isVisible())!
    clipboard.write = async ([item]) => {
      const png = await item.getType('image/png')
      const decoded = nativeImage.createFromBuffer(Buffer.from(await png.arrayBuffer()))
      Reflect.set(globalThis, 'copiedChatImage', decoded.getSize())
    }
    window.webContents.session.once('will-download', (_event, item) => {
      const filename = item.getFilename()
      item.setSavePath(destination)
      item.once('done', (_event, state) => {
        Reflect.set(globalThis, 'chatImageDownload', { filename, state })
      })
    })
  }, output)

  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-refresh').click()
  await page
    .getByTestId('session-row-' + sessionId)
    .getByRole('button', { name: '历史弹窗样式验证', exact: true })
    .click()
  const chat = page.getByTestId('chat-scroller')
  const attachment = chat.locator('[data-message-role="user"] button:has(img)')
  await expect(attachment.locator('img')).toHaveAttribute(
    'src',
    'data:image/gif;base64,' + attachedGif
  )
  await expect(page.getByTestId('composer-context-usage')).toHaveCount(0)
  await attachment.click()

  const dialog = page.getByRole('dialog', { name: /预览图片|Preview image/ })
  const image = dialog.getByTestId('chat-image-preview')
  const zoom = dialog.getByTestId('chat-image-zoom')
  const zoomIn = dialog.getByTestId('chat-image-zoom-in')
  const zoomOut = dialog.getByTestId('chat-image-zoom-out')
  await expect(zoomIn).toBeEnabled()
  const width = (await image.boundingBox())!.width
  await zoomIn.click()
  await expect(zoom).toHaveText('125%')
  expect((await image.boundingBox())!.width).toBeGreaterThan(width)
  await zoomOut.click()
  await expect(zoom).toHaveText('100%')
  expect((await image.boundingBox())!.width).toBe(width)

  await expect(
    page.evaluate(() =>
      window.piSwitch.system
        .copyImage({
          type: 'image',
          mimeType: 'image/png',
          data: 'AAAA'
        })
        .catch((error: unknown) => error)
    )
  ).resolves.toMatchObject({ message: 'Could not decode clipboard image' })
  expect(
    await electronApp.evaluate(() => Reflect.get(globalThis, 'copiedChatImage'))
  ).toBeUndefined()

  await dialog.getByTestId('chat-image-copy').click()
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'copiedChatImage')))
    .toEqual({ width: 1, height: 1 })
  await dialog.getByTestId('chat-image-download').click()
  await expect
    .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'chatImageDownload')))
    .toEqual({ filename: 'chat-image.gif', state: 'completed' })
  expect(fs.readFileSync(output)).toEqual(Buffer.from(attachedGif, 'base64'))

  await zoomOut.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await attachment.click()
  await expect(zoom).toHaveText('100%')
  await dialog.getByRole('button', { name: /关闭|Close/ }).click()

  await page.getByTestId('composer-full-history').click()
  const history = page.getByTestId('full-history-dialog')
  await history.locator('[data-message-role="assistant"] button:has(img)').click()
  await expect(dialog.getByTestId('chat-image-copy')).toBeEnabled()
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/)
})

function seedHistorySession(agentDir: string, cwd: string, sessionId: string): void {
  const safePath = `--${path
    .resolve(cwd)
    .replace(/^[/\\]/, '')
    .replace(/[/\\:]/g, '-')}--`
  const sessionDir = path.join(agentDir, 'sessions', safePath)
  const timestamp = '2026-09-05T08:00:00.000Z'
  const entries: Record<string, unknown>[] = [
    { type: 'session', version: 3, id: sessionId, timestamp, cwd }
  ]
  let parentId: string | null = null
  for (let index = 0; index < 13; index += 1) {
    const userId = `history-user-${index}`
    entries.push({
      type: 'message',
      id: userId,
      parentId,
      timestamp,
      message: {
        role: 'user',
        content:
          index === 0
            ? '历史弹窗样式验证'
            : index === 12
              ? [
                  { type: 'text', text: `第 ${index + 1} 条历史消息` },
                  {
                    type: 'image',
                    data: attachedGif,
                    mimeType: 'image/gif'
                  }
                ]
              : `第 ${index + 1} 条历史消息`,
        timestamp: Date.parse(timestamp)
      }
    })
    parentId = userId
    if (index === 12) continue
    const assistantId = `history-assistant-${index}`
    entries.push({
      type: 'message',
      id: assistantId,
      parentId,
      timestamp,
      message: {
        role: 'assistant',
        provider: 'volcengine',
        model: 'glm-5.3-flash',
        content: [{ type: 'text', text: `已完成第 ${index + 1} 条记录。` }],
        timestamp: Date.parse(timestamp)
      }
    })
    parentId = assistantId
  }
  entries.push({
    type: 'message',
    id: 'history-generated-image',
    parentId,
    timestamp,
    message: {
      role: 'custom',
      customType: 'pi-harness-image-result',
      content: [
        {
          type: 'image',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          mimeType: 'image/png'
        }
      ],
      display: true,
      details: { provider: 'step-plan', model: 'step-image-edit-2' },
      timestamp: Date.parse(timestamp)
    }
  })
  fs.mkdirSync(sessionDir, { recursive: true })
  fs.writeFileSync(
    path.join(sessionDir, `2026-09-05T08-00-00-000Z_${sessionId}.jsonl`),
    `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`
  )
}
