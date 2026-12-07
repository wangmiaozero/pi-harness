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
    await expect(sidebar.getByTestId('media-project-section')).toBeVisible()
    await expect(page.locator('[data-testid^="workspace-section-"]')).toHaveCount(0)
    // Default: a new session writes to the default media folder.
    await expect(sidebar.getByTestId('media-session-target')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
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
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('the media output panel lists projects imported in Home and switches the destination', async ({
  page,
  electronApp,
  workspaceRoot
}, testInfo) => {
  const projectRoot = path.join(workspaceRoot, 'media-output-nav')
  fs.mkdirSync(projectRoot, { recursive: true })
  // Import the project in Home: that alone must be enough for generated media.
  await page.locator('a[href="#/workspace"]').click()
  await electronApp.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, projectRoot)
  await page.getByTestId('workspace-import-project').click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('media-output-nav')
  // Wait until Main sees the imported folder as a known project, so the media
  // panel below is not racing the import's disk flush.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await window.piSwitch.media.listProjects()).roots.some((root) =>
          root.endsWith('media-output-nav')
        )
      )
    )
    .toBe(true)
  await page.locator('a[href="#/media"]').click()
  await expect(page).toHaveURL(/#\/media\//)
  await page.getByTestId('media-tab-video').click()

  const studio = page.getByTestId('video-studio')
  await expect(studio).toBeVisible()
  const sidebar = page.getByTestId('media-sidebar')
  const project = sidebar
    .locator('[data-testid^="media-project-row-"]')
    .filter({ hasText: 'media-output-nav' })
  await expect(project).toHaveCount(1)
  await project.click()
  await expect(project).toHaveAttribute('aria-pressed', 'true')
  await expect(sidebar.getByTestId('media-project-path')).toContainText('media-output-nav')
  await page.screenshot({ path: testInfo.outputPath('media-output-video.png') })

  // Switching tabs keeps the same panel and the same destination.
  await page.getByTestId('media-tab-image').click()
  await expect(page.getByTestId('media-sidebar')).toBeVisible()
  await expect(
    page.locator('[data-testid^="media-project-row-"]').filter({ hasText: 'media-output-nav' })
  ).toHaveAttribute('aria-pressed', 'true')
})

test('an image generated for a project imported in Home lands in its ./generate/image', async ({
  page,
  electronApp,
  workspaceRoot,
  testUserData
}) => {
  const image = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
  const projectRoot = path.join(workspaceRoot, 'media-home-project')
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
          key: 'home-project-fixture',
          name: 'Home Project Fixture',
          displayName: 'Home Project Fixture',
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
    // Only Home imports the folder; the media page adds nothing of its own.
    await page.locator('a[href="#/workspace"]').click()
    await electronApp.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
    }, projectRoot)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('workspace-project-0')).toContainText('media-home-project')
    await page.locator('a[href="#/media"]').click()
    await expect(page).toHaveURL(/#\/media\/image$/)

    const studio = page.getByTestId('image-studio')
    const project = page
      .locator('[data-testid^="media-project-row-"]')
      .filter({ hasText: 'media-home-project' })
    await expect(project).toHaveCount(1)
    await project.click()
    await expect(project).toHaveAttribute('aria-pressed', 'true')

    await studio.getByRole('button', { name: '选择模型' }).click()
    await page
      .getByTestId('composer-vendor-panel')
      .getByRole('button', { name: 'Home Project Fixture' })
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
