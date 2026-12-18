import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { protocol } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installMarketProtocol } from './protocol'

vi.mock('electron', () => ({ protocol: { handle: vi.fn() } }))

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="5"/></svg>'
let root: string

async function request(url: string): Promise<Response> {
  const [, handle] = vi.mocked(protocol.handle).mock.calls[0]
  return handle(new Request(url))
}

beforeEach(async () => {
  vi.clearAllMocks()
  root = await fs.mkdtemp(path.join(tmpdir(), 'pi-market-protocol-'))
  installMarketProtocol(path.join(root, 'themes'), path.join(root, 'pets'))
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('theme assets', () => {
  it('rejects a raster layer redirected outside its theme by a directory symlink', async () => {
    const theme = path.join(root, 'themes', 'garden')
    const other = path.join(root, 'themes', 'other', 'assets')
    await fs.mkdir(theme, { recursive: true })
    await fs.mkdir(other, { recursive: true })
    await fs.writeFile(path.join(other, 'paper.webp'), 'test')
    await fs.symlink(other, path.join(theme, 'assets'), 'junction')
    expect((await request('pi-market://theme/garden/assets/paper.webp')).status).toBe(404)
    const image = await request('pi-market://theme/other/assets/paper.webp')
    expect(image.headers.get('content-type')).toBe('image/webp')
    expect(await image.text()).toBe('test')
  })

  it('serves an SVG image with a sandbox and no network access', async () => {
    const assets = path.join(root, 'themes', 'winter', 'assets')
    await fs.mkdir(assets, { recursive: true })
    await fs.writeFile(path.join(assets, 'sky.svg'), SVG)

    const response = await request('pi-market://theme/winter/assets/sky.svg')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
    expect(response.headers.get('content-security-policy')).toContain("sandbox; default-src 'none'")
    expect(await response.text()).toBe(SVG)
  })

  it('rejects pet SVGs, theme SVGs outside assets and symlinked theme assets', async () => {
    const theme = path.join(root, 'themes', 'winter')
    const pet = path.join(root, 'pets', 'other', 'assets')
    await fs.mkdir(theme, { recursive: true })
    await fs.mkdir(pet, { recursive: true })
    await fs.writeFile(path.join(theme, 'sky.svg'), SVG)
    await fs.writeFile(path.join(pet, 'sky.svg'), SVG)
    await fs.symlink(pet, path.join(theme, 'assets'), 'junction')

    for (const url of [
      'pi-market://pet/other/assets/sky.svg',
      'pi-market://theme/winter/sky.svg',
      'pi-market://theme/winter/assets/sky.svg'
    ]) expect((await request(url)).status).toBe(404)
  })
})
