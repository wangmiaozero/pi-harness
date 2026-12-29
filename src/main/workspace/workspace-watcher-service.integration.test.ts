// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readdir, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { WorkspaceWatcherService } from './workspace-watcher-service'

const macBackends = ['darwin', 'polling'] as const

describe.each(process.platform === 'darwin' ? macBackends : [process.platform])(
  'WorkspaceWatcherService (%s backend)',
  (backend) => {
    const platform = backend === 'polling' ? 'linux' : backend
    let directory = ''
    let service: WorkspaceWatcherService | null = null

    async function startWatching(root: string): Promise<void> {
      service = new WorkspaceWatcherService(platform)
      await service.sync([root])
      await service.ready()
    }

    beforeEach(() => {
      // Chokidar can complete its scan before macOS starts delivering FSEvents.
      // Exercise Chokidar with real filesystem polling when running it on macOS.
      if (backend === 'polling') vi.stubEnv('CHOKIDAR_USEPOLLING', '1')
    })

    afterEach(async () => {
      try {
        await service?.close()
        if (directory) await rm(directory, { recursive: true, force: true })
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('keeps home config edits live without subscribing to app state or nested home trees', async () => {
      directory = await mkdtemp(path.join(tmpdir(), 'workspace-home-'))
      const home = path.join(directory, 'home')
      const appData = path.join(home, 'AppData')
      const state = path.join(appData, 'Roaming', 'Pi-Harness')
      const projectRoot = path.join(home, 'project')
      const source = path.join(projectRoot, 'src')
      const pi = path.join(home, '.pi', 'agent', 'sessions')
      await Promise.all([state, source, pi].map((folder) => mkdir(folder, { recursive: true })))
      const config = path.join(home, '.bashrc')
      const sourceFile = path.join(source, 'main.ts')
      const stateFiles = [path.join(state, 'settings.json'), path.join(pi, 'session.jsonl')]
      await Promise.all([config, sourceFile, ...stateFiles].map((file) => writeFile(file, 'before')))
      const watcher = new WorkspaceWatcherService(platform, {
        homeDirectory: home,
        excludedDirectories: [state]
      })
      service = watcher
      await watcher.sync([home, projectRoot])
      await watcher.ready()

      // Creating an entry under AppData changes that directory's metadata on Windows.
      // The only notification should be from the explicitly watched project's edit.
      const projectEdit = new Promise<string[]>((resolve) => watcher.onChange(resolve))
      await Promise.all([
        ...stateFiles.map((file) => writeFile(file, 'after')),
        writeFile(path.join(appData, 'new.txt'), 'background file')
      ])
      await writeFile(sourceFile, 'explicit project edit')
      expect(await projectEdit).toEqual([projectRoot])

      await watcher.sync([home])
      const configEdit = new Promise<string[]>((resolve) => watcher.onChange(resolve))
      await writeFile(config, 'updated config')
      expect(await configEdit).toEqual([home])
    })

    it('ignores continuous application writes under an ordinary ancestor workspace', async () => {
      directory = await mkdtemp(path.join(tmpdir(), 'workspace-app-state-'))
      const state = path.join(directory, 'custom-state')
      await mkdir(state)
      const stateFile = path.join(state, 'settings.json')
      const source = path.join(directory, 'main.ts')
      await Promise.all([stateFile, source].map((file) => writeFile(file, 'before')))
      service = new WorkspaceWatcherService(platform, { excludedDirectories: [state] })
      await service.sync([directory])
      await service.ready()
      const changed = vi.fn()
      service.onChange(changed)
      // Establish an acknowledged live edit before measuring continuous writes;
      // native FSEvents may replay directory creation from fixture setup.
      await writeFile(source, 'watcher live')
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([directory]), { timeout: 3000 })
      changed.mockClear()
      for (let index = 0; index < 6; index++) {
        await writeFile(stateFile, String(index))
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(changed).not.toHaveBeenCalled()
      await writeFile(source, 'source edit')
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([directory]), { timeout: 3000 })
    })

    it('keeps nested agent worktrees, build caches, and linked trees outside the live watch scope', async () => {
      directory = await mkdtemp(path.join(tmpdir(), 'workspace-watcher-'))
      const root = path.join(directory, 'project')
      const source = path.join(root, 'src')
      const skills = path.join(root, '.claude', 'skills', 'local')
      const ordinaryWorktrees = path.join(root, 'worktrees', 'source')
      const external = path.join(directory, 'external', 'source')
      const excluded = [
        path.join(root, '.claude', 'worktrees', 'agent', 'src'),
        path.join(root, '.codex', 'worktrees', 'agent', 'src'),
        path.join(root, '.worktrees', 'agent', 'src'),
        path.join(root, '.gocache', 'hash', 'cache'),
        path.join(root, '.gotmp', 'build', 'cache'),
        path.join(root, 'generated', 'cache')
      ]
      await Promise.all(
        [source, skills, ordinaryWorktrees, external, ...excluded].map((folder) =>
          mkdir(folder, { recursive: true })
        )
      )
      await writeFile(path.join(root, '.gitignore'), 'generated/\n')
      await symlink(
        path.dirname(external),
        path.join(root, 'linked-project'),
        process.platform === 'win32' ? 'junction' : 'dir'
      )
      const file = path.join(source, 'main.ts')
      await writeFile(file, 'before\n')
      const changed = vi.fn()
      await startWatching(root)
      service!.onChange(changed)

      for (const folder of [...excluded, external])
        await writeFile(path.join(folder, 'ignored.ts'), 'ignored')
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(changed).not.toHaveBeenCalled()

      await writeFile(file, 'after\n')
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([root]), { timeout: 3000 })
      for (const folder of [skills, ordinaryWorktrees]) {
        changed.mockClear()
        await writeFile(path.join(folder, 'visible.ts'), 'visible')
        await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([root]), { timeout: 3000 })
      }
    })

    it.each([
      '.claude/worktrees/agent',
      '.codex/worktrees/agent',
      '.worktrees/agent',
      '.gocache',
      '.gotmp'
    ])('watches an explicitly opened %s root and delivers file changes', async (relativeRoot) => {
      directory = await mkdtemp(path.join(tmpdir(), 'workspace-watcher-root-'))
      const root = path.join(directory, relativeRoot)
      const source = path.join(root, 'src')
      await mkdir(source, { recursive: true })
      const file = path.join(source, 'main.ts')
      await writeFile(file, 'before\n')

      await startWatching(root)
      const changed = vi.fn()
      service!.onChange(changed)

      await writeFile(file, 'after\n')
      await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([root]), { timeout: 3000 })
    })

    describe.runIf(platform === 'darwin' || platform === 'win32')('large asset trees', () => {
      let assets: string

      // Keep bulk fixture I/O outside the time budget for watcher startup and delivery.
      beforeEach(async () => {
        directory = await mkdtemp(path.join(tmpdir(), 'workspace-assets-'))
        assets = path.join(directory, 'resources', 'petpacks')
        await mkdir(assets, { recursive: true })
        // Exceed the macOS snapshot budget and verify real recursive delivery.
        const batches = platform === 'darwin' ? 65 : 32
        for (let batch = 0; batch < batches; batch++)
          await Promise.all(
            Array.from({ length: 64 }, (_, index) =>
              writeFile(path.join(assets, `${batch * 64 + index}.webp`), 'fixture')
            )
          )
      })

      it('keeps watcher handles bounded for thousands of assets and delivers edits, additions, renames and removals', async () => {
        const nativeWatchers = () =>
          process.getActiveResourcesInfo().filter((resource) => resource === 'FSEventWrap').length
        const before = platform === 'darwin' ? (await readdir('/dev/fd')).length : nativeWatchers()
        await startWatching(directory)
        if (platform === 'darwin') {
          expect((await readdir('/dev/fd')).length - before).toBeLessThan(32)
          await expect(promisify(execFile)('/usr/bin/true')).resolves.toMatchObject({ stdout: '' })
        } else {
          expect(nativeWatchers() - before).toBe(1)
        }
        const changed = vi.fn()
        service!.onChange(changed)
        const original = path.join(assets, '0.webp')
        const added = path.join(assets, 'new.webp')
        const moved = path.join(assets, 'renamed.webp')
        for (const operation of [
          () => writeFile(original, 'updated asset'),
          () => writeFile(added, 'new asset'),
          () => rename(added, moved),
          () => unlink(moved)
        ]) {
          changed.mockClear()
          await operation()
          await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([directory]), {
            timeout: 3000
          })
        }
        await service!.sync([])
        if (platform === 'darwin') {
          expect((await readdir('/dev/fd')).length - before).toBeLessThan(8)
        } else {
          await vi.waitFor(() => expect(nativeWatchers()).toBe(before), { timeout: 3000 })
        }
      })
    })
  }
)
