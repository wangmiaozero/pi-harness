import { it, expect } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Brain, type Providers } from './brain'
import { desktopTools } from './tools'

it('uses the native in-memory Pi session with only desktop tools and an isolated local provider', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sky-pi-'))
  let names: string[] = []
  let requested = false
  const actions: string[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    names =
      JSON.parse(body).tools?.map((t: { function: { name: string } }) => t.function.name) ?? []
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = (delta: object, finish_reason: string | null) =>
      'data: ' +
      JSON.stringify({
        id: 'local',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'vision',
        choices: [{ index: 0, delta, finish_reason }]
      }) +
      '\n\n'
    if (!requested && names.length) {
      requested = true
      res.end(
        event(
          {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call-1',
                type: 'function',
                function: { name: 'desktop_get_state', arguments: '{}' }
              }
            ]
          },
          null
        ) +
          event({}, 'tool_calls') +
          'data: [DONE]\n\n'
      )
      return
    }
    res.end(
      event({ role: 'assistant', content: 'local response' }, null) +
        event({}, 'stop') +
        'data: [DONE]\n\n'
    )
  })
  const tools = desktopTools(async (action) => {
    actions.push(action)
    return { text: 'test' }
  })
  const brain = new Brain(
    {
      agentDir: () => dir,
      chatGpt: { list: async () => [] },
      freeModels: { registration: async () => null }
    } as unknown as Providers,
    tools
  )
  const signal = new AbortController().signal
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = (server.address() as { port: number }).port
    await writeFile(
      path.join(dir, 'models.json'),
      JSON.stringify({
        providers: {
          'sky-local': {
            baseUrl: 'http://127.0.0.1:' + port + '/v1',
            api: 'openai-completions',
            apiKey: 'test-only',
            models: [
              { id: 'vision', input: ['text', 'image'] },
              { id: 'plain', input: ['text'] }
            ]
          }
        }
      })
    )
    const models = await brain.load(signal)
    expect(models).toContainEqual({ key: 'sky-local/vision', vision: true })
    expect(models).toContainEqual({ key: 'sky-local/plain', vision: false })
    await expect(brain.ask('sky-local/plain', 'hello', 'AA==', signal)).rejects.toThrow('model')
    expect(await brain.ask('sky-local/vision', 'hello', undefined, signal)).toBe('local response')
    expect(actions).toEqual(['get_state'])
    expect(names.sort()).toEqual(tools.map((t) => t.name).sort())
    expect(await brain.describe('sky-local/vision', 'AA==', signal)).toBe('local response')
    expect(names).toEqual([])
    expect((await readdir(dir, { recursive: true })).filter((p) => p.endsWith('.jsonl'))).toEqual(
      []
    )
  } finally {
    brain.reset()
    server.closeAllConnections()
    server.close()
    await rm(dir, { force: true, recursive: true })
  }
})
