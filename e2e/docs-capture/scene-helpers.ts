import fs from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { test, expect, type Page } from '../fixtures'
import { execFileSync } from 'node:child_process'
import { OUTPUT_ROOT, seedConversation } from './helpers'

const packages = path.resolve(process.env.PI_HARNESS_PACKAGES_DIR ?? '../pi-Harness-packages')

export function setupScenePack(slug: string, ...additional: string[]) {
  const downloads: string[] = []
  const output = path.join(OUTPUT_ROOT, slug)
  const server = createServer()
  const originalCatalog = process.env.PI_HARNESS_MARKET_CATALOG
  const name = '@piharness/theme-' + slug

  // Use the distribution checkout's ZIP builder and a loopback catalog. Nothing is published.
  test.beforeAll(async () => {
    fs.mkdirSync(output, { recursive: true })
    const { buildPackZip, catalogEntry } = await import(
      pathToFileURL(path.join(packages, 'scripts/market-lib.mjs')).href
    )
    const listening = once(server, 'listening')
    server.listen(0, '127.0.0.1')
    await listening
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a local catalog port')
    const base = `http://127.0.0.1:${address.port}`
    const archives = new Map<string, Buffer>()
    const entries = []
    for (const id of [slug, ...additional]) {
      const zip = path.join(output, 'theme-' + id + '.zip')
      const built = await buildPackZip(path.join(packages, 'theme-' + id), zip)
      const route = '/theme-' + id + '.zip'
      archives.set(route, fs.readFileSync(zip))
      archives.set(route + '.webp', built.pack.preview.data)
      entries.push({
        ...catalogEntry(built, 'local/test'),
        downloadUrl: base + route,
        previewUrl: base + route + '.webp'
      })
    }
    server.on('request', (req, res) => {
      const route = req.url ?? ''
      if (route === '/catalog.json')
        res.end(JSON.stringify({ schemaVersion: 1, packages: entries }))
      else if (archives.has(route)) {
        if (route.endsWith('.zip')) downloads.push(route)
        res.end(archives.get(route))
      } else res.writeHead(404).end()
    })
    process.env.PI_HARNESS_MARKET_CATALOG = base + '/catalog.json'
  })

  test.afterAll(() => {
    server.close()
    if (originalCatalog) process.env.PI_HARNESS_MARKET_CATALOG = originalCatalog
    else delete process.env.PI_HARNESS_MARKET_CATALOG
  })

  async function capture(page: Page, file: string) {
    await page.evaluate(async () => {
      await document.fonts.ready
      const urls = new Set<string>()
      for (const node of document.querySelectorAll(
        '.theme-scene, .theme-scene *, .festival-sky *, .app-titlebar, .workspace-control-panel'
      )) {
        for (const pseudo of [null, '::before', '::after']) {
          const background = getComputedStyle(node, pseudo).backgroundImage
          for (const match of background.matchAll(/url\("(pi-market:[^"]+)"\)/g)) urls.add(match[1])
        }
      }
      await Promise.all(
        Array.from(urls, async (source) => {
          const image = new Image()
          image.src = source
          await image.decode()
        })
      )
    })
    await page.screenshot({ path: path.join(output, file + '.png'), scale: 'css' })
  }

  async function install(page: Page) {
    await page.locator('a[href="#/settings"]').click()
    await page.getByTestId('settings-section-mascot').click()
    await page.getByTestId('mascot-unlock-answer').fill('1024')
    await page.getByRole('button', { name: /解锁|Unlock/, exact: true }).click()
    await expect(page.getByTestId('custom-skin-import')).toBeVisible()
    await page.getByTestId('settings-section-market').click()
    const card = page.locator(`[data-market-package="${name}"]`)
    await card.getByRole('button', { name: '安装', exact: true }).click()
    await expect(card.getByRole('button', { name: '卸载' })).toBeVisible()
    await page.getByTestId('market-tab-installed').click()
    const installed = page.locator(`[data-market-installed="${name}"]`)
    await installed.getByRole('button', { name: '应用' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-visual-skin', slug)
  }

  return { output, name, install, capture, downloads }
}

// Sample the same real scroller on both palettes. The result is observational, not a CI timing gate.
export async function scrollSample(page: Page) {
  const scroller = page.getByTestId('chat-scroller')
  await expect(scroller).toContainText('第 150 轮')
  const result = await scroller.evaluate(async (node) => {
    const frames: number[] = []
    const layer = document.querySelector('[data-testid="theme-scene"]')
    const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    const bottom = node.scrollHeight - node.clientHeight
    const distance = Math.min(6000, bottom)
    let last = await nextFrame()
    let maxTravel = 0
    for (let i = 1; i <= 60; i++) {
      node.scrollTop = bottom - distance * Math.sin((Math.PI * i) / 60)
      const now = await nextFrame()
      maxTravel = Math.max(maxTravel, bottom - node.scrollTop)
      frames.push(now - last)
      last = now
    }
    frames.sort((a, b) => a - b)
    return {
      frames: frames.length,
      medianMs: Number(frames[29].toFixed(2)),
      p95Ms: Number(frames[56].toFixed(2)),
      travel: maxTravel,
      stable: layer === document.querySelector('[data-testid="theme-scene"]'),
      pixelRatio: window.devicePixelRatio
    }
  })
  expect(result.travel).toBeGreaterThan(1000)
  expect(result.stable).toBe(true)
  const editor = page.getByTestId('composer-editor')
  await editor.fill('多行输入\n保留当前草稿')
  await editor.press('End')
  await editor.pressSequentially(' Pi-Harness')
  await expect(editor).toContainText('Pi-Harness')
  return result
}
export const id = '01a070f4-cc39-79f0-9666-6872c2c3b500'
export const shellId = '01a070f4-cc39-79f0-9666-6872c2c3b502'
export const longId = '01a070f4-cc39-79f0-9666-6872c2c3b501'

export function setupProject(piAgentDir: string, workspaceRoot: string) {
  const cwd = path.join(workspaceRoot, 'Aurora Studio')
  fs.mkdirSync(cwd)
  execFileSync('git', ['init', '-q', '-b', 'main', cwd])
  // A new repository lets us exercise the staged diff without any commits or remotes.
  fs.writeFileSync(
    path.join(cwd, 'theme.ts'),
    "export const paper = '#fff5e9'\nexport const ink = '#38241d'\n"
  )
  execFileSync('git', ['-C', cwd, 'add', 'theme.ts'])
  fs.appendFileSync(path.join(cwd, 'theme.ts'), "export const accent = '#c93424'\n")
  seedConversation(piAgentDir, cwd, id, [
    { role: 'user', text: '怎样让桌面工作台看起来更舒适？' },
    {
      role: 'assistant',
      text: [
        '先把阅读和输入放在最自然的位置，再用颜色区分层次。',
        '',
        '- **会话导航**按项目分组，用简短的标题标记每次讨论。',
        '- **正文区域**留出足够的行距，方便来回对照文字与代码。',
        '- **输入框**固定在底部，让常用操作触手可及。',
        '',
        '```ts',
        'const workspace = {',
        '  name: "Aurora Studio",',
        '  panels: ["overview", "workspace"],',
        '  theme: "light"',
        '}',
        '```',
        '',
        '窗口变窄时，优先保留正文宽度。'
      ].join('\n')
    }
  ])
  seedConversation(piAgentDir, cwd, shellId, [
    { role: 'user', text: '检查工作区文件' },
    { role: 'bashExecution', command: 'git status --short', output: 'AM theme.ts', exitCode: 0 },
    { role: 'assistant', text: '主题文件 `theme.ts` 有新的修改。' }
  ])
  seedConversation(
    piAgentDir,
    cwd,
    longId,
    Array.from({ length: 150 }, (_, i) => [
      { role: 'user' as const, text: i ? '继续检查' : '对照主题配色' },
      {
        role: 'assistant' as const,
        text: '第 ' + (i + 1) + ' 轮\n\n|区域|颜色|\n|---|---|\n|纸面|`#fff5e9`|\n|墨色|`#38241d`|'
      }
    ]).flat()
  )
  return cwd
}
