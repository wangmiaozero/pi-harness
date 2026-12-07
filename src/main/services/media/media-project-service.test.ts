import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JsonStore } from '../storage'
import { MediaProjectService } from './media-project-service'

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
function serviceIn(dir: string, granted: string[] = []): MediaProjectService {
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
    } as never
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
    await fs.writeFile(file, JSON.stringify({ roots: ['/a', '/a', '', 7, null, '/b'] }), 'utf8')
    const service = serviceIn(dir)
    expect(await service.load()).toEqual(['/a', '/b'])
  })

  it('lists only the folders added on the media pages', async () => {
    const dir = await tempDir()
    const own = path.join(dir, 'own-project')
    await fs.mkdir(own)
    const service = serviceIn(dir, [own])
    expect(await service.load()).toEqual([])
    await service.add(own)
    expect(service.listProjectRoots()).toEqual([own])
  })

  it('leaves a folder added elsewhere out of the media list', async () => {
    const dir = await tempDir()
    const elsewhere = path.join(dir, 'chat-only-project')
    await fs.mkdir(elsewhere)
    // The folder is granted to the app, but only the media list may decide
    // which folders images and videos write into.
    const service = serviceIn(dir, [elsewhere])
    expect(await service.load()).toEqual([])
    expect(service.listProjectRoots()).toEqual([])
  })

  it('moves the revision on every change and holds it otherwise', async () => {
    const dir = await tempDir()
    const one = path.join(dir, 'one')
    const two = path.join(dir, 'two')
    await fs.mkdir(one)
    await fs.mkdir(two)
    const service = serviceIn(dir, [one, two])
    await service.load()
    const loaded = service.listRevision()
    expect(service.listRevision()).toBe(loaded)

    await service.add(one)
    const added = service.listRevision()
    expect(added).toBeGreaterThan(loaded)

    // Replacing the only root keeps the list length but is still a change.
    await service.add(two)
    expect(service.listRevision()).toBeGreaterThan(added)
    expect(service.listProjectRoots()).toEqual([two, one])
  })
})
