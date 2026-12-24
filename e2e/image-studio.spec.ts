import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import type { Locator } from '@playwright/test'
import { expect, test } from './fixtures'

const modelId = 'gpt-image-2-2026-04-21'

test('downloads a reopened mislabeled WebP unchanged and preserves the unknown AVIF fallback', async ({
  page,
  electronApp,
  testUserData
}) => {
  const bytes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'pet-frame.webp'))
  const unknownBytes = Buffer.from('00000014667479706d6966310000000068656963', 'hex')
  await page.locator('a[href="#/images"]').click()
  await page.evaluate(
    async ({ base64, unknownBase64 }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('pi-harness-image-library', 1)
        request.onupgradeneeded = () =>
          request.result.createObjectStore('images', { keyPath: 'id' })
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction('images', 'readwrite')
          transaction.objectStore('images').put({
            id: 'legacy-webp',
            prompt: 'Legacy WebP',
            modelId: 'fixture',
            createdAt: 1,
            image: new Blob(
              [Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))],
              {
                type: 'application/octet-stream'
              }
            )
          })
          transaction.objectStore('images').put({
            id: 'legacy-false-avif',
            prompt: 'Unknown AVIF',
            modelId: 'fixture',
            createdAt: 2,
            image: new Blob([Uint8Array.from(atob(unknownBase64), (c) => c.charCodeAt(0))], {
              type: 'image/avif'
            })
          })
          transaction.oncomplete = () => resolve()
          transaction.onabort = () => reject(transaction.error)
        })
      } finally {
        db.close()
      }
    },
    { base64: bytes.toString('base64'), unknownBase64: unknownBytes.toString('base64') }
  )

  await page.reload()
  await expect(page.getByTestId('startup-animation')).toHaveCount(0)
  await page.getByTestId('image-studio-library').click()
  const card = page.getByTestId('studio-image').filter({ hasText: 'Legacy WebP' })
  await expect(card).toHaveCount(1)

  async function checkDownload(
    button: Locator,
    source: string,
    filename = 'fixture-1.webp',
    expected = bytes
  ) {
    const destination = path.join(testUserData, source + '-' + filename)
    await electronApp.evaluate(({ BrowserWindow }, target) => {
      const window = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible())!
      Reflect.deleteProperty(globalThis, 'studioImageDownload')
      window.webContents.session.once('will-download', (_event, item) => {
        const filename = item.getFilename()
        item.setSavePath(target)
        item.once('done', (_event, state) => {
          Reflect.set(globalThis, 'studioImageDownload', { filename, state })
        })
      })
    }, destination)
    await button.click()
    await expect
      .poll(() => electronApp.evaluate(() => Reflect.get(globalThis, 'studioImageDownload')))
      .toEqual({ filename, state: 'completed' })
    expect(fs.readFileSync(destination)).toEqual(expected)
  }

  await checkDownload(card.locator('a[download]'), 'gallery')
  await card.getByRole('button', { name: '生成结果' }).click()
  await checkDownload(page.getByTestId('chat-image-download'), 'preview')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('chat-image-preview')).toBeHidden()
  await card.getByTestId('studio-image-edit').click()
  await expect(page).toHaveURL(/#\/images\/edit\/legacy-webp$/)
  await checkDownload(page.locator('a.image-editor__link[download]'), 'editor')

  await page.getByRole('button', { name: '返回图像' }).click()
  await page.getByTestId('image-studio-library').click()
  const unknown = page.getByTestId('studio-image').filter({ hasText: 'Unknown AVIF' })
  await checkDownload(
    unknown.locator('a[download]'),
    'unknown-gallery',
    'fixture-2.png',
    unknownBytes
  )
  await unknown.getByRole('button', { name: '生成结果' }).click()
  await expect(page.getByTestId('chat-image-download')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('chat-image-preview')).toBeHidden()
  await unknown.getByTestId('studio-image-edit').click()
  await expect(page).toHaveURL(/#\/images\/edit\/legacy-false-avif$/)
  await checkDownload(
    page.locator('a.image-editor__link[download]'),
    'unknown-editor',
    'fixture-2.png',
    unknownBytes
  )
})

async function waitForTemplateArt(studio: Locator): Promise<void> {
  const templates = studio.getByTestId(/^image-template-/)
  await expect(templates).toHaveCount(8)
  await templates.locator('.image-template__art').evaluateAll(async (elements) => {
    const sources = new Set(elements.map((element) => getComputedStyle(element).backgroundImage))
    await Promise.all(
      Array.from(sources, (source) => {
        const image = new Image()
        image.src = source.slice(5, -2)
        return image.decode()
      })
    )
  })
}

test('opens Images below Home and shows the gallery with a floating composer', async ({
  page
}, testInfo) => {
  const links = page.getByTestId('app-navigation-rail').locator('nav a')
  await expect(links.nth(1)).toHaveAttribute('href', '#/images')
  await links.nth(1).click()
  const studio = page.getByTestId('image-studio')
  await expect(studio).toBeVisible()
  await expect(studio.getByTestId('image-studio-featured')).toHaveAttribute('aria-pressed', 'true')
  const model = studio.getByRole('button', { name: '选择模型' })
  await model.click()
  await expect(page.getByRole('option', { name: '暂无已配置的图像模型' })).toBeDisabled()
  await expect(page).toHaveURL(/#\/images$/)
  await model.press('Escape')
  await expect(studio.getByRole('button', { name: '输出尺寸' })).toHaveCount(0)
  await expect(studio.getByRole('button', { name: '生成设置' })).toHaveCount(0)
  await expect(studio.getByTestId('image-studio-generate')).toBeDisabled()
  const gallery = studio.getByRole('main')
  const prompt = studio.getByTestId('image-studio-prompt')
  const galleryBox = (await gallery.boundingBox())!
  const promptBox = (await prompt.boundingBox())!
  const studioBox = (await studio.boundingBox())!
  expect(promptBox.y).toBeGreaterThanOrEqual(galleryBox.y + galleryBox.height)
  expect(promptBox.y + promptBox.height).toBeLessThanOrEqual(studioBox.y + studioBox.height)
  await waitForTemplateArt(studio)
  await expect(studio.getByRole('button', { name: '沙丘远征' })).toBeVisible()
  await expect(studio.getByTestId('image-template-landscape')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('image-studio-layout.png') })
  await studio.getByRole('button', { name: '水墨山水' }).click()
  const featuredDialog = page.getByTestId('image-template-dialog')
  await expect(featuredDialog).toContainText('传统中国水墨山水画')
  await featuredDialog.getByRole('button', { name: '关闭' }).click()
  await expect(featuredDialog).toHaveCount(0)

  await studio.getByTestId('image-studio-templates').click()
  const landscape = studio.getByRole('button', { name: '高山蓝调时刻' })
  await expect(landscape).toHaveAccessibleDescription(/中画幅胶片风光摄影/)
  await waitForTemplateArt(studio)
  await expect(studio.getByTestId('image-template-cinematic')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('image-studio-templates.png') })
  const mode = studio.getByRole('button', { name: '选择创作模式' })
  await mode.click()
  const modes = page.getByRole('listbox', { name: '选择创作模式' })
  await expect(modes.getByRole('option')).toHaveText([
    /图片生成/,
    /手机壁纸/,
    /桌面壁纸/,
    /头像设计/,
    /海报设计/,
    /商品摄影/,
    /SVG 绘图/,
    /自定义/
  ])
  await expect(modes.getByRole('option', { name: 'SVG 绘图' })).toBeDisabled()
  await expect(modes).not.toContainText('imageOptions.')
  await page.screenshot({ path: testInfo.outputPath('image-studio-modes.png') })
  await mode.press('Escape')
  await expect(modes).toHaveCount(0)
  await expect(mode).toBeFocused()
  await mode.click()
  await modes.getByRole('option', { name: '自定义' }).click()
  const custom = page.getByRole('dialog', { name: '自定义创作模式' })
  await expect(custom.getByRole('button', { name: '保存并使用' })).toBeDisabled()
  await custom.getByLabel('创作要求').fill('未保存的要求')
  await custom.getByRole('button', { name: '取消' }).click()
  await expect(custom).toHaveCount(0)
  await mode.click()
  await expect(modes.getByRole('option', { name: '图片生成' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await modes.getByRole('option', { name: '自定义' }).click()
  await expect(custom.getByLabel('创作要求')).toHaveValue('')
  await custom.getByLabel('创作要求').press('Escape')
  await expect(custom).toHaveCount(0)
  await landscape.click()
  const templateDialog = page.getByTestId('image-template-dialog')
  await expect(templateDialog).toBeVisible()
  await expect(templateDialog).toContainText('中画幅胶片风光摄影')
  await expect(templateDialog.getByText('画质')).toHaveCount(0)
  await expect(templateDialog.getByRole('heading', { name: '高山蓝调时刻' })).toBeVisible()
  await templateDialog.getByTestId('image-template-apply').click()
  await expect(templateDialog).toHaveCount(0)
  await expect(prompt).toHaveValue(/中画幅胶片风光摄影/)
})

test('keeps the Images model picker independent from model visibility in chat', async ({
  page
}) => {
  await page.evaluate(async (knownModelId) => {
    await window.piSwitch.providers.create({
      key: 'visibility-fixture',
      name: 'Gallery Fixture',
      displayName: 'Gallery Fixture',
      protocol: 'openai-completions',
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: null,
      headers: {},
      authHeader: false,
      enabled: true,
      timeout: null,
      defaultModelId: knownModelId
    })
    await window.piSwitch.models.create({
      providerId: 'visibility-fixture',
      modelId: 'endpoint-91',
      displayName: 'Custom Engine',
      protocol: 'openai-completions',
      enabled: true,
      reasoning: false,
      vision: false,
      tools: false,
      streaming: true,
      contextWindow: null,
      maxOutputTokens: null
    })
  }, modelId)
  await page.reload()
  await page.locator('a[href="#/models"]').click()
  await page.getByTestId('provider-tab-models').click()
  const hide = page.getByRole('switch', { name: `在图像中显示 · ${modelId}` })
  const show = page.getByRole('switch', { name: '在图像中显示 · Custom Engine' })
  await expect(hide).toBeChecked()
  await expect(show).not.toBeChecked()
  await hide.click()
  await expect(hide).not.toBeChecked()
  await show.click()
  await expect(show).toBeChecked()
  const visibility = await page.evaluate(async () =>
    (await window.piSwitch.models.list())
      .filter((model) => model.providerId === 'visibility-fixture')
      .map(({ enabled, showInImages }) => ({ enabled, showInImages }))
  )
  expect(visibility).toEqual([
    { enabled: true, showInImages: false },
    { enabled: true, showInImages: true }
  ])

  await page.reload()
  await page.locator('a[href="#/images"]').click()
  await page.getByRole('button', { name: '选择模型' }).click()
  await page.locator('[data-select-cascade-group]').filter({ hasText: 'Gallery Fixture' }).hover()
  const submenu = page.locator('[data-select-cascade-submenu]')
  await expect(submenu.getByRole('option', { name: modelId })).toHaveCount(0)
  await submenu.getByRole('option', { name: 'Custom Engine' }).click()
  await expect(page.getByTestId('image-studio-model')).toContainText('Custom Engine')
})

test('selects image models from all configured providers including hidden models and uses their chosen strength', async ({
  page
}, testInfo) => {
  const imagePath = path.join(import.meta.dirname, 'fixtures', 'portrait.png')
  const image = fs.readFileSync(imagePath)
  const requests: { url: string; contentType: string; body: string }[] = []
  const generation = Promise.withResolvers<void>()
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push({
      url: request.url ?? '',
      contentType: request.headers['content-type'] ?? '',
      body: Buffer.concat(chunks).toString('utf8')
    })
    if (request.url === '/v1/images/generations') await generation.promise
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Image API fixture did not bind')
    await page.evaluate(
      async ({ baseUrl, modelId }) => {
        const common = {
          protocol: 'openai-completions' as const,
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null
        }
        await window.piSwitch.providers.create({
          ...common,
          key: 'first-fixture',
          name: 'First Studio',
          displayName: 'First Studio',
          baseUrl: baseUrl.replace('/v1', '/first/v1'),
          defaultModelId: 'gpt-image-1.5'
        })
        await window.piSwitch.providers.create({
          ...common,
          key: 'art-fixture',
          name: 'Second Studio',
          displayName: 'Second Studio',
          baseUrl,
          defaultModelId: modelId
        })
        const hidden = (await window.piSwitch.models.list()).find(
          (model) => model.modelId === modelId && model.providerId === 'art-fixture'
        )!
        await window.piSwitch.models.setVisibility([{ id: hidden.id, enabled: false }])
      },
      { baseUrl: `http://127.0.0.1:${address.port}/v1`, modelId }
    )

    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/images"]').click()
    await expect(page).toHaveURL(/#\/images$/)

    const studio = page.getByTestId('image-studio')
    await studio.getByRole('button', { name: '选择模型' }).click()
    const vendors = page.locator('[data-select-cascade-group]')
    const first = vendors.filter({ hasText: 'First Studio' })
    await expect(first).toBeVisible()
    await first.hover()
    await expect(
      page.locator('[data-select-cascade-submenu]').getByRole('option', { name: 'gpt-image-1.5' })
    ).toBeEnabled()
    const second = vendors.filter({ hasText: 'Second Studio' })
    await second.hover()
    await waitForTemplateArt(studio)
    await page.screenshot({ path: testInfo.outputPath('image-studio-model-menu.png') })
    await page
      .locator('[data-select-cascade-submenu]')
      .getByRole('option', { name: modelId })
      .click()
    await expect(page.getByTestId('image-studio-model')).toContainText(modelId)
    await expect(page).toHaveURL(/#\/images$/)
    const quality = studio.getByRole('button', { name: '生成设置' })
    await quality.click()
    const slider = page
      .getByRole('dialog', { name: '生成设置' })
      .getByRole('slider', { name: '画质' })
    await expect(slider).toHaveAttribute('aria-valuetext', '自动')
    const sliderBox = (await slider.boundingBox())!
    await slider.click({ position: { x: sliderBox.width * 0.65, y: sliderBox.height / 2 } })
    await expect(slider).toHaveAttribute('aria-valuetext', '中')
    await page.screenshot({ path: testInfo.outputPath('image-studio-strength.png') })
    await slider.press('End')
    await expect(slider).toHaveAttribute('aria-valuetext', '高')
    await slider.press('Escape')
    await expect(slider).toHaveCount(0)
    await expect(quality).toHaveText('高')
    await expect(studio.getByRole('button', { name: '输出尺寸' })).toHaveCount(0)
    const prompt = page.getByTestId('image-studio-prompt')
    await prompt.fill('A study of coastal light')
    const mode = page.getByTestId('image-studio-mode').getByRole('button')
    const modes = page.getByRole('listbox', { name: '选择创作模式' })
    const custom = page.getByRole('dialog', { name: '自定义创作模式' })
    await mode.click()
    await modes.getByRole('option', { name: '自定义' }).click()
    await custom.getByLabel('模式名称').fill('海岸摄影')
    await custom.getByLabel('创作要求').fill('使用暖色侧光')
    await custom.getByText('3:2', { exact: true }).click()
    await expect(custom.getByRole('radio', { name: '3:2' })).toBeChecked()
    await page.screenshot({
      path: testInfo.outputPath('image-studio-custom.png'),
      animations: 'disabled'
    })
    await custom.getByRole('button', { name: '保存并使用' }).click()
    await expect(studio.getByRole('button', { name: '自定义创作模式' })).toContainText('海岸摄影')
    await expect(studio.getByText('3:2 · 1536 × 1024')).toBeVisible()
    await mode.click()
    await modes.getByRole('option', { name: '自定义' }).click()
    await custom.getByLabel('创作要求').fill('冷色调')
    await custom.getByRole('button', { name: '取消' }).click()
    await expect(prompt).toHaveValue('A study of coastal light')
    await prompt.press('Enter')
    const editor = page.getByTestId('image-editor')
    await expect(editor.getByTestId('image-editor-pending')).toBeVisible()
    await editor.getByRole('button', { name: '返回图像' }).click()
    await studio.getByTestId('image-studio-pending').getByRole('button').click()
    await expect(editor.getByTestId('image-editor-pending')).toBeVisible()
    generation.resolve()
    await expect(page).toHaveURL(/#\/images\/edit\/[\w-]+$/)
    const canvas = editor.getByTestId('image-editor-canvas')
    const shown = canvas.getByRole('img')
    await expect(shown).toBeVisible()
    await shown.evaluate((element: HTMLImageElement) => element.decode())
    const versions = editor.getByTestId('image-editor-version')
    await expect(versions).toHaveCount(1)
    await expect(prompt).toHaveValue('')
    expect(requests[0]?.url).toBe('/v1/images/generations')
    expect(JSON.parse(requests[0]!.body)).toEqual({
      model: modelId,
      prompt: '使用暖色侧光\n\nA study of coastal light',
      size: '1536x1024',
      quality: 'high'
    })

    await editor.getByRole('button', { name: '自定义创作模式' }).click()
    await expect(custom.getByLabel('创作要求')).toHaveValue('使用暖色侧光')
    await custom.getByRole('button', { name: '取消' }).click()
    await mode.click()
    await modes.getByRole('option', { name: '图片生成' }).click()
    await canvas.click()
    const markup = page.getByRole('dialog', { name: '标注修改' })
    await expect(markup).toBeVisible()
    const brushSize = markup.getByRole('slider', { name: '大小' })
    await expect(brushSize).toHaveAttribute('aria-valuetext', '5%')
    await page.screenshot({
      path: testInfo.outputPath('image-studio-brush-size.png'),
      animations: 'disabled'
    })
    const brushSizeBox = (await brushSize.boundingBox())!
    const sliderY = brushSizeBox.y + brushSizeBox.height / 2
    await page.mouse.move(brushSizeBox.x + brushSizeBox.width * 0.4, sliderY)
    await page.mouse.down()
    await page.mouse.move(brushSizeBox.x + brushSizeBox.width - 2, sliderY, { steps: 5 })
    await page.mouse.up()
    await expect(brushSize).toHaveAttribute('aria-valuetext', '14%')
    const stage = markup.getByTestId('image-markup-canvas')
    await expect(stage.locator('img')).toBeVisible()
    const box = (await stage.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, { steps: 6 })
    await page.mouse.up()
    const marks = markup.getByTestId('image-markup-item')
    await expect(marks).toHaveCount(1)
    const brushWidth = await stage
      .locator('img')
      .evaluate((image: HTMLImageElement) =>
        Math.max(4, Math.round(Math.min(image.naturalWidth, image.naturalHeight) * 0.14))
      )
    await expect(stage.locator('polyline')).toHaveAttribute('stroke-width', String(brushWidth))
    await marks.first().getByRole('textbox').fill('Replace the sky with warm clouds')
    await markup.getByTestId('image-markup-note').click()
    await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.75)
    await expect(marks).toHaveCount(2)
    await expect(marks.nth(1).getByRole('textbox')).toBeFocused()
    await marks.nth(1).getByRole('textbox').fill('Add a small sailboat')
    const drawArea = async (tool: string, x: number, y: number) => {
      await markup.getByTestId(tool).click()
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * (x + 0.13), box.y + box.height * (y + 0.14), {
        steps: 4
      })
      await page.mouse.up()
    }
    await drawArea('image-markup-rectangle', 0.18, 0.53)
    await expect(marks.nth(2).getByRole('textbox')).toBeFocused()
    await marks.nth(2).getByRole('textbox').fill('Remove the buoy')
    await drawArea('image-markup-ellipse', 0.77, 0.17)
    await expect(marks.nth(3).getByRole('textbox')).toBeFocused()
    await marks.nth(3).getByRole('textbox').fill('Add a crescent moon')
    await markup.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(marks).toHaveCount(3)
    await markup.getByRole('button', { name: '重做', exact: true }).click()
    await expect(marks.nth(3).getByRole('textbox')).toHaveValue('Add a crescent moon')
    await page.screenshot({ path: testInfo.outputPath('image-studio-markup.png') })
    await markup.getByTestId('image-markup-apply').click()
    await expect(markup).toHaveCount(0)
    const markChip = editor.getByTestId('image-editor-marks')
    await expect(markChip).toHaveText('4 处标注')

    await prompt.fill('Add warmer light')
    await page.getByTestId('image-studio-generate').click()
    await expect(versions).toHaveCount(2)
    await expect(versions.nth(1)).toHaveAttribute('aria-current', 'true')
    await expect(markChip).toHaveCount(0)
    await expect(prompt).toHaveValue('')
    expect(requests[1]?.url).toBe('/v1/images/edits')
    expect(requests[1]?.contentType).toContain('multipart/form-data')
    expect(requests[1]?.body).toContain('Add warmer light')
    expect(requests[1]?.body).toContain('1. Painted area at the top left')
    expect(requests[1]?.body).toContain('Replace the sky with warm clouds')
    expect(requests[1]?.body).toContain('2. Spot at the bottom right')
    expect(requests[1]?.body).toContain('Add a small sailboat')
    expect(requests[1]?.body).toContain('3. Rectangular area at the left')
    expect(requests[1]?.body).toContain('4. Oval area at the top right')
    expect(requests[1]?.body).toMatch(/name="mask"; filename="mask.png"/)
    expect(requests[1]?.body).toMatch(/name="quality"\r\n\r\nhigh/)
    expect(requests[1]?.body).not.toContain('name="size"')
    expect(requests[1]?.body).not.toContain('response_format')
    await page.screenshot({ path: testInfo.outputPath('image-studio-editor.png') })

    await editor.getByRole('button', { name: '返回图像' }).click()
    await expect(page).toHaveURL(/#\/images$/)
    const card = page.getByTestId('studio-image')
    await expect(card).toHaveCount(2)
    await expect(card.first()).toContainText('Add warmer light')
    await card.last().getByTestId('studio-image-edit').click()
    await expect(versions).toHaveCount(2)
    await expect(versions.first()).toHaveAttribute('aria-current', 'true')

    await page.reload()
    await expect(page.getByTestId('image-editor-version')).toHaveCount(2)
    await mode.click()
    await modes.getByRole('option', { name: '自定义' }).click()
    await expect(custom.getByLabel('模式名称')).toHaveValue('海岸摄影')
    await expect(custom.getByLabel('创作要求')).toHaveValue('使用暖色侧光')
    await expect(custom.getByRole('radio', { name: '3:2' })).toBeChecked()
    await custom.getByRole('button', { name: '取消' }).click()
    await page.locator('a[href="#/images"]').click()
    await page.getByTestId('image-studio-library').click()
    await expect(card).toHaveCount(2)
    await expect(card.first().getByRole('img')).toBeVisible()
    await card.first().getByRole('button', { name: '生成结果' }).click()
    await expect(page.getByTestId('chat-image-preview')).toBeVisible()
    await expect(page.getByTestId('chat-image-copy')).toBeVisible()
    await expect(page.getByTestId('chat-image-download')).toBeVisible()
  } finally {
    generation.resolve()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('keeps Step prompt enhancement and explicit SVG drawing separate from image generation', async ({
  page
}, testInfo) => {
  const requests: {
    path: string
    model: string
    prompt?: string
    size?: string
    messages?: unknown
  }[] = []
  let drawings = 0
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    requests.push({ ...body, path: request.url })
    response.writeHead(200, { 'Content-Type': 'application/json' })
    if (request.url === '/art/v1/images/generations') {
      const image = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
      response.end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
      return
    }
    const svg = body.messages[0].content.includes('SVG illustrations')
    if (svg) drawings++
    const content = svg
      ? drawings === 1
        ? '<svg>'
        : '<svg><rect width="864" height="1536" fill="orange"/></svg>'
      : 'Warm evening light'
    response.end(
      JSON.stringify({
        choices: [
          { finish_reason: svg && drawings === 1 ? 'length' : 'stop', message: { content } }
        ]
      })
    )
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Image API fixture did not bind')
    await page.evaluate(async (root) => {
      for (const [key, id] of [
        ['step', 'step-3.7-flash'],
        ['art', 'gpt-image-2']
      ] as const) {
        await window.piSwitch.providers.create({
          key,
          name: key,
          displayName: key,
          defaultModelId: id,
          baseUrl: root + '/' + key + '/v1',
          protocol: 'openai-completions',
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null
        })
      }
    }, `http://127.0.0.1:${address.port}`)
    await page.evaluate(() => window.piSwitch.settings.set({ theme: 'dark' }))
    await page.reload()
    await page.locator('a[href="#/models"]').click()
    await page.getByTestId('provider-tab-models').click()
    await expect(page.getByText('原生生图 · 图片编辑')).toBeVisible()
    await expect(page.getByText(/SVG 绘图/)).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('image-model-capabilities.png') })
    await page.locator('a[href="#/images"]').click()
    const mode = page.getByTestId('image-studio-mode').getByRole('button')
    const modes = page.getByRole('listbox', { name: '选择创作模式' })
    await mode.click()
    await expect(modes.getByRole('option', { name: '图片生成' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await modes.getByRole('option', { name: '手机壁纸' }).click()
    await expect(modes).toHaveCount(0)
    const picker = page.getByTestId('image-studio-model')
    await picker.click()
    await expect(page.locator('[data-select-cascade-group="step"]')).toHaveCount(0)
    await page.locator('[data-select-cascade-group="art"]').hover()
    await page.getByRole('option', { name: /gpt-image-2.*原生生图/ }).click()
    await expect(page.getByText('9:16 · 864 × 1536', { exact: true })).toBeVisible()
    await mode.click()
    await expect(modes.getByRole('option', { name: '手机壁纸' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await page.screenshot({ path: testInfo.outputPath('image-studio-modes-dark.png') })
    await modes.getByRole('option', { name: '桌面壁纸' }).click()
    await expect(page.getByText('16:9 · 1536 × 864', { exact: true })).toBeVisible()
    await expect(picker).toContainText('gpt-image-2')
    await mode.click()
    await modes.getByRole('option', { name: '手机壁纸' }).click()
    const settings = page.getByTestId('image-studio-settings')
    await settings.click()
    const size = page.getByTestId('image-studio-size')
    await size.selectOption('2160x3840')
    await page.getByTestId('image-studio-style').selectOption('anime')
    const optimizer = page.getByTestId('image-studio-optimizer')
    await expect(optimizer).toHaveValue('')
    await optimizer.selectOption('step::step-3.7-flash')
    await page.screenshot({ path: testInfo.outputPath('image-studio-settings.png') })
    await optimizer.press('Escape')
    await expect(optimizer).toHaveCount(0)
    const prompt = page.getByTestId('image-studio-prompt')
    await prompt.fill('海边的黄昏')
    await page.getByTestId('image-studio-generate').click()
    const editor = page.getByTestId('image-editor')
    await expect(editor.getByTestId('image-editor-canvas')).toBeVisible()
    await expect(editor.getByTestId('image-editor-markup')).toBeEnabled()
    await expect(page.getByRole('dialog', { name: '标注修改' })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('image-studio-editor-dark.png') })
    expect(requests).toEqual([
      expect.objectContaining({
        path: '/step/v1/chat/completions',
        model: 'step-3.7-flash',
        messages: [
          { role: 'system', content: expect.any(String) },
          { role: 'user', content: expect.stringContaining('海边的黄昏') }
        ]
      }),
      expect.objectContaining({
        path: '/art/v1/images/generations',
        model: 'gpt-image-2',
        size: '2160x3840',
        prompt: expect.stringMatching(
          /海边的黄昏[\s\S]*动漫插画[\s\S]*phone wallpaper[\s\S]*Warm evening light/
        )
      })
    ])
    await editor.getByRole('button', { name: '生成设置' }).click()
    await expect(size).toHaveValue('2160x3840')
    await expect(optimizer).toHaveCount(0)
    await size.press('Escape')
    await mode.click()
    await expect(modes.getByRole('option', { name: '手机壁纸' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await modes.getByRole('option', { name: '头像设计' }).click()
    await expect(page.getByText('1:1 · 1024 × 1024', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '返回图像' }).click()
    await page.setViewportSize({ width: 640, height: 730 })
    await mode.click()
    await expect(modes.getByRole('option', { name: '头像设计' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await page.screenshot({ path: testInfo.outputPath('image-studio-modes-narrow.png') })
    await modes.getByRole('option', { name: '自定义' }).click()
    const custom = page.getByRole('dialog', { name: '自定义创作模式' })
    await custom.getByText('9:16', { exact: true }).click()
    await expect(custom.getByRole('button', { name: '保存并使用' })).toBeEnabled()
    await page.screenshot({
      path: testInfo.outputPath('image-studio-custom-dark.png'),
      animations: 'disabled'
    })
    await custom.getByRole('button', { name: '取消' }).click()
    await mode.click()
    await modes.getByRole('option', { name: 'SVG 绘图' }).click()
    await expect(picker).not.toContainText('gpt-image-2')
    await picker.click()
    await page.locator('[data-select-cascade-group="step"]').hover()
    await page.getByRole('option', { name: /3\.7.*SVG 绘图/ }).click()
    await settings.click()
    await size.selectOption('864x1536')
    await size.press('Escape')
    await prompt.fill('一个橙色矩形')
    await page.getByTestId('image-studio-generate').click()
    await expect(page.getByRole('alert')).toContainText('SVG 输出被截断')
    await expect(prompt).toHaveValue('一个橙色矩形')
    await page.screenshot({ path: testInfo.outputPath('image-studio-svg-error.png') })
    await prompt.fill('用一个 rect 表示橙色矩形')
    await page.getByTestId('image-studio-generate').click()
    const image = page.getByTestId('image-editor-canvas').getByRole('img')
    await expect(image).toBeVisible()
    expect(
      await image.evaluate(async (el: HTMLImageElement) => {
        await el.decode()
        return [el.naturalWidth, el.naturalHeight]
      })
    ).toEqual([864, 1536])
    expect(requests.slice(2).map(({ path }) => path)).toEqual([
      '/step/v1/chat/completions',
      '/step/v1/chat/completions'
    ])
    await page.getByRole('button', { name: '返回图像' }).click()
    await expect(page.getByTestId('studio-image')).toHaveCount(2)
    await expect(page.getByTestId('studio-image').first()).toContainText('SVG 绘图')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('shows an image generation placeholder in chat and replaces it with the saved result', async ({
  page
}) => {
  const image = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
  const pending: ServerResponse[] = []
  const server = createServer((request, response) => {
    request.once('end', () => pending.push(response))
    request.resume()
  })
  const listening = once(server, 'listening')
  server.listen(0, '127.0.0.1')
  await listening
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Image API fixture did not bind')
    await page.evaluate(
      async ({ baseUrl, modelId }) => {
        await window.piSwitch.providers.create({
          key: 'chat-image-fixture',
          name: 'Chat Image Fixture',
          displayName: 'Chat Image Fixture',
          protocol: 'openai-completions',
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null,
          baseUrl,
          defaultModelId: modelId
        })
      },
      { baseUrl: `http://127.0.0.1:${address.port}/v1`, modelId }
    )
    await page.reload()
    await page.locator('a[href="#/workspace"]').click()
    await page.getByTestId('workspace-new-session').click()
    const picker = page.getByTestId('workspace-model-select').getByRole('button')
    await picker.click()
    const allProviders = page.getByTestId('composer-model-panel').getByRole('button', {
      name: '全部提供商'
    })
    if (await allProviders.isVisible()) await allProviders.click()
    await page
      .getByTestId('composer-vendor-panel')
      .getByRole('button', { name: 'Chat Image Fixture' })
      .hover()
    await page.getByTestId('composer-model-panel').getByRole('option', { name: modelId }).click()
    await expect(picker).toContainText(modelId)

    const chat = page.getByTestId('chat-scroller')
    const editor = page.getByTestId('composer-editor')
    const placeholder = chat.getByTestId('chat-image-generating')
    const result = chat.getByTestId('assistant-message-image')
    await editor.fill('Draw a lighthouse at dusk')
    await editor.press('Enter')
    await expect(placeholder).toHaveText('正在生成图片…')
    await expect(result).toHaveCount(0)
    await expect.poll(() => pending.length).toBe(1)
    pending[0].writeHead(200, { 'Content-Type': 'application/json' })
    pending[0].end(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }))
    await expect(placeholder).toHaveCount(0)
    await expect(result).toBeVisible()
    await result.locator('img').evaluate((element: HTMLImageElement) => element.decode())
    await expect(editor).toBeEditable()

    await editor.fill('Draw a second lighthouse')
    await editor.press('Enter')
    await expect(placeholder).toBeVisible()
    await expect.poll(() => pending.length).toBe(2)
    pending[1].writeHead(400, { 'Content-Type': 'application/json' })
    pending[1].end(JSON.stringify({ error: { message: 'Fixture image request failed' } }))
    await expect(placeholder).toHaveCount(0)
    await expect(chat.getByRole('alert')).toBeVisible()
    await expect(editor).toHaveText('Draw a second lighthouse')
    await expect(result).toHaveCount(1)

    await page.reload()
    await expect(result).toBeVisible()
    await result.click()
    await expect(page.getByTestId('chat-image-preview')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('chat-image-preview')).toHaveCount(0)

    await page.locator('a[href="#/images"]').click()
    await page.getByTestId('image-studio-library').click()
    const kept = page.getByTestId('studio-image')
    await expect(kept).toHaveCount(1)
    await expect(kept).toContainText('Draw a lighthouse at dusk')
    await expect(kept).toContainText('对话')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
