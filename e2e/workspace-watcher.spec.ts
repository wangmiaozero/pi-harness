import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'

test('large workspaces preserve watcher capacity and file notifications', async ({
  page,
  electronApp,
  workspaceRoot
}) => {
  test.skip(!['darwin', 'win32'].includes(process.platform), 'native directory watcher regression')
  const assets = path.join(workspaceRoot, 'resources', 'petpacks')
  fs.mkdirSync(assets, { recursive: true })
  for (let i = 0; i < 2048; i++) fs.writeFileSync(path.join(assets, `${i}.webp`), 'fixture')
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
})
