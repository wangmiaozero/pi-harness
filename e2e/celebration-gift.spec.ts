import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { test as base, expect } from './fixtures'

const giftPrompt = 'Pi-Harness今天是你的生日，能给我一个神秘礼盒吗？我最近在做一个开源小工具。'
const greeting = { title: '八月的星火', note: '愿你的开源小工具走到更多需要它的人手里。' }
type ModelRequest = {
  model: string
  reasoning_effort?: string
  messages: Array<{ role: string; content: string }>
  tools?: unknown[]
}
type PendingModelReply = { request: ModelRequest; respond: (text: string) => void }

const test = base.extend<{ modelRequests: PendingModelReply[] }>({
  modelRequests: async ({}, use) => use([]),
  piAgentDir: async ({ testUserData, modelRequests }, use) => {
    const agentDir = path.join(testUserData, 'mock-pi')
    const configDir = path.join(testUserData, 'configured-pi')
    await Promise.all([fs.mkdir(agentDir), fs.mkdir(configDir)])
    const appSettingsFile = path.join(testUserData, 'settings.json')
    const appSettings = JSON.parse(await fs.readFile(appSettingsFile, 'utf8'))
    await fs.writeFile(
      appSettingsFile,
      JSON.stringify({ ...appSettings, manualConfigDir: configDir })
    )
    const server = http.createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      modelRequests.push({
        request: JSON.parse(body),
        respond(text) {
          response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          for (const choice of [
            { delta: { role: 'assistant', content: text }, finish_reason: null },
            { delta: {}, finish_reason: 'stop' }
          ]) {
            response.write(
              `data: ${JSON.stringify({
                id: 'birthday-fixture',
                object: 'chat.completion.chunk',
                created: 1,
                model: 'birthday-fixture',
                choices: [{ index: 0, ...choice }]
              })}\n\n`
            )
          }
          response.end('data: [DONE]\n\n')
        }
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = server.address() as { port: number }
      await fs.writeFile(
        path.join(configDir, 'settings.json'),
        JSON.stringify({ defaultProvider: 'birthday-fixture', defaultModel: 'birthday-fixture' })
      )
      await fs.writeFile(
        path.join(configDir, 'models.json'),
        JSON.stringify({
          providers: {
            'birthday-fixture': {
              api: 'openai-completions',
              apiKey: 'local-fixture-placeholder',
              baseUrl: `http://127.0.0.1:${port}/v1`,
              models: [
                {
                  id: 'birthday-fixture',
                  name: 'Birthday fixture',
                  input: ['text'],
                  reasoning: true,
                  compat: { supportsReasoningEffort: true },
                  contextWindow: 16_000,
                  maxTokens: 4_096
                }
              ]
            }
          }
        })
      )
      await use(agentDir)
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
        server.closeAllConnections()
      })
    }
  }
})

test('answers the birthday date, opens and saves a Pi-Harness gift, then retrieves it on reload', async ({
  page,
  testUserData,
  modelRequests
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const validation = await page.evaluate(async (message) => {
    const api = window.piSwitch.celebrationGift
    const rejected = await Promise.allSettled([
      api.generate({ occasion: 'birthday', locale: 'auto', message } as never),
      api.generate({
        occasion: 'birthday',
        locale: 'zh-CN',
        message,
        model: { providerKey: '../invalid', modelId: 'fixture' }
      }),
      api.generate({ occasion: 'birthday', locale: 'zh-CN' } as never),
      api.generate({ occasion: 'birthday', locale: 'zh-CN', message: 'Pi-Harness 你生日是哪一天' }),
      api.generate({ occasion: 'birthday', locale: 'zh-CN', message: message + 'x'.repeat(180) }),
      api.generate({ occasion: 'christmas', locale: 'zh-CN', message }),
      api.get('easter' as never),
      api.save('birthday', { title: 'x', note: 'x'.repeat(481) }),
      api.save('birthday', { title: 'x', note: 'x', path: '../outside' } as never),
      api.save('../birthday' as never, { title: 'x', note: 'x' })
    ])
    return rejected.map((result) => result.status === 'rejected' && result.reason?.code)
  }, giftPrompt)
  expect(validation).toEqual(Array(10).fill('VALIDATION_ERROR'))
  const collectibleFile = path.join(testUserData, 'birthday-collectible.json')
  await expect(fs.stat(collectibleFile)).rejects.toMatchObject({ code: 'ENOENT' })

  await page.locator('a[href="#/workspace"]').click()
  const editor = page.getByTestId('composer-editor')
  async function submit(prompt: string) {
    await editor.fill(prompt)
    await editor.press('Enter')
  }

  await submit('Pi-Harness 你生日是哪一天')
  await expect(page.getByTestId('birthday-date-reply')).toHaveText(
    'Pi-Harness 的生日是 8 月 1 日。'
  )
  expect(modelRequests).toHaveLength(0)

  await submit(giftPrompt)
  const card = page.getByTestId('celebration-gift')
  const thinking = page.getByTestId('celebration-gift-thinking')
  await expect.poll(() => modelRequests.length).toBe(1)
  await expect(thinking).toBeVisible()
  await expect(card).toHaveCount(0)
  modelRequests[0].respond('invalid birthday greeting')
  await expect(page.getByTestId('celebration-gift-generation-error')).toBeVisible()
  await expect(card).toHaveCount(0)
  await expect(fs.stat(collectibleFile)).rejects.toMatchObject({ code: 'ENOENT' })

  await page.getByTestId('celebration-gift-retry').click()
  await expect.poll(() => modelRequests.length).toBe(2)
  await expect(thinking).toBeVisible()
  await expect(card).toHaveCount(0)
  modelRequests[1].respond(JSON.stringify(greeting))
  const scene = card.getByTestId('celebration-gift-scene')
  const art = card.getByTestId('celebration-gift-art')
  const lid = card.getByTestId('celebration-gift-lid')
  const fireworks = card.getByTestId('celebration-gift-fireworks')
  await expect(scene).toHaveAttribute('data-open', 'false')
  await expect(art).toBeVisible()
  await expect(art).toHaveAttribute('data-open', 'false')
  await expect(card).toHaveAttribute('data-unboxing', 'false')
  await expect(card).toContainText('8 月 1 日')
  await expect(card.getByTestId('celebration-gift-note')).toHaveCount(0)
  await expect(thinking).toBeHidden()
  await card.getByTestId('celebration-gift-open').click()
  await expect(card).toHaveAttribute('data-unboxing', 'true')
  await expect(fireworks).toBeVisible()
  await expect(scene).toHaveAttribute('data-open', 'true')
  await expect(art).toHaveAttribute('data-open', 'true')
  await expect(card.getByTestId('celebration-gift-title')).toHaveText(greeting.title)
  await expect(card.getByTestId('celebration-gift-note')).toHaveText(greeting.note)
  await expect(fireworks).toHaveCount(0)
  expect(await lid.evaluate((element) => getComputedStyle(element).transform)).not.toBe('none')
  const { model, reasoning_effort, messages, tools } = modelRequests[1].request
  expect(model).toBe('birthday-fixture')
  expect(reasoning_effort).toBe('low')
  expect(tools ?? []).toEqual([])
  expect(messages.filter(({ role }) => role === 'user')).toEqual([
    { role: 'user', content: giftPrompt }
  ])
  const instructions = messages.find(({ role }) => role === 'system' || role === 'developer')
  expect(instructions?.content).toContain('August 1')
  expect(instructions?.content).toContain('not a birthday wish to Pi-Harness')
  expect(instructions?.content).toContain('warm note of one or two sentences that wishes the user well')
  await expect(fs.stat(collectibleFile)).rejects.toMatchObject({ code: 'ENOENT' })

  await card.getByTestId('celebration-gift-save').click()
  await expect(card.getByTestId('celebration-gift-collected')).toBeVisible()
  await expect(scene).toHaveAttribute('data-open', 'true')
  const { collectible } = JSON.parse(await fs.readFile(collectibleFile, 'utf8'))
  expect(collectible).toMatchObject(greeting)
  await expect(card).toContainText(collectible.id)

  await page.setViewportSize({ width: 880, height: 900 })
  await expect
    .poll(() => card.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBe(0)

  await page.reload()
  await submit('Pi-Harness，生日快乐！可以送我一份生日礼物吗？')
  await expect(card.getByTestId('celebration-gift-collected')).toBeVisible()
  await expect(card.getByTestId('celebration-gift-note')).toHaveText(greeting.note)
  await expect(card).toContainText(collectible.id)
  await expect(art).toHaveAttribute('data-open', 'true')
  await expect(card).toHaveAttribute('data-unboxing', 'false')
  await expect(fireworks).toHaveCount(0)
  expect(modelRequests).toHaveLength(2)
})
