import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { expect, test } from './fixtures'

const portrait = path.join(import.meta.dirname, 'fixtures', 'portrait.png')

test('media tabs put Prompt before Video and list every model family', async ({ page, piAgentDir }) => {
  // Use a local, unavailable writer to exercise the error state without a live provider.
  fs.writeFileSync(
    path.join(piAgentDir, 'models.json'),
    JSON.stringify({
      providers: {
        'offline-writer': {
          api: 'openai-completions',
          apiKey: 'local-fixture-placeholder',
          baseUrl: 'http://127.0.0.1:1/v1',
          models: [{ id: 'gpt-4o', name: 'GPT-4o', input: ['text'] }]
        }
      }
    })
  )
  await page.locator('a[href="#/media"]').click()
  await expect(page).toHaveURL(/#\/media\/prompt$/)
  await expect(page.getByTestId('media-tab-prompt')).toHaveClass(/is-active/)

  const tabs = page.locator('[role="tablist"] a')
  await expect(tabs.nth(0)).toHaveAttribute('href', '#/media/prompt')
  await expect(tabs).toHaveCount(2)
  await expect(tabs.nth(1)).toHaveAttribute('href', '#/media/video')

  await page.getByTestId('media-tab-prompt').click()
  await expect(page).toHaveURL(/#\/media\/prompt$/)
  await expect(page.getByTestId('media-tab-prompt')).toHaveClass(/is-active/)

  // Prompt Studio shares the media left panel, but not Home's sessions or
  // projects: it only lists generated prompts.
  const sidebar = page.getByTestId('media-sidebar')
  await expect(sidebar).toBeVisible()
  await expect(sidebar.getByTestId('media-history-section')).toBeVisible()
  await expect(sidebar.getByTestId('media-project-section')).toHaveCount(0)
  await expect(sidebar.getByTestId('media-new-session')).toHaveCount(0)

  const studio = page.getByTestId('prompt-studio')
  await expect(studio).toBeVisible()
  await expect(studio.getByTestId('prompt-studio-empty')).toBeVisible()
  await expect(studio.getByTestId('prompt-studio-generate')).toBeDisabled()
  await expect(studio.getByTestId('prompt-studio-adjust')).toHaveCount(0)

  // The writer picker lists the configured chat models with one preselected.
  const writer = studio.getByTestId('prompt-studio-writer-model')
  await expect(writer.getByRole('button')).toContainText('GPT-4o')

  // The picker is grouped by media type and covers image and video models.
  const model = studio.getByTestId('prompt-studio-model').getByRole('button')
  await expect(model).toContainText('Generic')
  await model.click()
  await expect(page.getByRole('option', { name: 'Midjourney' })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Veo' })).toBeVisible()
  await page.getByRole('option', { name: 'Veo' }).click()
  await expect(studio.getByTestId('prompt-studio-spec-style')).toContainText('摄影段在最前')

  // Every target model starts at 2500 characters and keeps its own ceiling.
  const limit = studio.getByTestId('prompt-studio-prompt-limit')
  await expect(limit).toHaveValue('2500')
  await limit.fill('1200')
  await limit.blur()
  await expect(limit).toHaveValue('1200')
  await model.click()
  await page.getByRole('option', { name: 'Midjourney' }).click()
  await expect(limit).toHaveValue('2500')
  await model.click()
  await page.getByRole('option', { name: 'Veo' }).click()
  await expect(limit).toHaveValue('1200')

  await studio.getByTestId('prompt-studio-description').fill('一只猫在窗台上看雨')
  await expect(studio.getByTestId('prompt-studio-generate')).toBeEnabled()
  await studio.getByTestId('prompt-studio-generate').click()
  await expect(studio.getByTestId('prompt-studio-error')).toBeVisible()

  // The draft survives a media tab switch.
  await page.getByTestId('media-tab-video').click()
  await expect(page.getByTestId('video-studio')).toBeVisible()
  await page.locator('a[href="#/images"]').click()
  const imagePrompt = page.getByTestId('image-studio-prompt')
  await expect(imagePrompt).toHaveValue('')
  await imagePrompt.fill('海边日落')
  await page.locator('a[href="#/media"]').click()
  await expect(studio.getByTestId('prompt-studio-description')).toHaveValue('一只猫在窗台上看雨')
  await page.locator('a[href="#/images"]').click()
  await expect(imagePrompt).toHaveValue('海边日落')
})

test('writes the prompt with the LLM picked in the writer list', async ({ page, piAgentDir }) => {
  const requests: Array<{ model: string }> = []
  const server = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    requests.push(JSON.parse(body))
    const text = JSON.stringify({
      prompt: 'a cat on a windowsill watching the rain',
      translation: '窗台上看雨的猫',
      negative: '',
      params: '{"aspect_ratio":"16:9"}',
      note: ''
    })
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const choice of [
      { delta: { role: 'assistant', content: text }, finish_reason: null },
      { delta: {}, finish_reason: 'stop' }
    ]) {
      response.write(
        `data: ${JSON.stringify({
          id: 'prompt-writer',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'writer-b',
          choices: [{ index: 0, ...choice }]
        })}\n\n`
      )
    }
    response.end('data: [DONE]\n\n')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  try {
    const { port } = server.address() as { port: number }
    const modelEntry = (id: string, name: string) => ({
      id,
      name,
      input: ['text'],
      reasoning: false,
      contextWindow: 16_000,
      maxTokens: 4_096
    })
    fs.writeFileSync(
      path.join(piAgentDir, 'models.json'),
      JSON.stringify({
        providers: {
          'studio-writer': {
            api: 'openai-completions',
            apiKey: 'local-fixture-placeholder',
            baseUrl: `http://127.0.0.1:${port}/v1`,
            models: [modelEntry('writer-a', 'Writer A'), modelEntry('writer-b', 'Writer B')]
          }
        }
      })
    )
    fs.writeFileSync(
      path.join(piAgentDir, 'settings.json'),
      JSON.stringify({ defaultProvider: 'studio-writer', defaultModel: 'writer-a' })
    )

    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-prompt').click()
    const studio = page.getByTestId('prompt-studio')
    await expect(studio).toBeVisible()

    // The first configured model is preselected; another one can be picked instead.
    const writer = studio.getByTestId('prompt-studio-writer-model')
    await expect(writer.getByRole('button')).toContainText('Writer A')
    await writer.getByRole('button').click()
    await page.getByRole('option', { name: 'Writer B' }).click()
    await expect(writer.getByRole('button')).toContainText('Writer B')

    await studio.getByTestId('prompt-studio-description').fill('一只猫在窗台上看雨')
    await studio.getByTestId('prompt-studio-generate').click()

    await expect(studio.getByTestId('prompt-studio-field-prompt')).toContainText(
      'a cat on a windowsill watching the rain'
    )
    // The counter shows the prompt length against its per-model ceiling.
    await expect(studio.getByTestId('prompt-studio-prompt-count')).toContainText('/ 2500')
    // The first card is the one-shot paste target: one complete JSON payload.
    const final = studio.getByTestId('prompt-studio-field-final')
    await expect(final).toContainText('"prompt": "a cat on a windowsill watching the rain"')
    await expect(final).toContainText('"aspect_ratio": "16:9"')
    await expect(studio.getByTestId('prompt-studio-meta')).toContainText('studio-writer / writer-b')
    expect(requests[0]?.model).toBe('writer-b')

    // The copy button must acknowledge the click. The desktop clipboard itself
    // is covered by PromptStudioView.test.ts: Electron denies
    // navigator.clipboard here and the OS clipboard is unavailable in CI.
    const copy = studio.getByTestId('prompt-studio-field-prompt').getByRole('button')
    await expect(copy).toHaveAttribute('aria-label', '复制')
    await copy.click()
    await expect(copy).toHaveAttribute('aria-label', '已复制')

    // The sidebar heading carries one action: clear every saved prompt at once.
    const history = page.getByTestId('media-history-section')
    await expect(history.getByText('一只猫在窗台上看雨')).toBeVisible()
    const clear = history.getByTestId('media-history-clear')
    await expect(clear).toHaveAttribute('aria-label', '清空全部历史提示词')
    await clear.click()
    await expect(clear).toHaveCount(0)
    await expect(history.getByText('暂无生成历史')).toBeVisible()
    // The prompt itself stays on screen; only the saved list is dropped.
    await expect(studio.getByTestId('prompt-studio-field-prompt')).toBeVisible()
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('attaches several reference images and refuses unsupported files', async ({ page }, testInfo) => {
  await page.locator('a[href="#/media"]').click()
  await page.getByTestId('media-tab-prompt').click()
  const studio = page.getByTestId('prompt-studio')
  await expect(studio).toBeVisible()

  const input = studio.getByTestId('prompt-studio-image-input')
  const attach = studio.getByTestId('prompt-studio-attach')
  await expect(attach).toHaveAttribute('aria-label', '添加参考图片')
  await input.setInputFiles([portrait, portrait])
  await expect(studio.locator('figure img')).toHaveCount(2)
  await expect(attach).toHaveAttribute('aria-label', '添加参考图片')
  await expect(studio.locator('.prompt-studio__hint')).toContainText('最多 6 张')

  // A file the provider cannot read is refused in the renderer, before any request.
  await input.setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image')
  })
  await expect(studio.getByTestId('prompt-studio-image-error')).toContainText('只支持 PNG、JPEG、WebP')
  await expect(studio.locator('figure img')).toHaveCount(2)

  await studio.getByTestId('prompt-studio-image-remove-0').click()
  await expect(studio.locator('figure img')).toHaveCount(1)
  await page.screenshot({ path: testInfo.outputPath('prompt-studio-images.png') })

  // Clearing the draft also drops the attachments.
  await studio.getByTestId('prompt-studio-clear').click()
  await expect(studio.locator('figure img')).toHaveCount(0)
  await expect(attach).toBeVisible()
})
