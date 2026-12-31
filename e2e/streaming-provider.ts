import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'

interface FixtureUsage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  prompt_tokens_details?: { cached_tokens: number; cache_write_tokens?: number }
  completion_tokens_details?: { reasoning_tokens: number }
}

// Keep the local response open until the test has observed the streaming UI.
export async function openStreamingProvider(
  piAgentDir: string,
  replies: (string | { tool: string; input: unknown } | { text: string })[] = []
) {
  const requests: Array<{ messages: Array<{ role: string; content: unknown }> }> = []
  let finishResponse: ((usage?: FixtureUsage) => void) | undefined
  const provider = http.createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    requests.push(JSON.parse(body))
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const writeChunk = (
      delta: Record<string, unknown>,
      finishReason: string | null,
      usage?: FixtureUsage
    ) => {
      response.write(
        `data: ${JSON.stringify({
          id: `first-message-${requests.length}`,
          object: 'chat.completion.chunk',
          created: 1,
          model: 'fixture',
          usage,
          choices: [{ index: 0, delta, finish_reason: finishReason }]
        })}\n\n`
      )
    }
    finishResponse = (usage) => {
      writeChunk({}, 'stop', usage)
      response.end('data: [DONE]\n\n')
    }
    const reply = replies[requests.length - 1] ?? 'Local reply'
    if (typeof reply === 'object' && 'tool' in reply) {
      writeChunk(
        {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_' + requests.length,
              type: 'function',
              function: { name: reply.tool, arguments: JSON.stringify(reply.input) }
            }
          ]
        },
        null
      )
      writeChunk({}, 'tool_calls')
      response.end('data: [DONE]\n\n')
    } else {
      writeChunk(
        { role: 'assistant', content: typeof reply === 'string' ? reply : reply.text },
        null
      )
      if (typeof reply === 'object') finishResponse()
    }
  })
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const address = provider.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture provider')
  fs.writeFileSync(
    path.join(piAgentDir, 'models.json'),
    JSON.stringify({
      providers: {
        fixture: {
          api: 'openai-completions',
          apiKey: 'local-fixture-placeholder',
          baseUrl: `http://127.0.0.1:${address.port}/v1`,
          models: [
            {
              id: 'fixture',
              name: 'First message fixture',
              reasoning: false,
              input: ['text', 'image'],
              contextWindow: 128000,
              maxTokens: 4096
            }
          ]
        }
      }
    })
  )

  return {
    provider,
    requests,
    finishResponse(usage?: FixtureUsage) {
      if (!finishResponse) throw new Error('No open fixture response')
      finishResponse(usage)
      finishResponse = undefined
    }
  }
}
