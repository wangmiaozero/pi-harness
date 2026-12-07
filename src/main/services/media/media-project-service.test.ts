import { afterEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JsonStore } from '../storage'
import { MediaProjectService, createProjectRootReader } from './media-project-service'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-media-projects-'))
  dirs.push(dir)
  return dir
}

/** `granted` mirrors FileAccessService: only an already allowed folder passes. */
function serviceIn(
  dir: string,
  granted: string[] = [],
  homeProjects: string[] = []
): MediaProjectService {
  return new MediaProjectService(
    new JsonStore<{ roots: string[] }>(path.join(dir, 'media-projects.json'), { roots: [] }),
    {
      assertAllowed: async (target: string, options?: { mustExist?: boolean }) => {
        const allowed = granted.some(
          (root) => target === root || target.startsWith(`${root}${path.sep}`)
        )
        if (!allowed) throw new Error('not allowed')
        if (options?.mustExist) await fs.stat(target)
        return target
      }
    } as never,
    () => ({ roots: homeProjects, revision: 1 })
  )
}

describe('MediaProjectService', () => {
  it('adds a granted folder and persists it for the next run', async () => {
    const dir = await tempDir()
    const project = path.join(dir, 'granted')
    await fs.mkdir(project)
    const service = serviceIn(dir, [project])
    expect(await service.add(project)).toEqual([project])
    expect(service.listProjectRoots()).toEqual([project])

    const reloaded = serviceIn(dir, [project])
    expect(await reloaded.load()).toEqual([project])
    expect(await reloaded.remove(project)).toEqual([])
    expect(reloaded.listProjectRoots()).toEqual([])
  })

  it('keeps the same folder once', async () => {
    const dir = await tempDir()
    const project = path.join(dir, 'twice')
    await fs.mkdir(project)
    const service = serviceIn(dir, [project])
    await service.add(project)
    expect(await service.add(project)).toEqual([project])
  })

  it('refuses a folder the app has no grant for', async () => {
    const dir = await tempDir()
    const outside = path.join(dir, 'outside')
    await fs.mkdir(outside)
    const service = serviceIn(dir, [])
    await expect(service.add(outside)).rejects.toThrow('not accessible')
    expect(service.listProjectRoots()).toEqual([])
  })

  it('refuses a relative or empty folder', async () => {
    const dir = await tempDir()
    const service = serviceIn(dir, [])
    await expect(service.add('relative/folder')).rejects.toThrow('absolute')
    await expect(service.add('   ')).rejects.toThrow('needs a folder')
    await expect(service.add(42)).rejects.toThrow('needs a folder')
  })

  it('drops duplicates and garbage from the stored file', async () => {
    const dir = await tempDir()
    const file = path.join(dir, 'media-projects.json')
    await fs.writeFile(
      file,
      JSON.stringify({ roots: ['/a', '/a', '', 7, null, '/b'] }),
      'utf8'
    )
    const service = serviceIn(dir)
    expect(await service.load()).toEqual(['/a', '/b'])
  })

  it('lists the projects Home has open without any media-page import', async () => {
    const dir = await tempDir()
    const home = path.join(dir, 'home-project')
    await fs.mkdir(home)
    const service = serviceIn(dir, [], [home])
    expect(await service.load()).toEqual([home])
    expect(service.listProjectRoots()).toEqual([home])
  })

  it('keeps a media-page removal from touching the Home project list', async () => {
    const dir = await tempDir()
    const home = path.join(dir, 'home-project')
    await fs.mkdir(home)
    const service = serviceIn(dir, [home], [home])
    await service.load()
    expect(await service.remove(home)).toEqual([])
    // Only the media list changed; adding it back restores the row.
    expect(service.listProjectRoots()).toEqual([])
    const added = path.join(dir, 'own-project')
    await fs.mkdir(added)
    const restored = serviceIn(dir, [home, added], [home])
    await restored.load()
    // Only the media list changed; the Home project is a valid destination again.
    expect(serviceIn(dir, [home], [home]).listProjectRoots()).toEqual([home])
    await expect(restored.add(home)).resolves.toContain(home)
  })

  it('reads Home project roots from the persisted grants and skips the scratch workspace', async () => {
    const dir = await tempDir()
    const grantsFile = path.join(dir, 'authorized-roots.json')
    await fs.writeFile(grantsFile, '{"roots":[]}', 'utf8')
    const read = createProjectRootReader({
      grantsFile,
      readGrants: async () => ({
        roots: ['/projects/one', '/projects/one', '/scratch', 'relative']
      }),
      defaultWorkspaceRoots: async () => ['/scratch']
    })
    read()
    await vi.waitFor(() => expect(read().roots).toEqual(['/projects/one']))
  })

  it('reports a new revision once a project is imported in Home', async () => {
    const dir = await tempDir()
    const grantsFile = path.join(dir, 'authorized-roots.json')
    await fs.writeFile(grantsFile, '{"roots":["/projects/one"]}', 'utf8')
    let granted = ['/projects/one']
    const read = createProjectRootReader({
      grantsFile,
      readGrants: async () => ({ roots: granted }),
      defaultWorkspaceRoots: async () => []
    })
    const first = read()
    await vi.waitFor(() => expect(read().roots).toEqual(['/projects/one']))
    const settled = read()
    expect(settled.revision).toBeGreaterThanOrEqual(first.revision)

    granted = ['/projects/one', '/projects/two']
    await fs.writeFile(grantsFile, '{"roots":["/projects/one","/projects/two"]}', 'utf8')
    await vi.waitFor(() =>
      expect(read().roots).toEqual(['/projects/one', '/projects/two'])
    )
    expect(read().revision).toBeGreaterThan(settled.revision)
  })
})
