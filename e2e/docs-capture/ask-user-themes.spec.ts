import fs from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { APP_THEMES } from '../../src/shared/constants/theme'
import { VISUAL_SKINS } from '../../src/renderer/src/utils/skin-catalog'
import { openStreamingProvider } from '../streaming-provider'
import { ask, startQuestion } from '../ask-user-fixture'
import { writeProfileSettings } from './helpers'

const packs = path.resolve(process.env.PI_HARNESS_PACKAGES_DIR ?? '../pi-Harness-packages')
const starter = path.resolve(process.env.PI_HARNESS_SKIN_DIR ?? '../pi-harness-skin-starter')
const dest = path.resolve(process.env.PI_HARNESS_CAPTURE_DIR ?? 'out/ask-user')
type Sample = {
  key: string
  theme?: string
  style?: string
  skin?: string
  pack?: string
  custom?: string
  template?: string
}
const samples: Sample[] = APP_THEMES.map((theme) => ({ key: theme, theme }))
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
for (const dir of fs
  .readdirSync(packs)
  .filter((name) => name.startsWith('theme-'))
  .sort()) {
  const manifest = json(path.join(packs, dir, 'theme-pack.json'))
  for (const variant of manifest.variants) {
    const { id: style, skinId: skin } = variant
    if (VISUAL_SKINS[style as keyof typeof VISUAL_SKINS]?.id !== skin)
      throw Error('Unknown theme ' + skin)
    samples.push({ key: skin, style, skin, pack: dir })
  }
}
const missing = Object.entries(VISUAL_SKINS).filter(([id]) => !samples.some((s) => s.style === id))
for (const [style, { id: skin }] of missing) samples.push({ key: skin + '-fallback', style, skin })
for (const custom of [
  json(path.join(starter, 'pi-harness-skin.json')).id,
  'legacy-no-ask-tokens'
]) {
  samples.push({ key: custom, custom, skin: 'custom-' + custom })
}

function seed(profile: string, group: Sample[]) {
  writeProfileSettings(profile, {
    language: 'zh-CN',
    mascotUnlocked: true,
    mascotStyle: 'none',
    petAnimations: false
  })
  const market = path.join(profile, 'market')
  const themes: Record<string, unknown> = {}
  fs.mkdirSync(market, { recursive: true })
  for (const { pack, style, skin, custom, template } of group) {
    if (custom) {
      const target = path.join(profile, 'custom-skins', custom)
      fs.cpSync(path.join(starter, 'assets'), path.join(target, 'assets'), { recursive: true })
      const manifest = json(path.join(starter, 'pi-harness-skin.json'))
      if (custom !== manifest.id) {
        manifest.id = custom
        for (const key in manifest.tokens)
          if (key.startsWith('askUser')) delete manifest.tokens[key]
      }
      fs.writeFileSync(path.join(target, 'pi-harness-skin.json'), JSON.stringify(manifest))
      continue
    }
    if (!style || !skin) continue
    // A registered style without a local pack is tested as a material-free fallback only.
    const source = template ? path.join(starter, template) : pack ? path.join(packs, pack) : null
    const manifest = source
      ? json(path.join(source, 'theme-pack.json'))
      : {
          formatVersion: 1,
          id: skin,
          version: '1.0.0',
          preview: 'preview.webp',
          name: skin,
          author: 'fixture',
          description: 'No artwork fixture',
          license: 'MIT',
          compatiblePiHarness: '>=2.4.0',
          variants: [
            {
              id: style,
              skinId: skin,
              name: skin,
              appearance: 'light',
              portrait: false,
              accent: '#9a2825',
              frameWidth: 1,
              frameHeight: 1
            }
          ]
        }
    if (themes[manifest.id]) continue
    const target = path.join(market, 'themes', manifest.id)
    if (source)
      fs.cpSync(source, target, {
        recursive: true,
        mode: fs.constants.COPYFILE_FICLONE
      })
    else {
      fs.mkdirSync(target, { recursive: true })
      fs.writeFileSync(path.join(target, 'theme-pack.json'), JSON.stringify(manifest))
    }
    themes[manifest.id] = {
      name: '@piharness/theme-' + manifest.id,
      version: manifest.version,
      packId: manifest.id,
      sha256: '0'.repeat(64),
      license: manifest.license
    }
  }
  fs.writeFileSync(
    path.join(market, 'index.json'),
    JSON.stringify({ schemaVersion: 1, themes, pets: {}, addons: {} })
  )
}

async function apply(page: Page, sample: Sample) {
  // Invoke the actual settings action, including IPC, catalog resolution and removal of old tokens.
  await page.evaluate(async ({ style, theme, custom }) => {
    type Host = {
      __vue_app__: {
        config: {
          globalProperties: {
            $pinia: { _s: Map<string, { patch: (values: unknown) => Promise<unknown> }> }
          }
        }
      }
    }
    const app = document.getElementById('app') as unknown as Host
    const settings = app.__vue_app__.config.globalProperties.$pinia._s.get('settings')!
    await settings.patch({
      theme: theme ?? 'soft-light',
      mascotStyle: style ?? 'none',
      customSkinId: custom ?? null
    })
  }, sample)
  const root = page.locator('html')
  if (sample.skin) await expect(root).toHaveAttribute('data-visual-skin', sample.skin)
  else {
    await expect(root).not.toHaveAttribute('data-visual-skin')
    await expect(root).toHaveAttribute('data-theme', sample.theme!)
  }
  if (!sample.custom || sample.custom === 'legacy-no-ask-tokens')
    await expect(root).not.toHaveAttribute('style', /--ask-user-/)
}

const groups: Sample[][] = []
for (let i = 0; i < samples.length; i += 7) groups.push(samples.slice(i, i + 7))
for (const template of ['templates/theme', 'examples/minimal-theme']) {
  const manifest = json(path.join(starter, template, 'theme-pack.json'))
  const style = manifest.variants[0].id as keyof typeof VISUAL_SKINS
  groups.push([{ key: 'starter-' + manifest.id, template, style, skin: VISUAL_SKINS[style].id }])
}
for (const [i, group] of groups.entries()) {
  test.describe('Ask User palette group ' + (i + 1), () => {
    test.beforeEach(async ({ testUserData }) => seed(testUserData, group))
    test('captures six states with live theme switching', async ({ page, piAgentDir }) => {
      await page.setViewportSize({ width: 1440, height: 1100 })
      const first = { ...ask, input: { questions: [ask.input.questions[0]] } }
      const multi = {
        ...ask,
        input: {
          questions: [
            { ...ask.input.questions[0], selectionMode: 'multiple' },
            ask.input.questions[1]
          ]
        }
      }
      const { provider, requests } = await openStreamingProvider(piAgentDir, [
        first,
        multi,
        { text: 'Completed' }
      ])
      try {
        await startQuestion(page)
        const panel = page.getByTestId('ask-user')
        const next = panel.getByTestId('ask-submit')
        const custom = panel.getByTestId('ask-custom')
        const options = panel.getByRole('checkbox')
        const history = page.locator('[data-testid="ask-history"][data-status="submitted"]').first()
        const draft = '保留左侧目录，右侧显示文件预览。\n切换项目时记住上次的布局。'
        await panel.getByRole('radio').last().click()
        await custom.fill(draft)
        await next.click()
        await expect(options).toHaveCount(3)
        await expect(history).toBeVisible()
        await history.locator('summary').click()
        for (const [index, sample] of group.entries()) {
          const shot = async (name: string, target = panel) => {
            await target.screenshot({
              path: path.join(dest, sample.key, name + '.png'),
              animations: 'disabled',
              scale: 'css'
            })
          }
          await apply(page, sample)
          if (sample.template) {
            const files = await page.evaluate(() => window.piSwitch.market.installed())
            expect(
              files.themes.some((entry) =>
                entry.manifest?.variants.some((v) => v.id === sample.style)
              )
            ).toBe(true)
          }
          if (index) {
            await expect(panel).toContainText('2 / 2')
            await expect(options.first()).toBeChecked()
            await panel.getByTestId('ask-back').click()
            await expect(custom).toHaveValue(draft)
            await expect(options.first()).toBeChecked()
            await custom.fill('')
            await options.last().click()
            await options.first().click()
          }
          await expect(next).toBeDisabled()
          await expect(options.last()).toContainText('其他')
          const layout = await panel.evaluate((el) => {
            const bounds = el.getBoundingClientRect()
            const input = document.querySelector('.command-console-input')!.getBoundingClientRect()
            return [
              Math.abs(bounds.left - input.left),
              Math.abs(bounds.width - input.width),
              el.scrollWidth - el.clientWidth
            ]
          })
          expect(Math.max(...layout), sample.key).toBeLessThanOrEqual(1)
          await shot('1-default')
          await options.first().click()
          await expect(next).toBeEnabled()
          await shot('2-selected')
          await options.last().click()
          await expect(custom).toBeFocused()
          await expect(next).toBeDisabled()
          await shot('3-other')
          await custom.fill(draft)
          await shot('4-custom')
          await page.screenshot({
            path: path.join(dest, sample.key, 'workspace.png'),
            animations: 'disabled',
            scale: 'css'
          })
          await next.click()
          if (!index) await options.first().click()
          await expect(panel).toContainText('2 / 2')
          await shot('5-group')
          await expect(history.locator('dd')).toContainText('文件预览')
          await shot('6-history', history)
          expect(requests).toHaveLength(2)
        }
        await next.click()
        await expect(page.locator('.chat-scroller')).toContainText('Completed')
      } finally {
        provider.closeAllConnections()
        provider.close()
      }
    })
  })
}
