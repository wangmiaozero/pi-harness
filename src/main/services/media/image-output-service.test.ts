import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ImageOutputService } from './image-output-service'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)))
  dirs.push(dir)
  return dir
}

async function harness(
  options: { imageFolder?: string; projects?: string[]; appRoot?: string } = {}
) {
  // The caller's Home project; a session save must never land inside it.
  const workspaceDir = await tempDir('pi-image-ws-')
  const appRoot = options.appRoot ?? (await tempDir('pi-image-app-'))
  const projects = options.projects ?? []
  const service = new ImageOutputService({
    settings: {
      read: async () => ({ media: { videoFolder: '', imageFolder: options.imageFolder ?? '' } })
    } as never,
    access: {
      assertWritable: async (target: string) => target,
      assertMediaWritable: async (target: string) => target
    } as never,
    projects: { listProjectRoots: () => projects },
    userData: appRoot
  })
  return { service, workspaceDir, appRoot }
}

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')

describe('ImageOutputService', () => {
  it('writes a session image into the app profile generate/image folder', async () => {
    const { service, appRoot, workspaceDir } = await harness()
    const saved = await service.save({
      scope: 'session',
      mimeType: 'image/png',
      base64: png,
      name: 'gpt-image-2-1720000000000'
    })
    expect(saved.path).toBe(
      path.join(appRoot, 'generate', 'image', 'gpt-image-2-1720000000000.png')
    )
    expect(saved.path.startsWith(workspaceDir)).toBe(false)
    expect(saved.bytes).toBe(4)
    await expect(fs.readFile(saved.path)).resolves.toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  })

  it('writes a project image into that project folder, not the active workspace', async () => {
    const project = await tempDir('pi-image-project-')
    const { service, workspaceDir } = await harness({ projects: [project] })
    const saved = await service.save({
      scope: 'project',
      projectRoot: project,
      mimeType: 'image/webp',
      base64: png,
      name: 'shot'
    })
    expect(saved.path).toBe(path.join(project, 'generate', 'image', 'shot.webp'))
    expect(saved.path.startsWith(workspaceDir)).toBe(false)
  })

  it('resolves a relative configured folder under the app profile, not the project', async () => {
    const { service, appRoot, workspaceDir } = await harness({ imageFolder: 'out/pics' })
    const saved = await service.save({
      scope: 'session',
      mimeType: 'image/png',
      base64: png,
      name: 'rel'
    })
    expect(saved.path).toBe(path.join(appRoot, 'out', 'pics', 'rel.png'))
    expect(saved.path.startsWith(workspaceDir)).toBe(false)
  })

  it('refuses the app profile as a media project', async () => {
    const appRoot = await tempDir('pi-image-app-')
    const { service } = await harness({ appRoot, projects: [appRoot] })
    await expect(
      service.save({
        scope: 'project',
        projectRoot: appRoot,
        mimeType: 'image/png',
        base64: png,
        name: 'x'
      })
    ).rejects.toThrow('cannot be used as a media project')
  })

  it('refuses a project folder the app does not know', async () => {
    const stranger = await tempDir('pi-image-stranger-')
    const { service } = await harness({ projects: [] })
    await expect(
      service.save({ scope: 'project', projectRoot: stranger, mimeType: 'image/png', base64: png, name: 'x' })
    ).rejects.toThrow('known project folder')
  })

  it('refuses a project target without a root and a session target that names one', async () => {
    const { service } = await harness()
    await expect(
      service.save({ scope: 'project', mimeType: 'image/png', base64: png, name: 'x' })
    ).rejects.toThrow('needs a project root')
    await expect(
      service.save({
        scope: 'session',
        projectRoot: '/tmp/elsewhere',
        mimeType: 'image/png',
        base64: png,
        name: 'x'
      })
    ).rejects.toThrow('must not name a project root')
  })

  it('rejects an unsupported type, an unknown scope and an empty payload', async () => {
    const { service } = await harness()
    await expect(
      service.save({ scope: 'session', mimeType: 'image/svg+xml', base64: png, name: 'x' })
    ).rejects.toThrow('Unsupported image type')
    await expect(
      service.save({ scope: 'anywhere', mimeType: 'image/png', base64: png, name: 'x' })
    ).rejects.toThrow('Invalid image output scope')
    await expect(
      service.save({ scope: 'session', mimeType: 'image/png', base64: '', name: 'x' })
    ).rejects.toThrow('payload is missing')
  })

  it('stores an image whose declared type is generic, following the bytes', async () => {
    const { service, appRoot } = await harness()
    const saved = await service.save({
      scope: 'session',
      mimeType: 'application/octet-stream',
      base64: png,
      name: 'octet'
    })
    expect(saved.path).toBe(path.join(appRoot, 'generate', 'image', 'octet.png'))
  })

  it('skips a declared image type the writer cannot store', async () => {
    const { service } = await harness()
    await expect(
      service.save({
        scope: 'session',
        mimeType: 'application/octet-stream',
        base64: Buffer.from('<svg/>').toString('base64'),
        name: 'vector'
      })
    ).rejects.toThrow('Unsupported image type')
  })

  it('never overwrites an earlier file with the same name', async () => {
    const { service } = await harness()
    const request = { scope: 'session' as const, mimeType: 'image/png' as const, base64: png, name: 'same' }
    const first = await service.save(request)
    const second = await service.save(request)
    expect(second.path).not.toBe(first.path)
    expect(path.basename(second.path)).toBe('same-1.png')
  })

  it('sanitizes the file name so a caller cannot steer the path', async () => {
    const { service, appRoot } = await harness()
    const saved = await service.save({
      scope: 'session',
      mimeType: 'image/jpeg',
      base64: png,
      name: '../../escape'
    })
    expect(path.dirname(saved.path)).toBe(path.join(appRoot, 'generate', 'image'))
    expect(path.basename(saved.path)).toBe('escape.jpg')
  })
})
