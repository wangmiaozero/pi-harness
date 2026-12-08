import { openOverflowPage } from './navigation'
import path from 'node:path'
import fs from 'node:fs'
import { IPC_INVOKE } from '../src/shared/ipc/channels'
import catalog from '../src/main/runtime/catalog.json' with { type: 'json' }
import { test, expect } from './fixtures'
import { seedWorkspaceSession as seedSession, verifyFileEditing } from './workspace-fixtures'

test.use({ themePacks: true })

const { version: APP_VERSION } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
  version: string
}

test.describe('Pi-Harness smoke', () => {
  test('launches without an overview rail item and lands in settings overview', async ({
    page
  }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    // Overview now lives inside Settings; the icon rail must not offer it.
    await expect(page.locator('a[href="#/"]')).toHaveCount(0)
    await expect(
      page.getByTestId('app-navigation-rail').getByRole('link', { name: /首页|Home/ })
    ).toBeVisible()
    await expect(page.getByTestId('navigation-settings')).toBeVisible()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
  })

  test('Pi maintenance selects one installation and skips the chooser when only bundled Pi exists', async ({
    page,
    electronApp
  }) => {
    const environment = await page.evaluate(() => window.piSwitch.pi.detect())
    await expect(
      page.evaluate(() => window.piSwitch.pi.reinstall({ cliPath: '/tmp/pi' } as never))
    ).rejects.toThrow('Invalid Pi installation')
    await electronApp.evaluate(
      ({ ipcMain }, { channels, environment, bundledVersion }) => {
        const state = Object.assign(globalThis, {
          piMaintenanceFixture: { terminalInstalled: true, calls: [] as [string, unknown][] }
        }).piMaintenanceFixture
        for (const channel of Object.values(channels)) ipcMain.removeHandler(channel)
        ipcMain.handle(channels.piDetect, () => ({
          ok: true,
          data: {
            ...environment,
            installed: true,
            version: bundledVersion,
            piStatus: 'ready',
            state: 'ready'
          }
        }))
        ipcMain.handle(channels.piGetTerminalInstallation, () => ({
          ok: true,
          data: state.terminalInstalled ? { cliPath: '/terminal/pi', version: '0.8.0' } : null
        }))
        function result(action: 'update' | 'install', target: unknown) {
          state.calls.push([action, target])
          return {
            ok: true,
            data: {
              ok: true,
              action,
              previousVersion: '0.8.0',
              currentVersion: bundledVersion,
              latestVersion: null,
              message: 'Pi verified',
              log: ''
            }
          }
        }
        ipcMain.handle(channels.piUpdate, (_event, _force: unknown, target: unknown) =>
          result('update', target)
        )
        ipcMain.handle(channels.piReinstall, (_event, target: unknown) => result('install', target))
      },
      {
        channels: {
          piDetect: IPC_INVOKE.piDetect,
          piGetTerminalInstallation: IPC_INVOKE.piGetTerminalInstallation,
          piUpdate: IPC_INVOKE.piUpdate,
          piReinstall: IPC_INVOKE.piReinstall
        },
        environment,
        bundledVersion: catalog.pi.version
      }
    )
    const getCalls = () =>
      electronApp.evaluate(
        () =>
          (
            globalThis as typeof globalThis & {
              piMaintenanceFixture: { calls: [string, string][] }
            }
          ).piMaintenanceFixture.calls
      )

    await page.getByTestId('navigation-settings').click()
    await page.getByTestId('settings-section-overview').click()
    await page
      .getByRole('button', { name: /^(刷新|Refresh)$/ })
      .first()
      .click()
    const update = /^(更新 Pi|Update Pi)$/
    const reinstall = /^(重新安装 Pi|Reinstall Pi)$/
    const bundled = /Pi-Harness 内置的 Pi|Pi bundled with Pi-Harness/
    const terminal = /电脑上的 Pi|Pi on this computer/
    const updateDialog = page.getByRole('dialog', { name: update })
    const reinstallDialog = page.getByRole('dialog', { name: reinstall })

    await page.getByRole('button', { name: update }).click()
    await updateDialog.getByRole('button', { name: /^(取消|Cancel)$/ }).click()
    await expect(updateDialog).toBeHidden()
    expect(await getCalls()).toEqual([])

    await page.getByRole('button', { name: update }).click()
    await expect(updateDialog.getByRole('button', { name: bundled })).toBeVisible()
    await expect(updateDialog.getByText('/terminal/pi')).toBeVisible()
    await updateDialog.getByRole('button', { name: terminal }).click()
    await expect.poll(getCalls).toEqual([['update', 'terminal']])

    await page.getByRole('button', { name: reinstall }).click()
    await expect(reinstallDialog.getByRole('button', { name: terminal })).toBeVisible()
    await reinstallDialog.getByRole('button', { name: bundled }).click()
    await expect.poll(getCalls).toEqual([
      ['update', 'terminal'],
      ['install', 'bundled']
    ])

    await electronApp.evaluate(() => {
      ;(
        globalThis as typeof globalThis & { piMaintenanceFixture: { terminalInstalled: boolean } }
      ).piMaintenanceFixture.terminalInstalled = false
    })
    await page.getByRole('button', { name: update }).click()
    await expect.poll(getCalls).toHaveLength(3)
    await expect(updateDialog).toBeHidden()
    await page.getByRole('button', { name: reinstall }).click()
    await expect.poll(getCalls).toEqual([
      ['update', 'terminal'],
      ['install', 'bundled'],
      ['update', 'bundled'],
      ['install', 'bundled']
    ])
    await expect(reinstallDialog).toBeHidden()
  })

  test('navigates every primary page with the default mascot hidden', async ({
    electronApp,
    page
  }) => {
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1869, height: 1050 })
    }
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(() => page.evaluate(async () => (await window.piSwitch.settings.get()).theme))
      .toBe('soft-light')
    await expect
      .poll(() => electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('light')
    await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
    await expect
      .poll(() => electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('light')
    await page.evaluate(() => window.piSwitch.settings.set({ theme: 'dark' }))
    await expect
      .poll(() => electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('dark')
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }

    await page.evaluate(async () => {
      const sessionProjects = (await window.piSwitch.sessions.list())
        .map((session) => session.projectKey)
        .filter((projectKey): projectKey is string => Boolean(projectKey))
      localStorage.setItem(
        'pi-harness.workspace.v1',
        JSON.stringify({
          projectKey: null,
          pickedCwd: null,
          projectRoots: [],
          removedProjectKeys: [...new Set(sessionProjects)],
          tabs: [],
          activeTabId: null
        })
      )
    })
    await page.locator('a[href="#/workspace"]').click()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
    await expect(page.locator('main aside')).toBeVisible()
    await expect(page.getByTestId('workspace-project-required')).toHaveCount(0)
    await expect(page.getByTestId('workspace-section-workspace')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(page.getByTestId('workspace-section-workspace')).toHaveText(/工作区|Workspace/)
    await expect(page.getByTestId('workspace-section-projects')).toHaveCount(0)
    await expect(page.getByTestId('workspace-section-sessions')).toHaveCount(0)
    await expect(page.getByTestId('workspace-draft-session')).toBeVisible()
    await expect(page.getByTestId('workspace-project-0')).toHaveCount(0)
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    await expect(page.getByTestId('workspace-import-project')).not.toHaveAttribute(
      'aria-haspopup',
      /.+/
    )
    await expect(page.getByTestId('workspace-import-menu')).toHaveCount(0)
    await page.getByTestId('workspace-refresh').click()
    await expect(page.getByTestId('workspace-refresh')).toBeEnabled()
    await expect(page.getByTestId('workspace-toggle-files')).toBeVisible()
    await expect(page.getByTestId('workspace-section-files')).toHaveCount(0)
    await expect(page.getByTestId('workspace-tabs')).toHaveCount(0)
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    const workspaceSidebar = page.getByTestId('workspace-sidebar')
    await workspaceSidebar.evaluate((element) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(['project'], 'project-folder'))
      element.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }))
    })
    await expect(page.getByTestId('project-drop-overlay')).toBeVisible()
    await workspaceSidebar.dispatchEvent('dragleave')
    await expect(page.getByTestId('project-drop-overlay')).toHaveCount(0)
    await page.getByTestId('workspace-toggle-files').click()
    // The managed default workspace is a real folder, so the tree lists it without a session.
    await expect(page.getByTestId('workspace-files-unavailable')).toHaveCount(0)
    await expect(page.getByTestId('workspace-file-tree')).toBeVisible()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-default.png')
      })
    }
    await page.getByTestId('workspace-section-tools').click()
    const harnessConsole = page.getByTestId('harness-console')
    await expect(harnessConsole).toBeVisible()
    await expect(page.getByText(/尚未选择会话|No session selected/)).toBeVisible()
    await expect(page.getByTestId('workspace-tabs')).toBeHidden()
    await expect(
      page.locator('#titlebar-workspace-actions').getByTestId('workspace-toggle-files')
    ).toBeVisible()
    await expect(page.getByTestId('workspace-section-tools')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    const [workspaceMainBox, harnessConsoleBox] = await Promise.all([
      page.getByTestId('workspace-main').boundingBox(),
      harnessConsole.boundingBox()
    ])
    expect(harnessConsoleBox!.x).toBe(workspaceMainBox!.x)
    expect(harnessConsoleBox!.width).toBe(workspaceMainBox!.width)
    expect(harnessConsoleBox!.y).toBeGreaterThan(workspaceMainBox!.y)
    expect(harnessConsoleBox!.y + harnessConsoleBox!.height).toBeCloseTo(
      workspaceMainBox!.y + workspaceMainBox!.height,
      0
    )
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-harness-mode.png')
      })
    }
    await page.getByTestId('workspace-section-workspace').click()
    await expect(page.getByTestId('harness-console')).toHaveCount(0)
    await expect(page.getByTestId('chat-window')).toBeVisible()
    await expect(page.getByTestId('workspace-toggle-files')).toBeVisible()

    await page.locator('a[href="#/models"]').click()
    await expect(page.locator('a[href="#/providers"]')).toHaveCount(0)
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
    // Every configured provider stays selectable, so the only switches are the gateway toggles.
    await expect(page.getByTestId('provider-row')).toHaveCount(2)
    const gatewaySwitches = page.getByTestId('provider-gateway-switch')
    await expect(gatewaySwitches).toHaveCount(2)
    await expect(gatewaySwitches.first()).toHaveAttribute('aria-checked', 'false')
    await expect(gatewaySwitches.last()).toHaveAttribute('aria-checked', 'false')
    await expect(
      page.locator('main [role="switch"]:not([data-testid="provider-gateway-switch"])')
    ).toHaveCount(0)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'model-management-providers.png')
      })
    }

    await page.getByTestId('provider-tab-models').click()
    await expect(page.locator('h1').filter({ hasText: /模型|Models/ })).toBeVisible()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'model-management-models.png')
      })
    }

    await page.locator('a[href="#/settings"]').click()
    await expect(page.locator('h1').filter({ hasText: /通用|General/ })).toBeVisible()
    await expect(page.getByTestId('settings-layout')).toBeVisible()
    await expect(page.getByTestId('settings-version')).toContainText('Pi-Harness')
    await expect(page.getByTestId('settings-version')).toContainText(APP_VERSION)
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'settings-home.png')
      })
    }

    await expect(page.locator('a[href="#/config"]')).toHaveCount(0)
    await expect(page.locator('a[href="#/diagnostics"]')).toHaveCount(0)
    await page.getByTestId('settings-section-config').click()
    await expect(page.getByText(/models\.json/i).first()).toBeVisible()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)

    await openOverflowPage(page, 'skills')
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)

    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-diagnostics').click()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)

    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-overview').click()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('restores the default chat, reacts to project import, and hides Git without a session', async ({
    page,
    electronApp,
    workspaceRoot
  }) => {
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1200, height: 780 })
      await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
    const draftRoot = path.resolve(import.meta.dirname, '../fixtures')
    await page.evaluate(
      async ({ root }) => {
        await window.piSwitch.workspace.allowRoot(root)
        localStorage.setItem(
          'pi-harness.workspace.v1',
          JSON.stringify({
            projectKey: null,
            pickedCwd: root,
            projectRoots: [root],
            tabs: [
              {
                id: 'harness',
                kind: 'harness',
                title: 'Harness 控制台',
                closable: true
              }
            ],
            activeTabId: 'harness'
          })
        )
      },
      { root: draftRoot }
    )

    await page.locator('a[href="#/workspace"]').click()
    await expect(page.getByTestId('harness-console')).toHaveCount(0)
    await expect(page.getByTestId('workspace-tabs')).toHaveCount(0)
    await page.getByTestId('workspace-section-tools').click()
    await expect(page.getByTestId('harness-console')).toBeVisible()
    await expect(page.getByText(/尚未选择会话|No session selected/)).toBeVisible()
    await page.getByTestId('workspace-section-workspace').click()
    await expect(page.getByTestId('harness-console')).toHaveCount(0)
    const sessionTree = page.getByTestId('workspace-session-tree')
    await expect(sessionTree.getByText('fixtures', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('workspace-project-0')).toHaveCount(0)
    await expect(page.getByTestId('workspace-section-workspace')).toHaveText(/工作区|Workspace/)

    // Git is a standalone route that reads every workspace project.
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-no-projects')).toBeVisible()
    await page.locator('a[href="#/workspace"]').click()

    const importedProject = path.join(workspaceRoot, 'explicit-project')
    fs.mkdirSync(importedProject, { recursive: true })
    await electronApp.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    }, importedProject)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('workspace-project-0')).toContainText('explicit-project')
    await expect(sessionTree.getByText(/待创建会话|Pending session/)).toHaveCount(0)
    await expect(sessionTree.locator('[data-testid^="session-row-"]')).toHaveCount(0)

    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-imported-project.png')
      })
    }

    // Explicit project entries survive restart, but cannot restore a phantom session or Git source.
    await page.reload()
    await page.getByTestId('workspace-section-workspace').click()
    await expect(page.getByTestId('workspace-project-0')).toContainText('explicit-project')
    await expect(page.getByTestId('workspace-draft-session')).toBeVisible()
    await page.getByTestId('workspace-toggle-files').click()
    await expect(page.getByTestId('workspace-files-unavailable')).toHaveCount(0)
    await expect(page.getByTestId('workspace-file-tree')).toBeVisible()
    // The imported project shows up in the workspace-wide Git view without a session.
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-repository-sidebar')).toContainText('explicit-project')
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()
    await electronApp.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) =>
        ({
          popup: (options: { callback?: () => void }) => {
            template
              .find((item) => item.id === 'remove')
              ?.click?.({} as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent)
            options.callback?.()
          }
        }) as Electron.Menu) as typeof Menu.buildFromTemplate
    })
    await page.getByTestId('workspace-project-0').click({ button: 'right' })
    await page
      .getByRole('dialog', { name: /删除项目|Delete project/ })
      .getByRole('button', { name: /删除|Delete/, exact: true })
      .click()
    await expect(page.getByTestId('workspace-project-0')).toHaveCount(0)
    // Removing the workspace project removes it from the Git view as well.
    await openOverflowPage(page, 'git')
    await expect(page.getByTestId('git-no-projects')).toBeVisible()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-git-empty.png')
      })
    }
  })

  test('groups conversations under projects when importing projects and workspaces', async ({
    page,
    electronApp,
    piAgentDir,
    workspaceRoot
  }) => {
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1200, height: 780 })
      await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })

    const projectA = path.join(workspaceRoot, 'import-a')
    const projectB = path.join(workspaceRoot, 'import-b')
    const projectC = path.join(workspaceRoot, 'import-c')
    for (const dir of [projectA, projectB, projectC]) fs.mkdirSync(dir, { recursive: true })
    const sessionA1 = '01a026a4-0796-73ff-990a-a2be2198354a'
    const sessionA2 = '01a026a4-0796-73ff-990a-a2be2198354b'
    const sessionB = '01a026a4-0796-73ff-990a-a2be2198354c'
    seedSession(piAgentDir, projectA, sessionA1, `Session ${sessionA1}`)
    seedSession(piAgentDir, projectA, sessionA2, `Session ${sessionA2}`)
    seedSession(piAgentDir, projectB, sessionB, `Session ${sessionB}`)

    await page.evaluate(() => localStorage.removeItem('pi-harness.workspace.v1'))
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()
    const tree = page.getByTestId('workspace-session-tree')
    await expect(tree).toBeVisible()

    const pickDirectory = (dir: string) =>
      electronApp.evaluate(({ dialog }, picked) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
      }, dir)

    await pickDirectory(projectA)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    await expect(page.getByTestId('workspace-project-0')).toContainText('import-a')
    await expect(page.getByTestId('workspace-draft-session')).toHaveCount(0)
    const groupA = page.getByTestId('workspace-project-group-0')
    await expect(groupA.getByTestId(`session-row-${sessionA1}`)).toBeVisible()
    await expect(groupA.getByTestId(`session-row-${sessionA2}`)).toBeVisible()
    await expect(groupA.getByTestId(`session-row-${sessionB}`)).toHaveCount(0)
    await expect(tree.getByTestId(`session-row-${sessionB}`)).toBeVisible()

    await pickDirectory(projectB)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('workspace-project-1')).toContainText('import-b')
    await expect(tree.getByTestId(`session-row-${sessionB}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionA1}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionA2}`)).toBeVisible()

    // A session created on disk after launch shows up right after import, without a manual refresh.
    const sessionC = '01a026a4-0796-73ff-990a-a2be2198354d'
    seedSession(piAgentDir, projectC, sessionC, `Session ${sessionC}`)
    await pickDirectory(projectC)
    await page.getByTestId('workspace-import-project').click()
    await expect(tree.getByTestId(`session-row-${sessionC}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionA1}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionA2}`)).toBeVisible()

    // Importing a project never filters the complete Codex-style session list.
    const projectD = path.join(workspaceRoot, 'import-d')
    fs.mkdirSync(projectD, { recursive: true })
    await pickDirectory(projectD)
    await page.getByTestId('workspace-import-project').click()
    await expect(tree.getByTestId(`session-row-${sessionA1}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionB}`)).toBeVisible()
    await expect(tree.getByTestId(`session-row-${sessionC}`)).toBeVisible()
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()

    // Clicking a project opens one of its conversations instead of starting a new one.
    await page.getByTestId('workspace-project-1').click()
    await expect
      .poll(() =>
        page.evaluate(
          () => JSON.parse(localStorage.getItem('pi-harness.workspace.v1') ?? '{}').activeTabId
        )
      )
      .toBe(`chat:${sessionB}`)
    // The new conversation stays under the project it was started for.
    await expect(
      tree.locator(
        '[data-testid="workspace-project-group-1"] [data-testid^="workspace-project-draft-session-"]'
      )
    ).toHaveCount(0)

    const projectE = path.join(workspaceRoot, 'import-e')
    fs.mkdirSync(projectE, { recursive: true })
    await pickDirectory(projectE)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('workspace-project-3')).toContainText('import-d')
    await expect(page.getByTestId('workspace-project-4')).toContainText('import-e')
    await expect(tree.getByText(/待创建会话|Pending session/)).toHaveCount(0)

    const workspaceFile = path.join(workspaceRoot, 'combined.code-workspace')
    fs.writeFileSync(
      workspaceFile,
      JSON.stringify({ folders: [{ path: projectD }, { path: projectE }] })
    )
    await pickDirectory(workspaceFile)
    await page.getByTestId('workspace-import-project').click()
    await expect(tree.locator('[data-testid^="workspace-project-group-"]')).toHaveCount(5)
    await expect(page.getByTestId('workspace-project-3')).toContainText('combined')
    // A previously imported standalone project is not removed when used as a source folder.
    await expect(page.getByTestId('workspace-project-4')).toContainText('import-e')
    await expect
      .poll(() =>
        page.evaluate(async () => (await window.piSwitch.workspace.getActive()).folders.length)
      )
      .toBe(2)

    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-project-tree.png')
      })
    }

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('edits project sources for new chats and keeps existing session attachments isolated', async ({
    page,
    electronApp,
    piAgentDir,
    workspaceRoot
  }) => {
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1869, height: 1050 })
      await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
    const primary = path.join(workspaceRoot, 'session-primary')
    const secondary = path.join(workspaceRoot, 'session-secondary')
    const added = path.join(workspaceRoot, 'session-added')
    for (const dir of [primary, secondary, added]) fs.mkdirSync(dir, { recursive: true })
    const sessionId = '01a026a4-0796-73ff-990a-a2be2198354e'
    seedSession(piAgentDir, primary, sessionId, 'Multi-project session')

    await page.evaluate(
      async ({ selectedSessionId, primaryRoot, secondaryRoot }) => {
        await window.piSwitch.workspace.allowRoot(primaryRoot)
        await window.piSwitch.workspace.allowRoot(secondaryRoot)
        await window.piSwitch.workspace.bindSession(
          selectedSessionId,
          `session:${selectedSessionId}`,
          [
            { id: primaryRoot, path: primaryRoot, role: 'main' },
            { id: secondaryRoot, path: secondaryRoot, role: 'reference' }
          ],
          primaryRoot
        )
      },
      { selectedSessionId: sessionId, primaryRoot: primary, secondaryRoot: secondary }
    )

    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()
    await page.getByTestId('workspace-refresh').click()
    const sessionRow = page.getByTestId(`session-row-${sessionId}`)
    await expect(sessionRow).toContainText('Multi-project session')
    await expect(page.locator(`[data-testid^="session-project-${sessionId}-"]`)).toHaveCount(2)
    await sessionRow.getByRole('button', { name: 'Multi-project session' }).click()
    await page.getByTestId('workspace-section-tools').click()
    const harnessConsole = page.getByTestId('harness-console')
    await expect(harnessConsole).toBeVisible()
    await expect(page.getByTestId('workspace-tabs')).toBeHidden()
    await expect(
      page.locator('#titlebar-workspace-actions').getByTestId('workspace-toggle-files')
    ).toBeVisible()
    const [workspaceMainBox, harnessConsoleBox] = await Promise.all([
      page.getByTestId('workspace-main').boundingBox(),
      harnessConsole.boundingBox()
    ])
    expect(harnessConsoleBox!.x).toBe(workspaceMainBox!.x)
    expect(harnessConsoleBox!.width).toBe(workspaceMainBox!.width)
    expect(harnessConsoleBox!.y).toBeGreaterThan(workspaceMainBox!.y)
    expect(harnessConsoleBox!.y + harnessConsoleBox!.height).toBeCloseTo(
      workspaceMainBox!.y + workspaceMainBox!.height,
      0
    )
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-harness-session.png')
      })
    }
    await page.getByTestId('workspace-section-workspace').click()
    await expect(page.getByTestId('workspace-tabs')).toHaveCount(0)
    await expect(page.getByTestId(`session-row-${sessionId}`)).toContainText(
      'Multi-project session'
    )

    await electronApp.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) =>
        ({
          popup: (options: { callback?: () => void }) => {
            const item = template.find((candidate) =>
              ['编辑', 'Edit'].includes(String(candidate.label))
            )
            item?.click?.({} as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent)
            options.callback?.()
          }
        }) as Electron.Menu) as typeof Menu.buildFromTemplate
    })
    await page.getByTestId('workspace-project-0').click({ button: 'right' })

    const editor = page.getByRole('dialog', { name: /编辑项目|Edit project/ })
    await expect(editor).toBeVisible()
    await expect(editor.getByTestId(/^session-workspace-folder-/)).toHaveCount(2)
    await electronApp.evaluate(({ dialog }, selected) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] })
    }, added)
    await editor.getByTestId('session-workspace-add-folder').click()
    await expect(editor.getByText('session-added', { exact: true })).toBeVisible()
    await editor
      .getByRole('button', { name: /移除: session-secondary|Remove: session-secondary/ })
      .click()
    await expect(editor.getByText('session-secondary', { exact: true })).toHaveCount(0)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'session-workspace-editor.png')
      })
    }
    await editor.getByTestId('session-workspace-save').click()
    await expect(editor).toHaveCount(0)
    await expect(page.locator(`[data-testid^="session-project-${sessionId}-"]`)).toHaveCount(2)
    await expect(page.getByTestId(`session-project-${sessionId}-1`)).toContainText(
      'session-secondary'
    )

    await page.getByTestId('workspace-new-project-session-0').click()
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await window.piSwitch.workspace.getActive())?.folders.map((folder) => folder.name)
        )
      )
      .toEqual(['session-primary', 'session-added'])
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    // Session attachments stay under their session; creating another chat cannot promote them to projects.
    await expect(
      page.getByTestId('workspace-session-tree').getByTestId(/^workspace-project-group-/)
    ).toHaveCount(1)
    await expect(page.getByTestId('workspace-project-draft-session-0')).toBeVisible()
    // Opening a different project drops an untouched new conversation from the list.
    await sessionRow.click()
    await expect(page.getByTestId('workspace-project-draft-session-0')).toHaveCount(0)

    await electronApp.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((template: Electron.MenuItemConstructorOptions[]) =>
        ({
          popup: (options: { callback?: () => void }) => {
            const item = template.find((candidate) =>
              ['移除', 'Remove'].includes(String(candidate.label))
            )
            item?.click?.({} as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent)
            options.callback?.()
          }
        }) as Electron.Menu) as typeof Menu.buildFromTemplate
    })
    await page.getByTestId(`session-project-${sessionId}-1`).click({ button: 'right' })
    const confirm = page.getByRole('dialog', { name: /移除|Remove/ })
    await confirm.getByRole('button', { name: /移除|Remove/, exact: true }).click()
    await expect(page.locator(`[data-testid^="session-project-${sessionId}-"]`)).toHaveCount(0)
    await expect(sessionRow).toBeVisible()
  })

  test('opens only the selected session project in the Workspace code viewer', async ({
    page,
    piAgentDir
  }) => {
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1200, height: 780 })
      await page.evaluate(() => window.piSwitch.settings.set({ theme: 'light' }))
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })

    const fixtureRoot = path.resolve(import.meta.dirname, '../fixtures')
    const sessionId = '01a026a4-0796-73ff-990a-a2be2198353c'
    seedSession(piAgentDir, fixtureRoot, sessionId)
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
                title: 'Fixture session',
                sessionId: selectedSessionId,
                closable: false
              }
            ],
            activeTabId: `chat:${selectedSessionId}`
          })
        )
      },
      { root: fixtureRoot, selectedSessionId: sessionId }
    )

    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-section-workspace').click()
    const projectTree = page.getByTestId('workspace-session-tree')
    await expect(projectTree.getByText('fixtures', { exact: true })).toBeVisible()
    await expect(page.getByTestId('workspace-toggle-files')).toBeVisible()
    // Restoring a real selected session enables new chat after hydration completes.
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-selected-session.png')
      })
    }
    const composer = page.getByTestId('composer-editor')
    await expect(composer).toBeVisible()
    await expect(page.getByTestId('workspace-mascot')).toHaveCount(0)
    await composer.focus()
    const modelSelect = page.getByTestId('workspace-model-select').getByRole('button')
    await modelSelect.click()
    const pickerPanel = page.getByTestId('composer-model-panel')
    await expect(pickerPanel).toHaveAttribute('data-recommended', 'true')
    await expect(pickerPanel.getByRole('listbox')).toBeVisible()
    await pickerPanel.getByRole('button', { name: '全部提供商' }).click()
    const vendorMenu = page.locator('[data-select-cascade-group]').first()
    const modelPanel = page.getByRole('listbox')
    await expect(vendorMenu).toBeVisible()
    await vendorMenu.hover()
    await expect(modelPanel).toBeVisible()
    const vendorPanel = page
      .locator('.ui-select-menu')
      .filter({ has: page.locator('[data-select-cascade-group]') })
    const [modelSelectBox, vendorPanelBox] = await Promise.all([
      modelSelect.boundingBox(),
      vendorPanel.boundingBox()
    ])
    expect(modelSelectBox).not.toBeNull()
    expect(vendorPanelBox).not.toBeNull()
    expect(
      Math.abs(modelSelectBox!.y - (vendorPanelBox!.y + vendorPanelBox!.height))
    ).toBeLessThanOrEqual(16)
    await page.keyboard.press('Escape')
    await expect(modelPanel).toBeHidden()
    const agentAura = page.getByTestId('agent-aura-glow')
    await expect(agentAura).toHaveClass(/opacity-0/)
    await expect(agentAura.locator('canvas')).toHaveCount(0)
    await expect
      .poll(() =>
        agentAura.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          return (
            Math.abs(rect.left) < 1 &&
            Math.abs(rect.top) < 1 &&
            Math.abs(rect.width - window.innerWidth) < 1 &&
            Math.abs(rect.height - window.innerHeight) < 1
          )
        })
      )
      .toBe(true)

    const chatScroller = page.getByTestId('chat-scroller')
    await chatScroller.evaluate((element) => {
      const filler = document.createElement('div')
      filler.dataset.scrollTestFiller = ''
      filler.style.height = '2000px'
      element.firstElementChild?.appendChild(filler)
    })
    await expect
      .poll(() =>
        chatScroller.evaluate(
          (element) => element.scrollHeight - element.clientHeight - element.scrollTop
        )
      )
      .toBeLessThanOrEqual(1)
    await page.getByTestId('chat-scroll-top').click()
    await expect
      .poll(() => chatScroller.evaluate((element) => element.scrollTop))
      .toBeLessThanOrEqual(1)
    await expect(page.getByTestId('chat-scroll-bottom')).toBeVisible()
    await page.getByTestId('chat-scroll-bottom').click()
    await expect
      .poll(() =>
        chatScroller.evaluate(
          (element) => element.scrollHeight - element.clientHeight - element.scrollTop
        )
      )
      .toBeLessThanOrEqual(1)
    await chatScroller.evaluate((element) => {
      element.querySelector('[data-scroll-test-filler]')?.remove()
    })

    await page.getByTestId('workspace-toggle-files').click()
    await expect(projectTree).toBeVisible()
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    await expect(agentAura).toHaveClass(/opacity-0/)
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(
          process.env.PI_HARNESS_DESIGN_QA_DIR,
          'workspace-selected-session-files.png'
        )
      })
    }
    await page.getByRole('button', { name: 'code-preview.html', exact: true }).click()

    const code = page.getByTestId('file-code-view')
    await expect(code).toBeVisible()
    await expect(code.locator('.cm-content')).toContainText('const answer = 42')
    await expect(code.locator('.cm-gutterElement')).not.toHaveCount(0)
    await expect(page.getByText(/15 行|15 lines/)).toBeVisible()

    await page.getByTestId('workspace-files-mode-tree').click()
    await page
      .getByTestId('workspace-file-tree')
      .getByRole('button', { name: 'README.md', exact: true })
      .click()
    const tabs = page.getByTestId('workspace-file-tabs')
    await tabs
      .getByRole('button', { name: 'code-preview.html', exact: true })
      .click({ button: 'right' })

    const menu = page.getByTestId('tab-context-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '关闭', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '关闭其他', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '关闭右侧标签页', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '关闭左侧标签页', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: '全部关闭', exact: true })).toBeVisible()

    await menu.getByRole('menuitem', { name: '关闭其他', exact: true }).click()
    await expect(tabs.getByRole('button')).toHaveCount(1)
    await expect(tabs.getByRole('button', { name: 'code-preview.html', exact: true })).toBeVisible()
    await expect(code.locator('.cm-content')).toContainText('const answer = 42')
    await expect(page.getByTestId('workspace-tabs')).toHaveCount(0)
    await expect(projectTree).toBeVisible()
    await expect(page.getByTestId('composer-editor')).toBeVisible()
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'workspace-file-panel-preview.png')
      })
    }
    await page.getByTestId('workspace-collapse-files').click()
    await expect(page.getByTestId('workspace-files-panel')).toHaveCount(0)
    await page.getByTestId('workspace-toggle-files').click()
    await expect(code.locator('.cm-content')).toContainText('const answer = 42')
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('switches mascot styles and keeps starship composer controls compact', async ({
    page,
    electronApp
  }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })

    await page.setViewportSize({ width: 1728, height: 1084 })
    const fixtureRoot = path.resolve(import.meta.dirname, '../fixtures')

    await page.locator('a[href="#/settings"]').click()
    await expect(page.getByTestId('page-header')).toHaveCSS('height', '48px')
    const bypass = await page.evaluate(() =>
      window.piSwitch.settings.set({
        mascotUnlocked: true,
        mascotStyle: 'office'
      })
    )
    expect(bypass).toMatchObject({
      mascotUnlocked: false,
      mascotStyle: 'none'
    })
    const themeSection = page.getByTestId('settings-section-mascot')
    await expect(themeSection.getByText(/主题|Theme/, { exact: true })).toBeVisible()
    await themeSection.click()
    const answer = page.getByTestId('mascot-unlock-answer')
    await expect(answer).toBeVisible()
    await answer.fill('1000')
    await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
    await expect(page.getByRole('alert')).toContainText(/答案不正确|Incorrect answer/)
    await expect(page.getByRole('button', { name: /无主题|No Theme/ })).toHaveCount(0)
    await answer.fill('1024')
    await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
    await expect(page.getByText(/主题设置已解锁|Theme settings unlocked/)).toBeVisible()
    await expect(page.getByRole('button', { name: /无主题|No Theme/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(page.getByRole('button', { name: /长发御姐|Long-haired Executive/ })).toHaveCount(
      0
    )
    await expect(
      page.getByRole('button', { name: /女仆风格（白丝）|Maid Style \(White Stockings\)/ })
    ).toHaveCount(1)
    await expect(page.getByText(/优先推荐|Priority/, { exact: true })).toHaveCount(0)
    const maidWhite = page.getByRole('button', {
      name: /女仆风格（白丝）|Maid Style \(White Stockings\)/
    })
    await maidWhite.click()
    await expect(maidWhite).toHaveAttribute('aria-pressed', 'true')
    await page
      .getByRole('button', { name: /职场风格（黑丝）|Office Style \(Black Tights\)/ })
      .click()
    await expect(page.getByRole('switch', { name: /显示宠物|Show pet/ })).toHaveCount(0)
    await page.getByRole('switch', { name: /启用动画|Animations/ }).click()
    await expect
      .poll(() => page.evaluate(async () => (await window.piSwitch.settings.get()).mascotStyle))
      .toBe('office')
    await expect(page.getByTestId('page-mascot-background')).toHaveAttribute('data-style', 'office')

    await page.locator('a[href="#/workspace"]').click()
    await electronApp.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    }, fixtureRoot)
    await page.getByTestId('workspace-import-project').click()
    await expect(page.getByTestId('page-mascot-background')).toHaveCount(0)
    const portraitPanel = page.getByTestId('portrait-skin-panel')
    await expect(portraitPanel).toBeVisible()
    await expect(portraitPanel).toHaveAttribute('data-style', 'office')
    await expect(portraitPanel.getByTestId('pet-status-bubble')).toContainText(/待机|Idle/)
    await expect(page.getByTestId('workspace-mascot')).toHaveCount(0)

    // The office sprite is a standing character: it must anchor to the workspace
    // floor instead of the noir study's seated-figure geometry.
    const officeSceneBox = (await page.getByTestId('workspace-scene').boundingBox())!
    const officeImageBox = (await page.getByTestId('portrait-skin-image').boundingBox())!
    expect(officeImageBox.y + officeImageBox.height).toBeGreaterThan(
      officeSceneBox.y + officeSceneBox.height - 48
    )

    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-mascot').click()
    await page
      .getByRole('button', { name: /星际驾驶舱 · 霜蓝导航员|Starship Cockpit · Frost Navigator/ })
      .click()
    await expect
      .poll(() => page.evaluate(async () => (await window.piSwitch.settings.get()).mascotStyle))
      .toBe('starshipCockpit')
    await page.locator('a[href="#/workspace"]').click()
    await expect
      .poll(() => page.locator('html').getAttribute('data-visual-skin'))
      .toBe('starship-cockpit')
    const cockpitInterior = page.getByTestId('starship-cockpit-interior')
    await expect(cockpitInterior).toBeVisible()
    await expect(cockpitInterior.locator('img')).toHaveJSProperty('naturalWidth', 1672)
    await expect(page.getByTestId('page-mascot-background').locator('.pet-renderer')).toHaveClass(
      /pet-motion-off/
    )
    const layerOrder = await page.evaluate(() => ({
      cockpit: Number(
        getComputedStyle(document.querySelector('[data-testid="starship-cockpit-interior"]')!)
          .zIndex
      ),
      mascot: Number(
        getComputedStyle(document.querySelector('[data-testid="page-mascot-background"]')!).zIndex
      )
    }))
    expect(layerOrder.mascot).toBeGreaterThan(layerOrder.cockpit)
    await expect(page.getByTestId('workspace-new-session')).toBeEnabled()
    await expect(page.locator('.workspace-tabbar')).toHaveCSS('height', '44px')
    const sidebarHeader = page.getByTestId('workspace-sidebar').locator('.mission-control-header')
    await expect(sidebarHeader).toHaveCSS('min-height', '44px')
    // New Session and all three actions stay reachable without splitting their labels.
    const commands = page.getByTestId('workspace-command-actions')
    await expect(commands.getByRole('button')).toHaveCount(3)
    for (const button of await commands.getByRole('button').all())
      await expect(button).toBeVisible()
    const headingLines = await page
      .getByTestId('workspace-new-session')
      .locator('span')
      .evaluate((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getClientRects().length
      })
    expect(headingLines).toBe(1)

    const composerMetrics = await page.getByTestId('chat-composer').evaluate((composer) => {
      const input = composer.querySelector<HTMLElement>('.command-console-input')
      const send = composer.querySelector<HTMLElement>('.command-execute-button')
      if (!input || !send) throw new Error('Composer controls are missing')
      const composerBox = composer.getBoundingClientRect()
      const inputBox = input.getBoundingClientRect()
      const sendBox = send.getBoundingClientRect()
      return {
        inputHeight: inputBox.height,
        controlsAreaHeight: composerBox.bottom - inputBox.bottom,
        sendHeight: sendBox.height
      }
    })
    expect(composerMetrics.sendHeight).toBeLessThanOrEqual(36)
    expect(composerMetrics.controlsAreaHeight).toBeLessThan(composerMetrics.inputHeight)
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('edits, saves, and protects externally changed text files', verifyFileEditing)

  test('uploads files and refreshes an open preview after workspace changes', async ({
    page,
    workspaceRoot,
    piAgentDir
  }) => {
    const tempRoot = path.join(workspaceRoot, 'upload')
    fs.mkdirSync(tempRoot)
    const fixtureRoot = path.join(tempRoot, 'project')
    const sessionId = '01a026a4-0796-73ff-990a-a2be21983541'
    const uploadSource = path.join(tempRoot, 'uploaded.txt')
    fs.mkdirSync(fixtureRoot)
    fs.writeFileSync(path.join(fixtureRoot, 'existing.txt'), 'existing file')
    fs.writeFileSync(uploadSource, 'uploaded version 1')
    seedSession(piAgentDir, fixtureRoot, sessionId)

    try {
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
                  title: 'Upload fixture session',
                  sessionId: selectedSessionId,
                  closable: false
                }
              ],
              activeTabId: `chat:${selectedSessionId}`
            })
          )
        },
        { root: fixtureRoot, selectedSessionId: sessionId }
      )

      await page.locator('a[href="#/workspace"]').click()
      await page.getByTestId('workspace-toggle-files').click()
      await expect(page.getByRole('button', { name: 'existing.txt', exact: true })).toBeVisible()
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: /上传文件|Upload files/ }).click()
      await (await chooser).setFiles(uploadSource)

      await expect(page.getByText(/已上传 1 个文件|1 file uploaded/)).toBeVisible({
        timeout: 5_000
      })
      await expect(page.getByRole('button', { name: 'uploaded.txt', exact: true })).toBeVisible()
      expect(fs.readFileSync(path.join(fixtureRoot, 'uploaded.txt'), 'utf8')).toBe(
        'uploaded version 1'
      )

      await page.getByRole('button', { name: 'uploaded.txt', exact: true }).click()
      const code = page.getByTestId('file-code-view').locator('.cm-content')
      await expect(code).toContainText('uploaded version 1')

      fs.writeFileSync(path.join(fixtureRoot, 'uploaded.txt'), 'uploaded version 2')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(code).toContainText('uploaded version 2')
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  test('shows local skills and the curated extension market', async ({ page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })

    await openOverflowPage(page, 'skills')
    await expect(page.locator('h1').filter({ hasText: /能力中心|Capabilities/ })).toBeVisible()
    await page.getByRole('tab', { name: /技能|Skills/, exact: true }).click()
    await expect(page.locator('ul').getByText('demo-skill', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: /精选|Featured/, exact: true }).click()
    await expect(page.getByText(/日常开发套件|Core Development/).first()).toBeVisible()
    await expect(page.getByText(/Agent 架构套件|Agent Architecture/).first()).toBeVisible()
    const curatedCollection = page
      .getByRole('listitem')
      .filter({ hasText: /精选扩展|Curated Extensions/ })
    await expect(curatedCollection).toBeVisible()
    await curatedCollection.click()
    await expect(page.getByText('pi-agent-mode', { exact: true })).toBeVisible()
    await expect(
      page.getByText('在同一进程内切换由 Markdown 定义的 Agent 模式。', { exact: true })
    ).toBeVisible()
    await expect(page.getByText('pi-lmstudio', { exact: true })).toBeVisible()
    await expect(page.getByText('@langchain/langsmith-pi-extension', { exact: true })).toBeVisible()
    await expect(page.getByText(/Pi Coding Agent.*一键安装/)).toHaveCount(0)
    await expect(page.getByText(/方案内容|Recipe content/)).toHaveCount(0)
  })

  test('installs, uninstalls, and reinstalls a bundled Matt Pocock Skill', async ({ page }) => {
    await openOverflowPage(page, 'skills')
    await page.getByRole('tab', { name: /精选|Featured/, exact: true }).click()

    const collection = page.getByTestId('market-collection-builtin:mattpocock-skills')
    await expect(collection).toContainText('Skills For Real Engineers')
    await collection.click()

    const skill = page.getByTestId('builtin-skill-tdd')
    await expect(skill).toContainText('tdd')
    await skill.getByRole('button', { name: /安装|Install/, exact: true }).click()
    await expect(skill).toContainText(/已安装|Installed/)

    await skill.getByRole('button', { name: /卸载技能|Uninstall skill/ }).click()
    const uninstall = page.getByRole('dialog', {
      name: /卸载 1 个内置技能|Uninstall 1 built-in Skills/
    })
    await uninstall.getByRole('button', { name: /卸载技能|Uninstall skill/ }).click()
    await expect(skill).toContainText(/未安装|Not installed/)

    await skill.getByRole('button', { name: /安装|Install/, exact: true }).click()
    await expect(skill).toContainText(/已安装|Installed/)

    const state = await page.evaluate(async () => {
      const market = await window.piSwitch.skills.market()
      const bundled = market.find(
        (entry) => entry.id === 'builtin:mattpocock-skills' && entry.kind === 'builtin-skills'
      )
      const tdd =
        bundled?.kind === 'builtin-skills'
          ? bundled.skills.find((entry) => entry.id === 'tdd')
          : undefined
      return {
        resources: tdd?.resources,
        installation: tdd?.installations.find((entry) => entry.scope === 'global')
      }
    })
    expect(state.resources).toEqual(expect.arrayContaining(['SKILL.md', 'tests.md', 'mocking.md']))
    expect(state.installation).toMatchObject({ installed: true, owned: true, health: 'healthy' })
  })

  test('uninstalls a user-authored standalone skill with a backup-first flow', async ({ page }) => {
    await openOverflowPage(page, 'skills')
    await page.getByRole('tab', { name: /技能|Skills/, exact: true }).click()
    await page.locator('ul').getByText('demo-skill', { exact: true }).click()
    await page.getByLabel(/卸载技能|Uninstall skill/).click()

    const dialog = page.getByRole('dialog', { name: /卸载技能|Uninstall skill/ })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: /卸载技能|Uninstall skill/ }).click()

    await expect(page.locator('ul').getByText('demo-skill', { exact: true })).toHaveCount(0)
  })

  test('reconciles and thoroughly unloads a registered package with missing files', async ({
    page
  }) => {
    await page.evaluate(async () => {
      const raw = await window.piSwitch.config.readRaw('settings')
      const settings = JSON.parse(raw.content || '{}') as { packages?: unknown[] }
      settings.packages = [...(settings.packages ?? []), 'npm:pi-e2e-missing']
      await window.piSwitch.config.writeRaw('settings', `${JSON.stringify(settings, null, 2)}\n`, {
        overwrite: true
      })
    })

    await openOverflowPage(page, 'skills')
    await page.getByRole('tab', { name: /已安装|Installed/, exact: true }).click()
    const packageRow = page.getByRole('listitem').filter({ hasText: 'pi-e2e-missing' })
    await expect(packageRow).toBeVisible()
    await packageRow.click()
    await expect(page.getByText(/已注册但文件缺失|Missing/, { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: /卸载|Uninstall/, exact: true }).click()

    const dialog = page.getByRole('dialog', { name: /卸载扩展包|Uninstall package/ })
    await dialog.getByRole('button', { name: /卸载|Uninstall/, exact: true }).click()
    await expect(packageRow).toHaveCount(0)
  })

  test('saves color themes and keeps primary button text white', async ({ electronApp, page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })

    await page.locator('a[href="#/settings"]').click()
    await expect(page.locator('h1').filter({ hasText: /通用|General/ })).toBeVisible()
    await expect(page.getByTestId('window-motion-toggle')).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByTestId('screen-motion-toggle')).toHaveAttribute('aria-checked', 'false')
    await page.getByRole('button', { name: /主题|Theme/, exact: true }).click()
    await expect(page.getByRole('option', { name: /跟随系统|System/, exact: true })).toHaveCount(0)
    await page.getByRole('option', { name: /粉色|Pink/, exact: true }).click()
    // Settings autosave: the theme applies without any explicit save action.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'pink')
    await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light')
    await expect
      .poll(() => electronApp.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe('light')
    // Primary buttons must still render white text on the new palette.
    await page.getByTestId('settings-section-mascot').click()
    const primaryButton = page.getByRole('button', { name: /解锁|Unlock/, exact: true })
    await expect(primaryButton).toBeVisible()
    await expect
      .poll(() => primaryButton.evaluate((element) => getComputedStyle(element).color))
      .toBe('rgb(255, 255, 255)')
    if (process.env.PI_HARNESS_DESIGN_QA_DIR) {
      await page.setViewportSize({ width: 1200, height: 780 })
      await page.screenshot({
        path: path.join(process.env.PI_HARNESS_DESIGN_QA_DIR, 'settings-pink-theme.png')
      })
    }
  })

  test('reorders the more menu from settings', async ({ page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/settings"]').click()
    await expect(page.locator('h1').filter({ hasText: /通用|General/ })).toBeVisible()
    await page.getByTestId('settings-section-nav').click()

    const items = page.getByTestId('nav-order-item')
    await expect(items).toHaveCount(3)
    await expect(items.first()).toHaveAttribute('data-nav-id', 'git')
    await items.first().focus()
    await items.first().press('ArrowDown')
    await expect(items.first()).toHaveAttribute('data-nav-id', 'ai-sessions')
    await expect(page.getByTestId('app-navigation-rail').locator('nav a').first()).toHaveAttribute(
      'href',
      '#/workspace'
    )
    await page.getByTestId('navigation-more').click()
    const links = page.getByTestId('navigation-more-menu').locator('a')
    await expect(links.first()).toHaveAttribute('href', '#/ai-sessions')
    await expect(links.nth(1)).toHaveAttribute('href', '#/git')
  })

  test('cleans backups according to the retention count after confirmation', async ({ page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/settings"]').click()
    await expect(page.locator('h1').filter({ hasText: /通用|General/ })).toBeVisible()
    await page.getByTestId('settings-section-backup').click()

    const createBackup = page.getByRole('button', { name: /创建备份|Create backup/ })
    const backupRows = page.locator('main ul > li')
    await createBackup.click()
    await expect(backupRows).toHaveCount(1)
    await createBackup.click()
    await expect(backupRows).toHaveCount(2)

    await page.getByRole('spinbutton', { name: /保留数量|Retention count/ }).fill('1')
    await page.getByRole('button', { name: /清理|Clean up/, exact: true }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(
      /保留最新 1 个备份，并永久删除其余 1 个|Keep newest: 1.*delete older backups: 1/i
    )
    await dialog.getByRole('button', { name: /清理|Clean up/, exact: true }).click()
    await expect(backupRows).toHaveCount(1)
  })
})
