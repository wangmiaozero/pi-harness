import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test } from './fixtures'

test('media page exposes Video beside Images and explains an empty catalog', async ({ page }) => {
  const links = page.getByTestId('app-navigation-rail').locator('nav a')
  await expect(links.nth(1)).toHaveAttribute('href', '#/media')
  await links.nth(1).click()
  await expect(page).toHaveURL(/#\/media\/prompt$/)
  await expect(page.getByTestId('media-tab-prompt')).toHaveClass(/is-active/)

  await page.getByTestId('media-tab-image').click()
  await expect(page).toHaveURL(/#\/media\/image$/)
  await expect(page.getByTestId('media-tab-image')).toHaveClass(/is-active/)

  await page.getByTestId('media-tab-video').click()
  await expect(page).toHaveURL(/#\/media\/video$/)
  const studio = page.getByTestId('video-studio')
  await expect(studio).toBeVisible()
  await expect(page.getByTestId('media-tab-video')).toHaveClass(/is-active/)
  await expect(studio.getByTestId('video-studio-no-models')).toBeVisible()
  await expect(studio.getByTestId('video-studio-generate')).toBeDisabled()
  await expect(studio.getByTestId('video-studio-mode-t2v')).toHaveCount(0)
  await expect(studio.getByTestId('video-studio-mode-i2v')).toHaveCount(0)
  await expect(studio.getByTestId('video-studio-attach')).toBeVisible()
  await expect(studio.getByTestId('video-studio-audio')).toBeVisible()
  // Nothing is inferred from an empty prompt: hints appear only once the text
  // names an aspect ratio, resolution or duration.
  await expect(studio.getByTestId('video-studio-parsed')).toHaveCount(1)
  await expect(studio.getByTestId('video-studio-parsed').locator('span')).toHaveCount(0)

  // The old deep link still lands on the Images sub-tab.
  await page.evaluate(() => {
    window.location.hash = '#/images'
  })
  await expect(page).toHaveURL(/#\/media\/image$/)
  await expect(page.getByTestId('image-studio')).toBeVisible()
})

test('reads the accepted values from the model\'s own configuration', async ({ page }) => {
  await page.evaluate(async () => {
    await window.piSwitch.providers.create({
      key: 'constraint-fixture',
      name: 'Constraint Fixture',
      displayName: 'Constraint Fixture',
      protocol: 'openai-completions',
      baseUrl: 'http://127.0.0.1:1/v1',
      apiKey: null,
      headers: {},
      authHeader: false,
      enabled: true,
      timeout: null,
      defaultModelId: 'manxue-2.5'
    })
    const model = (await window.piSwitch.models.list()).find(
      (entry) => entry.providerId === 'constraint-fixture'
    )!
    await window.piSwitch.models.update(model.id, {
      providerId: model.providerId,
      modelId: model.modelId,
      displayName: model.displayName,
      protocol: model.protocol,
      enabled: true,
      reasoning: false,
      vision: false,
      tools: false,
      streaming: false,
      contextWindow: null,
      maxOutputTokens: null,
      media: {
        image: false,
        video: { t2v: false, i2v: true },
        protocol: 'openai-videos',
        constraints: {
          duration: { values: [30] },
          aspectRatio: { values: ['16:9'] }
        }
      }
    })
  })

  await page.reload()
  await page.locator('a[href="#/media"]').click()
  await page.getByTestId('media-tab-video').click()
  await expect(page.getByTestId('video-studio')).toBeVisible()

  // The model states what it accepts instead of the app guessing.
  const hints = page.getByTestId('video-studio-constraints')
  await expect(hints).toBeVisible()
  await expect(hints).toContainText('30')
  await expect(hints).toContainText('16:9')

  // A value the model does not accept is not sent, so it produces no chip.
  const prompt = page.getByTestId('video-studio-prompt')
  await prompt.fill('竖屏，8 秒，镜头缓慢推进')
  await expect(page.getByTestId('video-studio-parsed').locator('span')).toHaveCount(0)

  await prompt.fill('横屏，30 秒，镜头缓慢推进')
  await expect(page.getByTestId('video-studio-chip-aspectRatio')).toHaveText('16:9')
  await expect(page.getByTestId('video-studio-chip-duration')).toHaveText(/30/)
})

test('generates a video once per fingerprint and plays it from the media protocol', async ({
  page
}, testInfo) => {
  const requests: Array<{ url: string; method: string; body: string }> = []
  const videoFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-video-out-'))
  // A real, decodable clip: a stub header would still satisfy the `src`
  // attribute while proving nothing about playback.
  const videoBytes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'startup-video.mp4'))
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () =>
      requests.push({
        url: request.url ?? '',
        method: request.method ?? 'GET',
        body: Buffer.concat(chunks).toString('utf8')
      })
    )
    if (request.method === 'POST' && request.url === '/v1/videos') {
      request.resume()
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ id: 'video_e2e', status: 'queued' }))
      return
    }
    if (request.url === '/v1/videos/video_e2e') {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          id: 'video_e2e',
          status: 'completed',
          progress: 100,
          url: `http://127.0.0.1:${port}/files/clip.mp4`
        })
      )
      return
    }
    if (request.url === '/files/clip.mp4') {
      response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': videoBytes.length })
      response.end(videoBytes)
      return
    }
    response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Video fixture did not bind')
  const port = address.port
  try {
    await page.evaluate(async ({ baseUrl, videoFolder }) => {
      await window.piSwitch.settings.set({ media: { videoFolder } })
      await window.piSwitch.providers.create({
        key: 'video-fixture',
        name: 'Video Fixture',
        displayName: 'Video Fixture',
        protocol: 'openai-completions',
        baseUrl,
        apiKey: null,
        headers: {},
        authHeader: false,
        enabled: true,
        timeout: null,
        defaultModelId: 'sora-2'
      })
      const model = (await window.piSwitch.models.list()).find(
        (entry) => entry.modelId === 'sora-2' && entry.providerId === 'video-fixture'
      )!
      await window.piSwitch.models.update(model.id, {
        providerId: model.providerId,
        modelId: model.modelId,
        displayName: model.displayName,
        protocol: model.protocol,
        enabled: true,
        reasoning: false,
        vision: false,
        tools: false,
        streaming: true,
        contextWindow: null,
        maxOutputTokens: null,
        media: {
          image: false,
          video: { t2v: true, i2v: false },
          protocol: 'openai-videos'
        }
      })
    }, { baseUrl: `http://127.0.0.1:${port}/v1`, videoFolder })

    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    const studio = page.getByTestId('video-studio')
    await expect(studio.getByTestId('video-studio-no-models')).toHaveCount(0)
    await expect(studio.getByTestId('video-studio-model')).toContainText('sora-2')
    // No mode switch: the reference image decides text-to-video vs image-to-video.
    await expect(studio.getByTestId('video-studio-mode-i2v')).toHaveCount(0)
    // Precheck: a text-to-video-only model cannot take a reference image at all.
    await expect(studio.getByTestId('video-studio-i2v-unavailable')).toBeVisible()
    await expect(studio.getByTestId('video-studio-attach')).toBeDisabled()

    const prompt = studio.getByTestId('video-studio-prompt')
    await prompt.fill('a slow push-in through neon rain, 16:9, 1080p, 8s')
    await expect(studio.getByTestId('video-studio-chip-aspectRatio')).toContainText('16:9')
    await expect(studio.getByTestId('video-studio-chip-resolution')).toContainText('1080p')
    await expect(studio.getByTestId('video-studio-chip-duration')).toContainText('8秒')
    await expect(studio.getByTestId('video-studio-generate')).toBeEnabled()
    await studio.getByTestId('video-studio-generate').click()

    const thread = studio.getByTestId('video-studio-thread')
    const userTurns = thread.getByTestId('video-studio-user')
    await expect(userTurns).toHaveCount(1)
    await expect(userTurns.first()).toContainText('a slow push-in through neon rain')
    const videos = thread.getByTestId('video-studio-video')
    await expect(videos).toHaveCount(1, { timeout: 60_000 })
    await expect(videos.first()).toHaveAttribute('src', /^pi-media:\/\/video\//)
    // The player must actually decode the stream served by `pi-media://`.
    await expect
      .poll(() => videos.first().evaluate((node) => (node as HTMLVideoElement).videoWidth), {
        timeout: 30_000
      })
      .toBeGreaterThan(0)
    await expect(studio.getByText('已完成')).toBeVisible()
    const posts = requests.filter((entry) => entry.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(JSON.parse(posts[0]!.body)).toMatchObject({
      model: 'sora-2',
      seconds: '8',
      size: '1920x1080'
    })
    await expect(thread.locator('figcaption code')).toContainText('pi-video-out-')
    const savedPath = (await thread.locator('figcaption code').getAttribute('title')) ?? ''
    expect(fs.existsSync(savedPath)).toBe(true)

    // Reopening the page keeps both sides of the turn: the finished video and
    // the prompt that asked for it.
    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(1)
    await expect(thread.getByTestId('video-studio-user')).toHaveCount(1)
    await expect(thread.getByTestId('video-studio-user').first()).toContainText(
      'a slow push-in through neon rain'
    )

    // Same prompt and parameters: the router must query the existing task
    // instead of paying for a second create POST.
    await prompt.fill('a slow push-in through neon rain, 16:9, 1080p, 8s')
    await studio.getByTestId('video-studio-generate').click()
    await expect(page.getByTestId('video-studio-running')).toHaveCount(0, { timeout: 60_000 })
    expect(requests.filter((entry) => entry.method === 'POST')).toHaveLength(1)
    await expect(videos).toHaveCount(2)

    // Image/video sessions are separate from Home's chat sessions: a new media
    // session starts with an empty timeline, switching back restores the turns.
    const sidebar = page.getByTestId('media-sidebar')
    const sessionRows = sidebar.locator('[data-testid^="media-session-row-"]')
    await expect(sessionRows.first()).toHaveAttribute('aria-pressed', 'true')
    await sidebar.getByTestId('media-new-session').click()
    await expect(sessionRows).toHaveCount(2)
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(0)
    await sessionRows.first().click()
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(2)
    // Deleting the old session must not carry its turns into the session that
    // was created before it was removed.
    await sessionRows.last().click()
    await sidebar.locator('[data-testid^="media-session-delete-"]').first().click()
    await expect(sessionRows).toHaveCount(1)
    await expect(sessionRows.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(0)
    // One action clears every temporary video session.
    await sidebar.getByTestId('media-new-session').click()
    await expect(sessionRows).toHaveCount(2)
    await sidebar.getByTestId('media-session-clear').click()
    await expect(sessionRows).toHaveCount(0)
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(0)

    // Uploading a still turns the same composer into image-to-video, which this
    // text-to-video-only model must refuse instead of silently paying for it.
    await studio
      .getByTestId('video-studio-source-input')
      .setInputFiles(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
    await expect(studio.getByTestId('video-studio-mode-blocked')).toContainText('只支持文生视频')
    await expect(studio.getByTestId('video-studio-generate')).toBeDisabled()
    await studio.getByRole('button', { name: '移除图片' }).first().click()
    await expect(studio.getByTestId('video-studio-mode-blocked')).toHaveCount(0)
    await prompt.fill('another quiet shot')
    await expect(studio.getByTestId('video-studio-generate')).toBeEnabled()

    await page.screenshot({ path: testInfo.outputPath('media-video.png') })
  } finally {
    server.close()
    fs.rmSync(videoFolder, { recursive: true, force: true })
  }
})

test('tests a video model against its task API instead of Chat Completions', async ({ page }) => {
  const requests: Array<{ url: string; method: string }> = []
  const server = createServer((request, response) => {
    request.resume()
    requests.push({ url: request.url ?? '', method: request.method ?? 'GET' })
    response.writeHead(404, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ error: { code: 'task_not_found' } }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Probe fixture did not bind')
  const port = address.port
  try {
    const result = await page.evaluate(
      async ({ baseUrl }) => {
        await window.piSwitch.providers.create({
          key: 'video-probe',
          name: 'Video Probe',
          displayName: 'Video Probe',
          protocol: 'openai-completions',
          baseUrl,
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null,
          defaultModelId: 'MiniMax-H3'
        })
        const model = (await window.piSwitch.models.list()).find(
          (entry) => entry.modelId === 'MiniMax-H3' && entry.providerId === 'video-probe'
        )!
        await window.piSwitch.models.update(model.id, {
          providerId: model.providerId,
          modelId: model.modelId,
          displayName: model.displayName,
          protocol: model.protocol,
          enabled: true,
          reasoning: false,
          vision: false,
          tools: false,
          streaming: true,
          contextWindow: null,
          maxOutputTokens: null,
          media: {
            image: false,
            video: { t2v: true, i2v: true },
            protocol: 'openai-videos'
          }
        })
        return window.piSwitch.providers.testConnection({
          providerKey: 'video-probe',
          modelId: 'MiniMax-H3'
        })
      },
      { baseUrl: `http://127.0.0.1:${port}/v2` }
    )
    // The task endpoint rejecting an unknown task proves the credential and the
    // video route work; the chat endpoint answers 404 for the same model.
    expect(result).toMatchObject({ ok: true, status: 'success', httpStatus: 404 })
    expect(result.endpoint).toMatch(/\/v2\/videos\//)
    expect(requests.length).toBeGreaterThan(0)
    expect(requests.some((entry) => entry.url.includes('/chat/completions'))).toBe(false)
  } finally {
    server.close()
  }
})

test('caches a turn reference image under user data and sends the audio switch', async ({
  page,
  testUserData
}) => {
  const requests: Array<{ url: string; method: string; body: string }> = []
  const videoFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-video-ref-out-'))
  const videoBytes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'startup-video.mp4'))
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      requests.push({
        url: request.url ?? '',
        method: request.method ?? 'GET',
        body: Buffer.concat(chunks).toString('utf8')
      })
      if (
        request.method === 'POST' &&
        request.url === '/api/v1/services/aigc/video-generation/video-synthesis'
      ) {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ output: { task_id: 'task_ref', task_status: 'PENDING' } }))
        return
      }
      if (request.url === '/api/v1/tasks/task_ref') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            output: {
              task_status: 'SUCCEEDED',
              progress: '100',
              video_url: `http://127.0.0.1:${port}/files/clip.mp4`
            }
          })
        )
        return
      }
      if (request.url === '/files/clip.mp4') {
        response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': videoBytes.length })
        response.end(videoBytes)
        return
      }
      response.writeHead(404).end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Reference fixture did not bind')
  const port = address.port
  try {
    await page.evaluate(
      async ({ baseUrl, videoFolder }) => {
        await window.piSwitch.settings.set({ media: { videoFolder } })
        await window.piSwitch.providers.create({
          key: 'video-ref-fixture',
          name: 'Video Ref Fixture',
          displayName: 'Video Ref Fixture',
          protocol: 'openai-completions',
          baseUrl,
          apiKey: null,
          headers: {},
          authHeader: false,
          enabled: true,
          timeout: null,
          defaultModelId: 'kling-v2'
        })
        const model = (await window.piSwitch.models.list()).find(
          (entry) => entry.modelId === 'kling-v2' && entry.providerId === 'video-ref-fixture'
        )!
        await window.piSwitch.models.update(model.id, {
          providerId: model.providerId,
          modelId: model.modelId,
          displayName: model.displayName,
          protocol: model.protocol,
          enabled: true,
          reasoning: false,
          vision: false,
          tools: false,
          streaming: true,
          contextWindow: null,
          maxOutputTokens: null,
          media: {
            image: false,
            video: { t2v: true, i2v: true },
            protocol: 'dashscope'
          }
        })
      },
      { baseUrl: `http://127.0.0.1:${port}/api/v1`, videoFolder }
    )

    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    const studio = page.getByTestId('video-studio')
    const thread = studio.getByTestId('video-studio-thread')
    const prompt = studio.getByTestId('video-studio-prompt')

    await studio
      .getByTestId('video-studio-source-input')
      .setInputFiles(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
    await prompt.fill('a paper boat drifting on a puddle')
    // Audio starts off, and "off" is an instruction the provider must receive.
    await expect(studio.getByTestId('video-studio-audio')).toHaveAttribute('aria-checked', 'false')
    await studio.getByTestId('video-studio-generate').click()
    await expect(thread.getByTestId('video-studio-user')).toHaveCount(1)
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(1, { timeout: 60_000 })

    const created = requests.filter((entry) => entry.method === 'POST')
    expect(created).toHaveLength(1)
    const body = JSON.parse(created[0]!.body)
    expect(body.input.prompt).toBe('a paper boat drifting on a puddle')
    expect(body.input.media[0]).toMatchObject({ type: 'first_frame' })
    expect(body.input.media[0].url).toMatch(/^data:image\/png;base64,/)
    expect(body.parameters).toEqual({ audio: false })

    // The reference image is a file under user data, listed by the index.
    const videoSrc = (await thread.getByTestId('video-studio-video').getAttribute('src')) ?? ''
    const operationId = videoSrc.split('/').pop() ?? ''
    expect(operationId).not.toBe('')
    const cacheDirectory = path.join(testUserData, 'video-turn-images')
    const indexText = fs.readFileSync(path.join(cacheDirectory, 'index.json'), 'utf8')
    expect(JSON.parse(indexText).entries[operationId]).toMatchObject({
      file: `${operationId}.jpg`,
      mimeType: 'image/jpeg'
    })
    expect(fs.existsSync(path.join(cacheDirectory, `${operationId}.jpg`))).toBe(true)
    // Only the file carries image bytes; the index holds names and sizes-free metadata.
    expect(indexText).not.toContain('base64')

    // Turning audio on is sent as well: the switch is not decoration.
    await studio.getByTestId('video-studio-audio').click()
    await prompt.fill('a second pass, this time with sound')
    await studio.getByTestId('video-studio-generate').click()
    await expect(thread.getByTestId('video-studio-user')).toHaveCount(2)
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(2, { timeout: 60_000 })
    await expect.poll(() => requests.filter((entry) => entry.method === 'POST').length).toBe(2)
    expect(JSON.parse(requests.filter((entry) => entry.method === 'POST')[1]!.body).parameters).toEqual(
      { audio: true }
    )

    // Reopening the page restores both sides of the turn, including the
    // reference image served from the user-data cache.
    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    const turns = page.getByTestId('video-studio-thread').getByTestId('video-studio-user')
    await expect(turns).toHaveCount(2)
    await expect(turns.first()).toContainText('a paper boat drifting on a puddle')
    const thumbnail = turns.first().locator('img')
    await expect(thumbnail).toHaveAttribute('src', `pi-media://turn/${operationId}`)
    await expect
      .poll(() => thumbnail.evaluate((node) => (node as HTMLImageElement).naturalWidth), {
        timeout: 30_000
      })
      .toBeGreaterThan(0)
  } finally {
    server.close()
    fs.rmSync(videoFolder, { recursive: true, force: true })
  }
})

test('offers an explicit second attempt after a create request with no task id', async ({
  page
}) => {
  const requests: Array<{ url: string; method: string }> = []
  const videoFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-video-retry-'))
  const videoBytes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'startup-video.mp4'))
  let creates = 0
  let port = 0
  const server = createServer((request, response) => {
    request.resume()
    requests.push({ url: request.url ?? '', method: request.method ?? 'GET' })
    if (request.method === 'POST' && request.url === '/v1/videos') {
      creates += 1
      // The first create answers with an upstream failure and no task id.
      if (creates === 1) {
        response.writeHead(502, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'upstream exploded' } }))
        return
      }
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ id: 'video_retry', status: 'queued' }))
      return
    }
    if (request.url === '/v1/videos/video_retry') {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          id: 'video_retry',
          status: 'completed',
          progress: 100,
          url: `http://127.0.0.1:${port}/files/clip.mp4`
        })
      )
      return
    }
    if (request.url === '/files/clip.mp4') {
      response.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': videoBytes.length })
      response.end(videoBytes)
      return
    }
    response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Retry fixture did not bind')
  port = address.port
  try {
    await page.evaluate(async ({ baseUrl, videoFolder }) => {
      await window.piSwitch.settings.set({ media: { videoFolder } })
      await window.piSwitch.providers.create({
        key: 'video-retry-fixture',
        name: 'Video Retry Fixture',
        displayName: 'Video Retry Fixture',
        protocol: 'openai-completions',
        baseUrl,
        apiKey: null,
        headers: {},
        authHeader: false,
        enabled: true,
        timeout: null,
        defaultModelId: 'sora-2'
      })
      const model = (await window.piSwitch.models.list()).find(
        (entry) => entry.modelId === 'sora-2' && entry.providerId === 'video-retry-fixture'
      )!
      await window.piSwitch.models.update(model.id, {
        providerId: model.providerId,
        modelId: model.modelId,
        displayName: model.displayName,
        protocol: model.protocol,
        enabled: true,
        reasoning: false,
        vision: false,
        tools: false,
        streaming: true,
        contextWindow: null,
        maxOutputTokens: null,
        media: {
          image: false,
          video: { t2v: true, i2v: false },
          protocol: 'openai-videos'
        }
      })
    }, { baseUrl: `http://127.0.0.1:${port}/v1`, videoFolder })

    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    const studio = page.getByTestId('video-studio')
    const thread = studio.getByTestId('video-studio-thread')
    const prompt = studio.getByTestId('video-studio-prompt')

    await prompt.fill('a quiet harbour at dawn')
    await studio.getByTestId('video-studio-generate').click()

    // The record says: do not resubmit before the usage log is checked.
    const regenerate = thread.locator('[data-testid^="video-studio-regenerate-"]')
    await expect(regenerate).toBeVisible({ timeout: 60_000 })
    await expect(thread.getByText('再次生成前请先核对供应商使用记录。')).toBeVisible()
    // Without an upstream task id there is nothing to re-query, so the read-only
    // resume is not offered next to the explicit confirmation.
    await expect(thread.locator('[data-testid^="video-studio-query-"]')).toHaveCount(0)
    expect(requests.filter((entry) => entry.method === 'POST')).toHaveLength(1)

    // The same turn cannot be re-sent over the model's prompt ceiling: the app
    // refuses it instead of paying for a task the vendor will reject.
    await prompt.fill('界'.repeat(2_501))
    await expect(studio.getByTestId('video-studio-prompt-limit')).toBeVisible()
    await expect(studio.getByTestId('video-studio-generate')).toBeDisabled()
    await prompt.fill('界'.repeat(2_500))
    await expect(studio.getByTestId('video-studio-prompt-count')).toContainText('2500 / 2500')
    await expect(studio.getByTestId('video-studio-generate')).toBeEnabled()
    await prompt.fill('a quiet harbour at dawn')

    // Only the explicit confirmation pays for a second create request.
    await regenerate.click()
    await expect
      .poll(() => requests.filter((entry) => entry.method === 'POST').length, { timeout: 60_000 })
      .toBe(2)
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(1, { timeout: 60_000 })
    await expect(thread.getByTestId('video-studio-user')).toHaveCount(2)
  } finally {
    server.close()
    fs.rmSync(videoFolder, { recursive: true, force: true })
  }
})

test('sends the reference image as JSON on request and reports the create fields', async ({
  page
}) => {
  const posts: string[] = []
  const videoFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-video-json-ref-'))
  const videoBytes = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'startup-video.mp4'))
  let port = 0
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      if (request.method === 'POST') posts.push(body)
      if (request.method === 'POST' && request.url === '/v1/videos') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ id: 'video_json', status: 'queued' }))
        return
      }
      if (request.url === '/v1/videos/video_json') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            id: 'video_json',
            status: 'completed',
            progress: 100,
            url: `http://127.0.0.1:${port}/files/clip.mp4`
          })
        )
        return
      }
      if (request.url === '/files/clip.mp4') {
        response.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': videoBytes.length
        })
        response.end(videoBytes)
        return
      }
      response.writeHead(404).end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('JSON reference fixture did not bind')
  port = address.port
  try {
    await page.evaluate(async ({ baseUrl, videoFolder }) => {
      await window.piSwitch.settings.set({ media: { videoFolder } })
      await window.piSwitch.providers.create({
        key: 'video-json-ref',
        name: 'Video JSON Ref',
        displayName: 'Video JSON Ref',
        protocol: 'openai-completions',
        baseUrl,
        apiKey: null,
        headers: {},
        authHeader: false,
        enabled: true,
        timeout: null,
        defaultModelId: 'sora-2'
      })
      const model = (await window.piSwitch.models.list()).find(
        (entry) => entry.modelId === 'sora-2' && entry.providerId === 'video-json-ref'
      )!
      await window.piSwitch.models.update(model.id, {
        providerId: model.providerId,
        modelId: model.modelId,
        displayName: model.displayName,
        protocol: model.protocol,
        enabled: true,
        reasoning: false,
        vision: false,
        tools: false,
        streaming: true,
        contextWindow: null,
        maxOutputTokens: null,
        media: {
          image: false,
          video: { t2v: true, i2v: true },
          protocol: 'openai-videos',
          openaiReference: 'json'
        }
      })
    }, { baseUrl: `http://127.0.0.1:${port}/v1`, videoFolder })

    await page.reload()
    await expect(page.getByTestId('startup-animation')).toHaveCount(0)
    await page.locator('a[href="#/media"]').click()
    await page.getByTestId('media-tab-video').click()
    const studio = page.getByTestId('video-studio')
    const thread = studio.getByTestId('video-studio-thread')

    await studio
      .getByTestId('video-studio-source-input')
      .setInputFiles(path.join(import.meta.dirname, 'fixtures', 'portrait.png'))
    await studio.getByTestId('video-studio-prompt').fill('a paper boat drifting on a puddle')
    await studio.getByTestId('video-studio-generate').click()
    await expect(thread.getByTestId('video-studio-video')).toHaveCount(1, { timeout: 60_000 })

    // A relay that rejects the multipart file part still gets the frame: the
    // body stays JSON and carries the data URL.
    expect(posts).toHaveLength(1)
    const body = JSON.parse(posts[0]!) as { input_reference?: string }
    expect(body.input_reference).toMatch(/^data:image\/png;base64,/)

    // The turn says what the create request carried, so a dropped field is visible.
    const submit = thread.locator('[data-testid^="video-studio-submit-"]')
    await expect(submit).toContainText('model, prompt, input_reference')
  } finally {
    server.close()
    fs.rmSync(videoFolder, { recursive: true, force: true })
  }
})
