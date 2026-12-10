import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test } from './fixtures'

/**
 * The media pages offer the same two starting points as the Home sidebar:
 * a new session (default folder) and an imported project (that project's
 * folder). The chosen scope must decide where the file actually lands.
 */

test('image studio writes to the default folder and to an imported project', async ({
  page,
  workspaceRoot,
  testUserData
}, testInfo) => {
  const image = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
  const projectRoot = path.join(workspaceRoot, 'media-output-project')
  fs.mkdirSync(projectRoot, { recursive: true })
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    // A marked prompt makes the fixture refuse, so the failure path is covered
    // by the same run as the happy path.
    if (body.includes('please fail')) {
      response.writeHead(400, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Fixture image request failed' } }))
      return
    }
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Image fixture did not bind')
    await page.evaluate(
      async ({ baseUrl, modelId, projectRoot }) => {
        await window.piSwitch.providers.create({
          key: 'media-output-fixture',
          name: 'Media Output Fixture',
          displayName: 'Media Output Fixture',
          protocol: 'openai-completions',
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null,
          baseUrl,
          defaultModelId: modelId
        })
        await window.piSwitch.workspace.allowRoot(projectRoot)
      },
      {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        modelId: 'gpt-image-1.5',
        projectRoot
      }
    )
    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-image').click()
    await expect(page).toHaveURL(/#\/media\/image$/)

    const studio = page.getByTestId('image-studio')
    // The media pages carry a left panel shaped like the Home sidebar:
    // a new-session entry, then the project section. No workspace/tools tabs.
    const sidebar = page.getByTestId('media-sidebar')
    await expect(sidebar).toBeVisible()
    await expect(sidebar.getByTestId('media-new-session')).toBeVisible()
    await expect(sidebar.getByTestId('media-import-project')).toBeVisible()
    await expect(sidebar.getByTestId('media-refresh')).toBeVisible()
    await expect(sidebar.getByTestId('media-sidebar-search')).toBeVisible()
    await expect(sidebar.getByTestId('media-session-section')).toBeVisible()
    // The project section lists only imported projects: a new session always
    // writes to the default media folder, so there is no default-folder row.
    await expect(sidebar.getByTestId('media-project-section')).toBeVisible()
    await expect(sidebar.getByTestId('media-session-target')).toHaveCount(0)
    await expect(page.locator('[data-testid^="workspace-section-"]')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('media-output-panel.png') })

    await studio.getByRole('button', { name: '选择模型' }).click()
    await page
      .getByTestId('composer-vendor-panel')
      .getByRole('button', { name: 'Media Output Fixture' })
      .hover()
    await page
      .locator('[data-select-cascade-submenu]')
      .getByRole('option', { name: 'gpt-image-1.5' })
      .click()
    await studio.getByTestId('image-studio-prompt').fill('A quiet harbour')
    await studio.getByTestId('image-studio-generate').click()
    const card = page.getByTestId('studio-image')
    await expect(card).toHaveCount(1)
    // The saved file is announced, and a plain session writes into the app's
    // own generate/image folder, never into the open project.
    const saved = studio.locator('.image-studio__saved')
    await expect(saved).toContainText('已保存到')
    const defaultPath = ((await saved.textContent()) ?? '').replace('已保存到 ', '').trim()
    expect(fs.existsSync(defaultPath)).toBe(true)
    expect(defaultPath.replace(/\\/g, '/')).toBe(
      path.join(testUserData, 'generate', 'image', path.basename(defaultPath)).replace(/\\/g, '/')
    )
    expect(defaultPath.startsWith(workspaceRoot)).toBe(false)

    // A refused request stays where it was sent: the prompt stays in the
    // thread with the error under it, and the composer only keeps the prompt.
    await studio.getByTestId('image-studio-prompt').fill('please fail on this one')
    await studio.getByTestId('image-studio-generate').click()
    const failed = studio.getByTestId('image-studio-failed')
    await expect(failed).toBeVisible()
    await expect(failed).toContainText('Fixture image request failed')
    const userTurns = studio.getByTestId('image-studio-user')
    await expect(userTurns).toHaveCount(2)
    await expect(userTurns.last()).toContainText('please fail on this one')
    await expect(studio.locator('form .image-studio__error')).toHaveCount(0)
    await expect(studio.getByTestId('studio-image')).toHaveCount(1)

    // Deleting a session after a newer one exists must not carry its gallery
    // into the new session.
    const sessionRows = sidebar.locator('[data-testid^="media-session-row-"]')
    await sidebar.getByTestId('media-new-session').click()
    await expect(sessionRows).toHaveCount(2)
    await expect(studio.getByTestId('studio-image')).toHaveCount(0)
    await sidebar.locator('[data-testid^="media-session-delete-"]').first().click()
    await expect(sessionRows).toHaveCount(1)
    await expect(sessionRows.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(studio.getByTestId('studio-image')).toHaveCount(0)

    // The session heading carries one action: clear every temporary session at once.
    await sidebar.getByTestId('media-new-session').click()
    await expect(sessionRows).toHaveCount(2)
    const clearSessions = sidebar.getByTestId('media-session-clear')
    await expect(clearSessions).toHaveAttribute('aria-label', '清空全部临时会话')
    await clearSessions.click()
    await expect(sessionRows).toHaveCount(0)
    await expect(clearSessions).toHaveCount(0)
    await expect(studio.getByTestId('studio-image')).toHaveCount(0)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('the media panel keeps its own project list, separate from Home', async ({
  page,
  electronApp,
  workspaceRoot
}, testInfo) => {
  const homeRoot = path.join(workspaceRoot, 'chat-only-project')
  const mediaRoot = path.join(workspaceRoot, 'media-only-project')
  fs.mkdirSync(homeRoot, { recursive: true })
  fs.mkdirSync(mediaRoot, { recursive: true })
  // A folder imported for chat must not become an image/video destination.
  await page.locator('a[href="#/workspace"]').click()
  await electronApp.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, homeRoot)
  await page.getByTestId('workspace-import-project').click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('chat-only-project')

  await page.locator('a[href="#/media"]').click()
  await expect(page).toHaveURL(/#\/media\//)
  await page.getByTestId('media-tab-video').click()
  const sidebar = page.getByTestId('media-sidebar')
  await expect(sidebar.getByTestId('media-project-section')).toBeVisible()
  // The chat project is not listed here, and no default-folder row exists.
  await expect(sidebar.locator('[data-testid^="media-project-row-"]')).toHaveCount(0)
  await expect(page.getByText('chat-only-project')).toHaveCount(0)
  await expect(sidebar.getByTestId('media-session-target')).toHaveCount(0)

  // Adding a folder here records it on the media side only.
  await electronApp.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, mediaRoot)
  await sidebar.getByTestId('media-import-project').click()
  const project = sidebar
    .locator('[data-testid^="media-project-row-"]')
    .filter({ hasText: 'media-only-project' })
  await expect(project).toHaveCount(1)
  await expect(project).toHaveAttribute('aria-pressed', 'true')
  await expect(sidebar.getByTestId('media-project-path')).toContainText('media-only-project')
  await page.screenshot({ path: testInfo.outputPath('media-output-video.png') })

  // The two lists stay apart in both directions.
  const listed = await page.evaluate(async () => (await window.piSwitch.media.listProjects()).roots)
  expect(listed.some((root) => root.endsWith('media-only-project'))).toBe(true)
  expect(listed.some((root) => root.endsWith('chat-only-project'))).toBe(false)
  await page.locator('a[href="#/workspace"]').click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('chat-only-project')
  await expect(page.getByText('media-only-project')).toHaveCount(0)

  // Switching tabs keeps the same panel and the same destination.
  await page.locator('a[href="#/media"]').click()
  await page.getByTestId('media-tab-image').click()
  await expect(page.getByTestId('media-sidebar')).toBeVisible()
  await expect(
    page.locator('[data-testid^="media-project-row-"]').filter({ hasText: 'media-only-project' })
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a media project menu opens the instructions editor with that project selected', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  const root = path.join(workspaceRoot, 'media-instructions-project')
  fs.mkdirSync(root, { recursive: true })
  await page.locator('a[href="#/media"]').click()
  await page.getByTestId('media-tab-image').click()
  await electronApp.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, root)
  const sidebar = page.getByTestId('media-sidebar')
  await sidebar.getByTestId('media-import-project').click()
  const project = sidebar
    .locator('[data-testid^="media-project-row-"]')
    .filter({ hasText: 'media-instructions-project' })
  await expect(project).toHaveCount(1)

  // The image and video tabs list the same projects and offer the same action.
  for (const tab of ['media-tab-image', 'media-tab-video']) {
    await page.getByTestId(tab).click()
    await project.click({ button: 'right' })
    const menu = page.getByTestId('media-project-context-menu')
    await expect(menu).toBeVisible()
    await menu.getByTestId('media-project-context-action-instructions').click()
    await expect(page).toHaveURL(/#\/settings\/instructions/)
    await expect(page.getByTestId('agent-settings-instructions')).toContainText(root)
    await page.locator('a[href="#/media"]').click()
  }
})

test('an image generated for a media project lands in its ./generate/image', async ({
  page,
  electronApp,
  workspaceRoot,
  testUserData
}) => {
  const image = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
  const projectRoot = path.join(workspaceRoot, 'media-own-project')
  fs.mkdirSync(projectRoot, { recursive: true })
  const server = createServer(async (request, response) => {
    for await (const _chunk of request) void _chunk
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Image fixture did not bind')
    await page.evaluate(
      async ({ baseUrl, modelId }) => {
        await window.piSwitch.providers.create({
          key: 'media-project-fixture',
          name: 'Media Project Fixture',
          displayName: 'Media Project Fixture',
          protocol: 'openai-completions',
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null,
          baseUrl,
          defaultModelId: modelId
        })
      },
      { baseUrl: `http://127.0.0.1:${address.port}/v1`, modelId: 'gpt-image-1.5' }
    )
    // The media page owns the folder; nothing is imported in Home.
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-image').click()
    await expect(page).toHaveURL(/#\/media\/image$/)
    const studio = page.getByTestId('image-studio')
    await electronApp.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
    }, projectRoot)
    await page.getByTestId('media-sidebar').getByTestId('media-import-project').click()
    const project = page
      .locator('[data-testid^="media-project-row-"]')
      .filter({ hasText: 'media-own-project' })
    await expect(project).toHaveCount(1)
    await expect(project).toHaveAttribute('aria-pressed', 'true')

    await studio.getByRole('button', { name: '选择模型' }).click()
    await page
      .getByTestId('composer-vendor-panel')
      .getByRole('button', { name: 'Media Project Fixture' })
      .hover()
    await page
      .locator('[data-select-cascade-submenu]')
      .getByRole('option', { name: 'gpt-image-1.5' })
      .click()
    await studio.getByTestId('image-studio-prompt').fill('A quiet harbour at dusk')
    await studio.getByTestId('image-studio-generate').click()
    await expect(page.getByTestId('studio-image')).toHaveCount(1)
    const saved = studio.locator('.image-studio__saved')
    await expect(saved).toContainText('已保存到')
    const savedPath = ((await saved.textContent()) ?? '').replace('已保存到 ', '').trim()
    expect(savedPath.startsWith(projectRoot)).toBe(true)
    expect(path.dirname(savedPath)).toBe(path.join(projectRoot, 'generate', 'image'))
    expect(fs.existsSync(savedPath)).toBe(true)
    expect(savedPath.startsWith(testUserData)).toBe(false)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
