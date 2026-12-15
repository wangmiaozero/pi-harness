import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'
import { seedWorkspaceSession } from './workspace-fixtures'

test('large workspaces preserve watcher capacity and file notifications', async ({
  page,
  electronApp,
  piAgentDir,
  workspaceRoot
}) => {
  test.skip(!['darwin', 'win32'].includes(process.platform), 'native directory watcher regression')
  const assets = path.join(workspaceRoot, 'resources', 'petpacks')
  fs.mkdirSync(assets, { recursive: true })
  const count = process.platform === 'darwin' ? 4100 : 2048
  for (let i = 0; i < count; i++) fs.writeFileSync(path.join(assets, `${i}.webp`), 'fixture')
  const source = path.join(workspaceRoot, 'src')
  fs.mkdirSync(source)
  fs.writeFileSync(path.join(source, 'existing.ts'), 'before')
  const id = '01a126a4-0796-73ff-990a-a2be2198354e'
  seedWorkspaceSession(piAgentDir, workspaceRoot, id, 'Watcher fixture')
  const descriptorCount = () =>
    electronApp.evaluate(() =>
      process.platform === 'win32'
        ? process.getActiveResourcesInfo().filter((resource) => resource === 'FSEventWrap').length
        : process.getBuiltinModule('fs')!.readdirSync('/dev/fd').length
    )
  const before = await descriptorCount()
  await page.evaluate(async (root) => {
    const state = window as typeof window & { __fileChanges: number }
    state.__fileChanges = 0
    window.piSwitch.on('workspace-changed', ({ roots }) => {
      if (roots.includes(root)) state.__fileChanges++
    })
    await window.piSwitch.workspace.allowRoot(root)
    await window.piSwitch.workspace.sync({ folders: [{ path: root }] })
  }, workspaceRoot)
  const added = (await descriptorCount()) - before
  if (process.platform === 'win32') {
    expect(added).toBeLessThan(8)
  } else {
    expect(added).toBeLessThan(64)
    await electronApp.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          process.getBuiltinModule('child_process')!.execFile('/usr/bin/true', (error) => {
            if (error) reject(error)
            else resolve()
          })
        })
    )
  }
  fs.writeFileSync(path.join(assets, 'added.webp'), 'new asset')
  await expect
    .poll(() =>
      page.evaluate(() => (window as typeof window & { __fileChanges: number }).__fileChanges)
    )
    .toBeGreaterThan(0)

  await page.locator('a[href="#/workspace"]').click()
  await page
    .getByTestId(`session-row-${id}`)
    .getByRole('button', { name: 'Watcher fixture', exact: true })
    .click()
  await page.getByTestId('workspace-toggle-files').click()
  const tree = page.getByTestId('workspace-file-tree')
  await tree.getByRole('button', { name: 'src', exact: true }).click()
  await expect(tree.getByText('existing.ts', { exact: true })).toBeVisible()
  const addedFile = path.join(source, 'new.ts')
  fs.writeFileSync(addedFile, 'new')
  await expect(tree.getByText('new.ts', { exact: true })).toBeVisible()
  fs.unlinkSync(addedFile)
  await expect(tree.getByText('new.ts', { exact: true })).toHaveCount(0)
})
