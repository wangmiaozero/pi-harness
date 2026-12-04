import { test, expect } from './fixtures'

test('mentions installed Skills from the workspace composer', async ({ page }) => {
  await page.locator('a[href="#/workspace"]').click()
  const composer = page.getByTestId('chat-composer')
  const input = composer.getByTestId('composer-editor')

  await input.click()
  await expect
    .poll(() => input.evaluate((element) => getComputedStyle(element).boxShadow))
    .toBe('none')
  await input.pressSequentially('Use @demo')
  const menu = page.getByTestId('composer-skill-menu')
  await expect(menu).toBeVisible()
  await expect(menu).toContainText('demo-skill')
  const menuBox = await menu.boundingBox()
  expect(menuBox?.width).toBeLessThanOrEqual(560)

  await input.press('Enter')
  await expect(input).toHaveText('Use')
  const chip = composer.getByTestId('composer-skill-chip')
  await expect(chip).toContainText('@demo-skill')
  await expect(menu).toHaveCount(0)

  await chip.getByRole('button').click()
  await expect(chip).toHaveCount(0)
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
  await expect(menu.getByRole('option')).toHaveAttribute('aria-disabled', 'true')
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
