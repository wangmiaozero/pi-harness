import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test } from './fixtures'

test('the Video sidebar manages its own temporary sessions', async ({ page }) => {
  await page.locator('a[href="#/media"]').click()
  await page.getByTestId('media-tab-video').click()
  const sidebar = page.getByTestId('media-sidebar')
  await expect(sidebar.getByTestId('media-refresh')).toBeVisible()
  await expect(sidebar.getByTestId('media-sidebar-search')).toBeVisible()
  await expect(sidebar.getByTestId('media-session-section')).toBeVisible()
  const rows = sidebar.locator('[data-testid^="media-session-row-"]')
  await sidebar.getByTestId('media-new-session').click()
  await expect(rows).toHaveCount(2)
  await sidebar.locator('[data-testid^="media-session-delete-"]').first().click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toHaveAttribute('aria-pressed', 'true')
  await sidebar.getByTestId('media-new-session').click()
  await expect(rows).toHaveCount(2)
  const clearSessions = sidebar.getByTestId('media-session-clear')
  await expect(clearSessions).toHaveAttribute('aria-label', '清空全部临时会话')
  await clearSessions.click()
  await expect(rows).toHaveCount(0)
  await expect(clearSessions).toHaveCount(0)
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
  // A folder imported for chat must not become a video destination.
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
  await page.getByTestId('media-tab-video').click()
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
  await page.getByTestId('media-tab-video').click()
  await electronApp.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
  }, root)
  const sidebar = page.getByTestId('media-sidebar')
  await sidebar.getByTestId('media-import-project').click()
  const project = sidebar
    .locator('[data-testid^="media-project-row-"]')
    .filter({ hasText: 'media-instructions-project' })
  await expect(project).toHaveCount(1)

  await project.click({ button: 'right' })
  const menu = page.getByTestId('media-project-context-menu')
  await expect(menu).toBeVisible()
  await menu.getByTestId('media-project-context-action-instructions').click()
  await expect(page).toHaveURL(/#\/settings\/instructions/)
  await expect(page.getByTestId('agent-settings-instructions')).toContainText(root)
})

test('Images saves to its own folder even while a video project is selected', async ({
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
    await page.reload()
    // The media page owns the folder. Nothing is imported in Home.
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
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

    await page.locator('a[href="#/images"]').click()
    await expect(studio).toBeVisible()
    await expect(page.getByTestId('media-sidebar')).toHaveCount(0)
    await studio.getByRole('button', { name: '选择模型' }).click()
    await page
      .locator('[data-select-cascade-group]')
      .filter({ hasText: 'Media Project Fixture' })
      .hover()
    await page
      .locator('[data-select-cascade-submenu]')
      .getByRole('option', { name: 'gpt-image-1.5' })
      .click()
    await studio.getByTestId('image-studio-prompt').fill('A quiet harbour at dusk')
    await studio.getByTestId('image-studio-generate').click()
    await expect(page.getByTestId('image-editor-canvas').getByRole('img')).toBeVisible()
    const directory = path.join(testUserData, 'generate', 'image')
    expect(fs.readdirSync(directory)).toHaveLength(1)
    expect(fs.readFileSync(path.join(directory, fs.readdirSync(directory)[0]!))).toEqual(image)
    expect(fs.existsSync(path.join(projectRoot, 'generate', 'image'))).toBe(false)
    await page.locator('a[href="#/media"]').click()
    await expect(page.getByTestId('prompt-studio')).toBeVisible()
    await page.getByTestId('media-tab-video').click()
    await expect(project).toHaveAttribute('aria-pressed', 'true')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
