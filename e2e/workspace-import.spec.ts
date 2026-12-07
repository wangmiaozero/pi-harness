import { openOverflowPage } from './navigation'
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'
import { IPC_INVOKE } from '../src/shared/ipc/channels'

test('finishing a project draft does not steal focus from an open navigation menu', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  const project = path.join(workspaceRoot, 'focus-project')
  fs.mkdirSync(project)
  await page.locator('a[href="#/workspace"]').click()
  await electronApp.evaluate(({ dialog }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
  }, project)
  const importing = page.getByTestId('workspace-import-project')
  await importing.click()
  const row = page.getByTestId('workspace-project-0')
  await expect(row).toContainText('focus-project')
  await expect(importing).toBeEnabled()
  await page.getByTestId('workspace-new-session').click()
  await expect(page.getByTestId(/^session-row-/)).toHaveCount(1)
  await expect(row).not.toHaveClass(/(?:^|\s)bg-\[var\(--bg-hover\)\](?=\s|$)/)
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
    await page.getByTestId('workspace-new-project-session-0').click()
    await expect
      .poll(() => electronApp.evaluate(() => Boolean((globalThis as any).__releaseDraft)))
      .toBe(true)
    await page.getByTestId('navigation-more').click()
    const menu = page.getByTestId('navigation-more-menu')
    await expect(menu).toBeVisible()
    await electronApp.evaluate(() => (globalThis as any).__releaseDraft())
    // The project becomes active only after the draft operation acknowledges it.
    await expect(row).toHaveClass(/(?:^|\s)bg-\[var\(--bg-hover\)\](?=\s|$)/)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    await expect(menu).toBeVisible()
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-repository-sidebar')).toContainText('focus-project')
  } finally {
    await electronApp.evaluate(() => (globalThis as any).__restoreDraftHandler())
  }
})

for (const kind of ['folders', 'code-workspace', 'mixed'] as const) {
  test(`imports ${kind} as one project with all source folders`, async ({
    page,
    electronApp,
    workspaceRoot
  }) => {
    const roots = ['server', 'blog', 'docs'].map((name) => path.join(workspaceRoot, name))
    for (const root of roots) fs.mkdirSync(root)
    const workspaceFile = path.join(workspaceRoot, 'Combined.code-workspace')
    fs.writeFileSync(
      workspaceFile,
      JSON.stringify({ folders: [{ path: './server' }, { path: './blog' }, { path: './blog' }] })
    )
    const sources =
      kind === 'folders'
        ? [roots[0], roots[1], roots[1]]
        : kind === 'code-workspace'
          ? [workspaceFile]
          : [workspaceFile, roots[2]]
    const names = kind === 'mixed' ? ['server', 'blog', 'docs'] : ['server', 'blog']
    const projectName = kind === 'folders' ? 'server' : 'Combined'
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setViewportSize({ width: 1200, height: 780 })
    await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    const tree = page.getByTestId('workspace-session-tree')
    const groups = tree.getByTestId(/^workspace-project-group-/)
    await expect(groups).toHaveCount(0)

    await electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
    })
    await page.getByTestId('workspace-import-project').click()
    await expect(groups).toHaveCount(0)

    await electronApp.evaluate(({ dialog }, selected) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: selected })
    }, sources)
    await page.getByTestId('workspace-import-project').click()
    await expect(groups).toHaveCount(1)
    await expect(page.getByTestId('workspace-project-0')).toContainText(projectName)
    await expect(tree.getByTestId(/^session-row-/)).toHaveCount(0)
    await expect(tree.getByText('blog', { exact: true })).toHaveCount(0)
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await window.piSwitch.workspace.getActive()).folders.map((folder) => folder.name)
        )
      )
      .toEqual(names)

    // Reimporting does not duplicate either the navigation entry or its source folders.
    await page.getByTestId('workspace-import-project').click()
    await expect(groups).toHaveCount(1)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, `import-${kind}-project.png`)
      })
    }

    await page.reload()
    await page.getByTestId('workspace-section-workspace').click()
    await expect(groups).toHaveCount(1)
    await expect(page.getByTestId('workspace-project-0')).toContainText(projectName)
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    await page.getByTestId('workspace-toggle-files').click()
    await expect(page.getByTestId('workspace-files-unavailable')).toHaveCount(0)
    await expect(page.getByTestId('workspace-file-tree')).toBeVisible()
    // The imported project appears in the workspace-wide Git view.
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-repository-sidebar')).toContainText(projectName)
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()

    await electronApp.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((items: Electron.MenuItemConstructorOptions[]) =>
        ({
          popup(options: { callback?: () => void }) {
            items
              .find((item) => item.id === 'edit')
              ?.click?.({} as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent)
            options.callback?.()
          }
        }) as Electron.Menu) as typeof Menu.buildFromTemplate
    })
    await page.getByTestId('workspace-project-0').click({ button: 'right' })
    const editor = page.getByRole('dialog', { name: /编辑项目|Edit project/ })
    await expect(editor).toBeVisible()
    await expect(editor.getByRole('textbox')).toHaveValue(projectName)
    await expect(editor.getByTestId(/^session-workspace-folder-/)).toHaveCount(names.length)
    for (const [index, name] of names.entries()) {
      await expect(editor.getByTestId(`session-workspace-folder-${index}`)).toContainText(name)
    }
    const primary = editor.getByTestId('session-workspace-folder-0')
    await expect(primary).toContainText(/主目录|Primary/)
    await expect(primary.getByRole('button')).toBeDisabled()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        animations: 'disabled',
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, `import-${kind}-sources.png`)
      })
    }
    await editor.getByRole('button', { name: /取消|Cancel/, exact: true }).click()

    await page.getByTestId('workspace-new-project-session-0').click()
    await expect(page.getByTestId('workspace-project-draft-session-0')).toHaveText(
      /新建会话|New session/
    )
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await window.piSwitch.workspace.getActive()).folders.map((folder) => ({
            name: folder.name,
            role: folder.role
          }))
        )
      )
      .toEqual(names.map((name, index) => ({ name, role: index === 0 ? 'main' : 'reference' })))
    await expect(groups).toHaveCount(1)
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    if (!(await page.getByTestId('workspace-files-panel').isVisible())) {
      await page.getByTestId('workspace-toggle-files').click()
    }
    await expect(page.getByTestId('workspace-files-unavailable')).toHaveCount(0)
    await expect(page.getByTestId('workspace-file-tree')).toBeVisible()
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-repository-sidebar')).toContainText(projectName)
    await page.locator('a[href="#/workspace"]').click()
    expect(errors).toEqual([])
  })
}

test('one button imports a single folder as a project', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  const project = path.join(workspaceRoot, 'solo')
  fs.mkdirSync(project, { recursive: true })
  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-section-workspace').click()
  await electronApp.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, project)
  await page.getByTestId('workspace-import-project').click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('solo')
  await expect(page.getByTestId('composer-editor')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await window.piSwitch.workspace.getActive()).folders.map((folder) => folder.role)
      )
    )
    .toEqual(['main'])
})

test('the empty workspace imports projects from the same entry as the sidebar', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  const project = path.join(workspaceRoot, 'empty-start')
  fs.mkdirSync(project)
  // Without a default workspace folder the workspace view asks for a project first.
  await electronApp.evaluate(({ ipcMain }, channel) => {
    const original = (ipcMain as any)._invokeHandlers.get(channel)
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (...args: any[]) => {
      const result = await original(...args)
      return result.ok ? { ...result, data: { ...result.data, folders: [] } } : result
    })
  }, IPC_INVOKE.workspaceEnsureDefault)
  await page.locator('a[href="#/workspace"]').click()
  const empty = page.getByTestId('workspace-project-required')
  await expect(empty).toBeVisible()
  const importButton = empty.getByTestId('workspace-empty-import')
  const label = (await importButton.textContent())?.trim()
  expect(label).toBeTruthy()
  await expect(page.getByTestId('workspace-import-project')).toHaveAttribute('aria-label', label!)
  // macOS picks folders and workspace files in one dialog; Windows and Linux keep a file entry.
  await expect(empty.getByTestId('workspace-empty-open-workspace')).toHaveCount(
    process.platform === 'darwin' ? 0 : 1
  )

  await electronApp.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, project)
  await importButton.click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('empty-start')
  await expect(empty).toHaveCount(0)
  await expect(page.getByTestId('composer-editor')).toBeVisible()
})

test('a deleted project folder is marked and explained instead of failing every action', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  const project = path.join(workspaceRoot, 'vanished')
  fs.mkdirSync(project)
  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-section-workspace').click()
  await electronApp.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, project)
  await page.getByTestId('workspace-import-project').click()
  await expect(page.getByTestId('workspace-project-0')).toContainText('vanished')
  const composer = page.getByTestId('chat-composer')
  const editor = composer.getByTestId('composer-editor')
  const send = composer.getByRole('button', { name: /发送|Send/, exact: true })
  const missing = page.getByTestId('workspace-project-missing-0')
  const banner = composer.getByTestId('composer-folder-missing')
  await editor.fill('Still there?')
  await expect(send).toBeEnabled()
  await expect(missing).toHaveCount(0)
  await expect(banner).toHaveCount(0)

  fs.rmSync(project, { recursive: true, force: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(missing).toBeVisible()
  await expect(page.getByTestId('workspace-new-project-session-0')).toBeDisabled()
  await expect(banner).toContainText(project)
  await expect(send).toBeDisabled()
  await editor.press('Enter')
  await expect(editor).toHaveText('Still there?')

  fs.mkdirSync(project)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(missing).toHaveCount(0)
  await expect(banner).toHaveCount(0)
  await expect(send).toBeEnabled()
})
