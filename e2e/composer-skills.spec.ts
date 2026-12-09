import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures'

function seedSession(agentDir: string, cwd: string, id: string, prompt: string, timestamp: string) {
  const sessionDir = path.join(
    agentDir,
    'sessions',
    `--${path
      .resolve(cwd)
      .replace(/^[/\\]/, '')
      .replace(/[/\\:]/g, '-')}--`
  )
  fs.mkdirSync(sessionDir, { recursive: true })
  fs.writeFileSync(
    path.join(sessionDir, `${timestamp.replace(/[:.]/g, '-')}_${id}.jsonl`),
    [
      JSON.stringify({ type: 'session', version: 3, id, timestamp, cwd }),
      JSON.stringify({
        type: 'message',
        id: 'user-1',
        parentId: null,
        timestamp,
        message: { role: 'user', content: prompt, timestamp: Date.parse(timestamp) }
      })
    ].join('\n') + '\n'
  )
}

test('browses folders and files with @ and references earlier chats with #', async ({
  page,
  workspaceRoot,
  piAgentDir
}) => {
  const project = path.join(workspaceRoot, 'reference-project')
  const openSession = '01a026a4-0796-73ff-990a-a2be21983601'
  const olderSession = '01a026a4-0796-73ff-990a-a2be21983602'
  fs.mkdirSync(path.join(project, 'src'), { recursive: true })
  fs.writeFileSync(path.join(project, 'app.ts'), "export const app = 'demo'\n")
  fs.writeFileSync(path.join(project, 'src', 'main.ts'), "export const main = 'demo'\n")
  seedSession(piAgentDir, project, olderSession, 'Parser design', '2026-08-30T05:00:00.000Z')
  seedSession(piAgentDir, project, openSession, 'Composer polish', '2026-09-01T05:00:00.000Z')

  await page.locator('a[href="#/workspace"]').click()
  await page.getByTestId('workspace-refresh').click()
  await page
    .getByTestId(`session-row-${openSession}`)
    .getByRole('button', { name: 'Composer polish', exact: true })
    .click()

  const composer = page.getByTestId('chat-composer')
  const input = composer.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-reference-menu')

  await input.click()
  await input.pressSequentially('Use @')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('src/')
  await expect(menu).toContainText('app.ts')
  await expect(menu).not.toContainText('Parser design')
  await expect(menu).not.toContainText('Composer polish')
  await expect(menu).not.toContainText('main.ts')

  // The jump button at the end of a folder row opens the next level.
  await menu.getByRole('option', { name: /src\// }).getByTestId('composer-reference-open').click()
  await expect(input).toHaveText('Use @src/')
  await expect(menu).toContainText('main.ts')
  await expect(menu).not.toContainText('app.ts')

  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  // Typing a path that ends with a slash lists the same next level.
  await page.keyboard.press('Backspace')
  await expect(menu).toBeVisible()
  await input.pressSequentially('/')
  await expect(menu).toContainText('main.ts')
  await menu.getByRole('option', { name: /main\.ts/ }).click()
  await expect(menu).toHaveCount(0)
  await expect(input).toHaveText('Use @src/main.ts')

  await input.pressSequentially(' #')
  const chatMenu = page.getByTestId('composer-chat-reference-menu')
  await expect(chatMenu).toBeVisible()
  await expect(chatMenu).toContainText('Parser design')
  await expect(chatMenu).not.toContainText('app.ts')
  await chatMenu.getByRole('option', { name: /Parser design/ }).click()
  await expect(chatMenu).toHaveCount(0)
  const chip = composer.getByTestId('composer-chat-reference')
  await expect(chip).toContainText('#Parser design')
  await expect(input).toHaveText('Use @src/main.ts')

  await chip.getByRole('button').click()
  await expect(chip).toHaveCount(0)
})

test('opens the reference menu from the add menu at the caret', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const composer = page.getByTestId('chat-composer')
  const input = composer.getByTestId('composer-editor')
  await input.click()
  await input.pressSequentially('Review')
  await composer.getByTestId('composer-add').click()
  await page.getByTestId('composer-reference-trigger').click()
  await expect(input).toHaveText('Review @')
  await expect(page.getByTestId('composer-reference-menu')).toBeVisible()
})

test('lists installed Skills under the slash shortcut', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const editor = page.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-slash-menu')
  await editor.fill('/demo')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('/demo-skill')
  await editor.fill('/skill:demo')
  await expect(menu).toContainText('/demo-skill')
  await editor.press('Escape')
  await expect(menu).toBeHidden()
})

test('opens the slash skill menu from the add menu', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const composer = page.getByTestId('chat-composer')
  const editor = composer.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-slash-menu')
  await editor.click()
  await composer.getByTestId('composer-add').click()
  await page.getByTestId('composer-slash-trigger').click()
  await expect(editor).toHaveText('/')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('/demo-skill')
})

test('keeps the native caret visible in an empty focused composer', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const input = page.getByTestId('composer-editor')
  await input.click()
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('display', 'block')
  const styles = await input.evaluate((element) => ({
    caret: getComputedStyle(element).caretColor,
    text: getComputedStyle(element).color,
    placeholderPosition: getComputedStyle(element, '::before').position,
    height: element.getBoundingClientRect().height,
    hasSelection: element.contains(window.getSelection()?.anchorNode ?? null)
  }))
  expect(styles.caret).toBe(styles.text)
  expect(styles.placeholderPosition).toBe('absolute')
  expect(styles.height).toBeGreaterThan(0)
  expect(styles.hasSelection).toBe(true)
  await input.pressSequentially('hello')
  await expect(input).toHaveText('hello')
  await input.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await input.press('Backspace')
  await expect(input).toHaveText('')
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('display', 'block')
})

test('keeps unavailable commands, file paths and composition in the editor', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const editor = page.getByTestId('composer-editor')
  const menu = page.getByTestId('composer-slash-menu')
  await editor.fill('/name')
  await expect(menu.getByRole('option', { name: /^\/name/ })).toHaveAttribute(
    'aria-disabled',
    'true'
  )
  await editor.press('Enter')
  await expect(editor).toHaveText('/name')
  await editor.fill('/Users/fixture/project')
  await expect(menu).toBeHidden()

  await editor.evaluate((node) => {
    node.textContent = '/'
    window.getSelection()?.collapse(node.firstChild ?? node, 1)
    node.dispatchEvent(new InputEvent('input', { bubbles: true, data: '/', isComposing: true }))
    node.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true })
    )
  })
  await expect(editor).toHaveText('/')
  await expect(menu).toBeHidden()
  await editor.dispatchEvent('compositionend')
  await expect(menu).toBeVisible()
  await editor.press('Escape')
  await expect(menu).toBeHidden()
  await expect(editor).toHaveText('/')
})

test('keeps the model submenu adjacent to its vendor panel', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  for (const size of [
    { width: 1600, height: 900 },
    { width: 1280, height: 900 },
    { width: 1000, height: 700 },
    { width: 800, height: 650 }
  ]) {
    await page.setViewportSize(size)
    const toolbar = await page.locator('.command-console-controls').evaluate((node) => {
      const row = node.getBoundingClientRect()
      const boxes = [...node.querySelectorAll('button')]
        .map((button) => button.getBoundingClientRect())
        .filter((box) => box.width > 0)
      const centers = boxes.map((box) => box.y + box.height / 2)
      return {
        contained: boxes.every((box) => box.left >= row.left && box.right <= row.right + 1),
        centerSpread: Math.max(...centers) - Math.min(...centers)
      }
    })
    expect(toolbar.contained).toBe(true)
    expect(toolbar.centerSpread).toBeLessThan(2)
    const triggerLayout = await page.getByTestId('workspace-model-select').evaluate((picker) => {
      const name = picker.querySelector('[data-testid="composer-model-name"]')!
      const thinking = picker.querySelector('[data-testid="composer-thinking-level"]')!
      const range = document.createRange()
      range.selectNodeContents(name)
      return {
        nameVisible: name.getBoundingClientRect().width > 0,
        gap: thinking.getBoundingClientRect().left - range.getBoundingClientRect().right,
        icons: [...picker.querySelectorAll('svg')].filter(
          (icon) => icon.getBoundingClientRect().width > 0
        ).length,
        tooltip: picker.querySelector('button')!.title
      }
    })
    if (triggerLayout.nameVisible) {
      expect(triggerLayout.gap).toBeGreaterThanOrEqual(0)
      expect(triggerLayout.gap).toBeLessThanOrEqual(10)
    }
    expect(triggerLayout.icons).toBeGreaterThanOrEqual(2)
    expect(triggerLayout.tooltip).toBeTruthy()
    await page.getByTestId('workspace-model-select').getByRole('button').click()
    const vendors = page.getByTestId('composer-vendor-panel')
    const models = page.getByTestId('composer-model-panel')
    const recommended = models.locator('[data-testid="composer-browse-providers"]')
    await expect(models).toBeVisible()
    if (await recommended.isVisible()) {
      await recommended.click()
      await vendors.locator('[data-select-cascade-group]').first().click()
    }
    await expect(vendors).toBeVisible()
    await expect(models).toBeVisible()
    async function bottomGap() {
      const vendorBox = (await vendors.boundingBox())!
      const modelBox = (await models.boundingBox())!
      return Math.abs(vendorBox.y + vendorBox.height - modelBox.y - modelBox.height)
    }
    await expect.poll(bottomGap).toBeLessThanOrEqual(2)
    await page.getByTestId('composer-model-search').fill('no-matching-model')
    await expect.poll(bottomGap).toBeLessThanOrEqual(2)
    await page.keyboard.press('Escape')
  }
})

test('closes the model picker after mouse or keyboard selection', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const trigger = page.getByTestId('workspace-model-select').getByRole('button')
  const panel = page.getByTestId('composer-model-panel')
  const vendors = page.getByTestId('composer-vendor-panel')
  for (const [modelName, keyboard] of [
    ['Claude Sonnet 4', false],
    ['GPT-4o', true]
  ] as const) {
    await trigger.click()
    await expect(panel).toBeVisible()
    const browse = panel.getByTestId('composer-browse-providers')
    if (await browse.isVisible()) await browse.click()
    await vendors.getByRole('button', { name: keyboard ? /openai/i : /anthropic/i }).click()
    const option = panel.getByRole('option', { name: modelName, exact: true })
    await expect(option).toHaveAttribute('aria-selected', 'false')
    if (keyboard) {
      await option.focus()
      await option.press('Enter')
    } else {
      await option.click()
    }
    await expect(panel).toHaveCount(0)
    await expect(vendors).toHaveCount(0)
    await expect(trigger).toContainText(modelName)
    await expect(trigger).toBeFocused()
  }
})

test('keeps maximum thinking effects inside the model panel without blank scrolling', async ({
  page
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // Configure an adjustable model explicitly; non-reasoning models no longer
  // advertise an unrestricted rail merely for the visual effect.
  await page.evaluate(async () => {
    const active = await window.piSwitch.models.getActive()
    const model = (await window.piSwitch.models.list()).find(
      (m) => m.providerId === active.providerKey && m.modelId === active.modelId
    )!
    await window.piSwitch.models.update(model.id, {
      ...model,
      reasoning: true,
      thinkingLevels: { off: 'none', low: 'low', high: 'high', xhigh: 'xhigh', max: 'max' }
    })
  })
  await page.locator('a[href="#/workspace"]').click()
  for (const size of [
    { width: 1280, height: 900 },
    { width: 1000, height: 700 },
    { width: 800, height: 600 }
  ]) {
    await page.setViewportSize(size)
    await page.getByTestId('workspace-model-select').getByRole('button').click()
    const panel = page.getByTestId('composer-model-panel')
    const slider = page.getByTestId('composer-thinking-slider')
    await slider.focus()
    await slider.press('End')
    await expect(page.getByTestId('composer-thinking-forbidden')).toBeVisible()
    await slider.press('ArrowLeft')
    await expect(page.getByTestId('composer-thinking-forbidden')).toBeHidden()
    await slider.press('ArrowRight')
    await expect(page.getByTestId('composer-thinking-forbidden')).toBeVisible()
    await panel.evaluate(async (element) => {
      const rays = element.querySelector('.thinking-forbidden__rays')!
      for (const animation of rays.getAnimations()) {
        animation.pause()
        animation.currentTime = 1600
      }
      await new Promise(requestAnimationFrame)
    })
    const metrics = await panel.evaluate((element) => {
      const panel = element as HTMLElement
      panel.scrollTop = 100000
      panel.scrollLeft = 100000
      return {
        x: panel.scrollLeft,
        y: panel.scrollTop,
        width: panel.clientWidth,
        scrollWidth: panel.scrollWidth,
        height: panel.clientHeight,
        scrollHeight: panel.scrollHeight
      }
    })
    expect(metrics.x).toBe(0)
    expect(metrics.y).toBe(0)
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.width + 1)
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.height + 1)
    await page.screenshot({ path: testInfo.outputPath(`thinking-panel-${size.width}.png`) })
    await page.keyboard.press('Escape')
  }
})
