import { test, expect } from './fixtures'

test.describe('Models', () => {
  test('manages models from their provider in the unified page', async ({ page }) => {
    await page.locator('a[href="#/models"]').click()
    await expect(page.getByRole('button', { name: 'OpenCode', exact: true })).toHaveCount(0)
    const provider = page.getByTestId('provider-manage-models').first()
    const name = await provider.locator('span').first().textContent()
    await provider.click()
    await expect(
      page.locator('[aria-current="page"]').filter({ hasText: name!.trim() })
    ).toBeVisible()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(1)
    await page.getByTestId('provider-tab-providers').click()
    await expect(page.getByTestId('provider-row')).toHaveCount(2)
  })

  test('fills current model defaults on typing and selection while preserving manual values', async ({
    page
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text())
    })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await page.getByRole('button', { name: /新建模型|New model/ }).click()
    const dialog = page.getByRole('dialog')
    const id = dialog.getByLabel(/模型 ID|Model ID/)
    const context = dialog.getByLabel(/上下文窗口|Context window/)
    const output = dialog.getByLabel(/最大输出 token|Max output tokens/)
    await id.fill('gpt-6.3-astra')
    await id.press('Escape')
    await expect(context).toHaveValue('1050000')
    await expect(output).toHaveValue('128000')
    for (const name of [
      /视觉理解|Image understanding/,
      /工具|Tools/,
      /推理|Reasoning/,
      /流式|Streaming/
    ])
      await expect(dialog.getByRole('checkbox', { name })).toBeChecked()
    await dialog.getByRole('button', { name: /显示高级选项|Show advanced/ }).click()
    await expect(dialog.getByLabel('off', { exact: true })).toHaveValue('')
    await expect(dialog.getByLabel('max', { exact: true })).toHaveValue('max')
    await context.fill('50000')
    await id.fill('unknown-local-model')
    await id.press('Escape')
    await expect(context).toHaveValue('50000')
    await expect(output).toHaveValue('8192')
    await expect(dialog.getByLabel('medium', { exact: true })).toHaveValue('medium')
    await expect(dialog.getByLabel('max', { exact: true })).toHaveValue('')
    await context.fill('')
    await id.fill('gpt-6-luna')
    await page.getByRole('button', { name: /GPT-6 Luna/ }).click()
    await expect(output).toHaveValue('128000')
    await expect(dialog.getByLabel('off', { exact: true })).toHaveValue('none')
    await expect(context).toHaveValue('1050000')
    await context.fill('1050000')
    await dialog.getByRole('button', { name: /保存|Save/ }).click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: /模型已创建|Model created/ })
    ).toBeVisible()
    await expect
      .poll(async () => ({ dialogs: await dialog.count(), errors: pageErrors }))
      .toEqual({ dialogs: 0, errors: [] })
    const saved = await page.evaluate(async () =>
      (await window.piSwitch.models.list()).find((m) => m.modelId === 'gpt-6-luna')
    )
    expect(saved).toMatchObject({
      contextWindow: 1050000,
      maxOutputTokens: 128000,
      vision: true,
      tools: true,
      reasoning: true,
      streaming: true,
      thinkingLevels: { off: 'none', minimal: null, max: 'max' }
    })
  })
  test('requires a configured provider before models can be managed', async ({ page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.evaluate(async () => {
      const providers = (await window.piSwitch?.providers.list()) ?? []
      for (const provider of providers) {
        await window.piSwitch?.providers.delete(provider.key, { overwrite: true })
      }
    })

    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await expect(page.getByTestId('provider-tab-models')).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByText(/请先添加提供商，再配置模型|Configure a provider before/)
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /新建模型|New model/ })).toBeDisabled()
    await page.getByRole('button', { name: /新建提供商|New provider/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('keeps model actions aligned and fixed to the right', async ({ page }) => {
    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.setViewportSize({ width: 960, height: 720 })
    await page.locator('a[href="#/models"]').click()

    await page.getByTestId('provider-tab-models').click()

    const table = page.getByTestId('models-table-scroll')
    const actionCells = page.getByTestId('model-action-cell')
    await expect(actionCells).toHaveCount(2)
    const summary = page.getByTestId('active-model-summary')
    const create = page.getByRole('button', { name: /新建模型|New model/ })
    await expect(summary).toContainText('2 / 2')
    await expect(create).toHaveCSS('border-top-width', '0px')
    const [summaryBox, createBox] = await Promise.all([summary.boundingBox(), create.boundingBox()])
    expect(summaryBox!.x + summaryBox!.width).toBeLessThan(createBox!.x)
    expect(summaryBox!.y + summaryBox!.height / 2).toBeCloseTo(
      createBox!.y + createBox!.height / 2,
      0
    )

    const before = await actionCells.evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().left)
    )
    expect(new Set(before.map(Math.round)).size).toBe(1)

    await table.evaluate((element) => {
      element.scrollLeft = element.scrollWidth
    })
    const [tableBox, actionBox] = await Promise.all([
      table.boundingBox(),
      actionCells.first().boundingBox()
    ])
    expect(tableBox).not.toBeNull()
    expect(actionBox).not.toBeNull()
    expect(Math.abs(actionBox!.x + actionBox!.width - tableBox!.x - tableBox!.width)).toBeLessThan(
      3
    )
  })

  test('prevents duplicate model ids before save', async ({ page }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await page.getByRole('button', { name: /新建模型|New model/ }).click()

    const dialog = page.getByRole('dialog')
    await page.mouse.click(5, 5)
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
    const modelId = dialog.getByLabel(/模型 ID|Model ID/)
    await modelId.fill('gpt-4o')
    await expect(dialog).toContainText(/已存在模型.*gpt-4o|Model.*gpt-4o.*already exists/)
    await expect(dialog.getByRole('button', { name: /保存|Save/ })).toBeDisabled()

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test('saves the video capability from the model dialog', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text())
    })

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(2)
    const testActions = page.getByTestId('model-test-action')
    const testableBefore = await testActions.count()
    expect(testableBefore).toBeGreaterThan(0)
    await page
      .getByTestId('model-action-cell')
      .first()
      .getByRole('button', { name: /编辑|Edit/ })
      .click()

    const dialog = page.getByRole('dialog')
    const modelId = await dialog.getByLabel(/模型 ID|Model ID/).inputValue()
    // A media capability brings its paid-request timeout with it.
    await expect(dialog.getByTestId('model-media-timeout')).toHaveCount(0)
    await dialog.locator('label:has([data-testid="model-media-video"])').click()
    await expect(dialog.getByTestId('model-media-video')).toBeChecked()
    await expect(dialog.getByTestId('model-video-t2v')).toBeChecked()
    await expect(dialog.getByTestId('model-media-timeout')).toBeVisible()
    await dialog.getByTestId('model-media-timeout').fill('180')
    // A video model also carries the prompt ceiling the vendor enforces.
    await expect(dialog.getByTestId('model-prompt-limit')).toBeVisible()
    await dialog.getByTestId('model-prompt-limit').fill('1800')
    // Accepted values are the model's own, not a shared vendor list.
    await dialog.getByTestId('model-video-constraint-duration').fill('30')
    await dialog.getByTestId('model-video-constraint-aspect-ratio').fill('16:9, 9:16')

    await dialog.getByRole('button', { name: /保存|Save/ }).click()
    await expect(dialog).toHaveCount(0)
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: /模型已更新|Model updated/ })
    ).toBeVisible()
    await expect(page.getByTestId('model-flag-video')).toHaveCount(1)

    const saved = await page.evaluate(
      async (id) => (await window.piSwitch.models.list()).find((model) => model.modelId === id),
      modelId
    )
    expect(saved?.capabilities.video).toEqual({ t2v: true, i2v: false })
    expect((saved?.metadata as { media?: { timeoutMs?: number } }).media?.timeoutMs).toBe(180_000)
    expect(
      (saved?.metadata as { media?: { maxPromptLength?: number } }).media?.maxPromptLength
    ).toBe(1_800)
    // The configuration is the model's own models.json block.
    expect(saved?.video?.constraints).toEqual({
      duration: { values: [30] },
      aspectRatio: { values: ['16:9', '9:16'] }
    })
    await expect(page.getByTestId('model-test-action')).toHaveCount(testableBefore - 1)
    expect(pageErrors).toEqual([])
  })

  test('carries the openai-videos reference shape and warns about a relayed model', async ({
    page
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await page
      .getByTestId('model-action-cell')
      .first()
      .getByRole('button', { name: /编辑|Edit/ })
      .click()

    const dialog = page.getByRole('dialog')
    const modelId = await dialog.getByLabel(/模型 ID|Model ID/).inputValue()
    await dialog.locator('label:has([data-testid="model-media-video"])').click()
    // The shape only exists for the protocol that has one.
    await expect(dialog.getByTestId('model-video-openai-reference')).toHaveCount(0)

    await dialog.getByTestId('model-video-protocol').getByRole('button').click()
    await page.getByRole('option', { name: 'openai-videos' }).click()
    await expect(dialog.getByTestId('model-video-openai-reference')).toBeVisible()
    // A non-Sora model on /v1/videos is only a relay convention.
    await expect(dialog.getByTestId('model-video-relay-hint')).toBeVisible()

    await dialog.getByTestId('model-video-openai-reference').getByRole('button').click()
    await page.getByRole('option', { name: /JSON/ }).click()
    await dialog.getByRole('button', { name: /保存|Save/ }).click()
    await expect(dialog).toHaveCount(0)

    const saved = await page.evaluate(
      async (id) => (await window.piSwitch.models.list()).find((model) => model.modelId === id),
      modelId
    )
    expect(
      (saved?.metadata as { media?: { protocol?: string; openaiReference?: string } }).media
    ).toMatchObject({ protocol: 'openai-videos', openaiReference: 'json' })
    expect(pageErrors).toEqual([])
  })

  test('opens Images with the selected model from the image capability action', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(2)
    await page
      .getByTestId('model-action-cell')
      .first()
      .getByRole('button', { name: /编辑|Edit/ })
      .click()

    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(/显示名称|Display name/).fill('Studio Fixture')
    await dialog.locator('label:has([data-testid="model-media-image"])').click()
    await expect(dialog.getByTestId('model-media-image')).toBeChecked()
    // Image models share the same paid-request timeout field.
    await expect(dialog.getByTestId('model-media-timeout')).toBeVisible()
    await dialog.getByRole('button', { name: /保存|Save/ }).click()
    await expect(dialog).toHaveCount(0)

    await expect(page.getByTestId('model-flag-image')).toHaveCount(1)
    const use = page.getByRole('button', { name: /^使用$|^Use$/ })
    const actions = page.getByTestId('model-action-cell').filter({ has: use })
    await expect(actions.getByTestId('model-test-action')).toHaveCount(0)
    const visibility = actions.getByTestId('model-images-switch')
    await expect(visibility).toBeChecked()
    await visibility.click()
    await expect(use).toBeDisabled()
    await visibility.click()
    await use.click()
    await expect(page).toHaveURL(/#\/images$/)
    await expect(page.getByTestId('image-studio-model')).toContainText('Studio Fixture')
    await expect(page.getByTestId('media-sidebar')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test('filters the model table by capability from the column header', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(2)

    const filter = page.getByTestId('models-capability-filter')
    await expect(filter).toHaveAttribute('aria-expanded', 'false')
    await filter.click()
    await expect(filter).toHaveAttribute('aria-expanded', 'true')

    // Reasoning is the one capability the two fixture models do not share.
    await page.getByTestId('models-capability-filter-reasoning').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(1)
    await expect(filter).toHaveAttribute('aria-expanded', 'true')
    await expect(filter).toHaveText('1')

    // Selecting another capability narrows further instead of widening.
    await page.getByTestId('models-capability-filter-vision').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(1)
    await expect(filter).toHaveText('2')

    // Both fixture models see images, so the filter opens back up to the full list.
    await page.getByTestId('models-capability-filter-reasoning').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(2)

    await page.getByTestId('models-capability-filter-clear').click()
    await expect(page.getByTestId('model-action-cell')).toHaveCount(2)
    await expect(page.getByTestId('models-capability-filter-clear')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test('sets capabilities and video protocol for the checked models', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text())
    })

    await expect(page.getByText('Pi-Harness').first()).toBeVisible({ timeout: 30_000 })
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()

    const rows = page.locator('[data-testid^="model-select-"]')
    await expect(rows).toHaveCount(2)
    const ids = await page.evaluate(async () =>
      (await window.piSwitch.models.list()).map((model) => model.modelId)
    )

    // Nothing checked yet: the button is still visible and says what to do.
    await page.getByTestId('models-batch-capabilities').click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: '请先勾选至少一个模型' })
    ).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByTestId('models-select-all').check()
    await expect(page.getByTestId('models-selected-count')).toHaveText('2')
    // Selecting rows brings the action forward as well as keeping it in the header.
    const bar = page.getByTestId('models-selection-bar')
    await expect(bar).toContainText('已勾选 2 个模型')
    await expect(page.getByTestId('models-table-scroll')).toBeVisible()
    await expect(page.getByTestId('models-batch-capabilities')).toHaveAttribute(
      'aria-label',
      '批量设置能力'
    )
    await page.getByTestId('models-selection-batch').click()

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByTestId('models-batch-count')).toContainText('2')
    // Applying nothing keeps Save disabled.
    await expect(dialog.getByTestId('models-batch-apply')).toBeDisabled()
    // Video routing stays hidden until the batch turns video on.
    await expect(dialog.getByTestId('models-batch-video-protocol')).toHaveCount(0)

    // Video capability plus the routing it needs.
    await dialog.getByTestId('models-batch-video').click()
    await dialog.getByTestId('models-batch-vision').click()
    await expect(dialog.getByTestId('models-batch-video-protocol')).toBeVisible()
    await dialog.getByTestId('models-batch-video-protocol').getByRole('button').click()
    await page.getByRole('option', { name: 'openai-videos' }).click()
    // The paid-request timeout appears with the media capability it applies to.
    await dialog.getByTestId('models-batch-video-i2v').click()
    await dialog.getByTestId('models-batch-timeout').fill('240')

    await dialog.getByTestId('models-batch-apply').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('model-flag-video')).toHaveCount(2)
    await expect(page.getByTestId('model-video-badge')).toHaveCount(2)

    const saved = await page.evaluate(async () =>
      (await window.piSwitch.models.list()).map((model) => ({
        modelId: model.modelId,
        vision: model.vision,
        video: model.capabilities.video,
        media: (model.metadata as { media?: unknown }).media
      }))
    )
    expect(saved.map((model) => model.modelId).sort()).toEqual([...ids].sort())
    for (const model of saved) {
      expect(model.vision).toBe(true)
      expect(model.video).toEqual({ t2v: true, i2v: true })
      expect(model.media).toMatchObject({ protocol: 'openai-videos', timeoutMs: 240_000 })
    }
    expect(pageErrors).toEqual([])
  })
})
