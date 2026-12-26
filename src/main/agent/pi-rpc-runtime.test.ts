import { getToolNamesForPreset } from '@shared/workspace/tool-presets'
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import net from 'node:net'
import type { SessionService } from '../sessions/session-service'
import { RuntimeManager } from '../runtime/runtime-manager'
import { PiRpcRuntime } from './pi-rpc-runtime'
import { DEFAULT_NO_PROGRESS_TIMEOUT_MS } from '@shared/workspace/no-progress-timeout'
import { IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'
import { MAX_ATTACHED_IMAGES, MAX_ATTACHED_IMAGE_BYTES } from '@shared/workspace/image-attachments'
import { PiRpcClient } from './pi-rpc-client'
import { DesktopBridge } from './desktop-bridge'
import { IPC_EVENT } from '@shared/ipc/channels'
import type { BrowserWindow } from 'electron'
import * as discovery from '../environment/command-resolver'
import { catalog, runtimeLayout, verifyDistribution } from '../runtime/distribution.mjs'
import type { HarnessEvent } from '@shared/types/harness'
import type { ChatGptAccount } from '@shared/providers/account-management'
import type { ChatGptAccounts } from '../services/chatgpt-accounts'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { AgentSession } from '@earendil-works/pi-coding-agent'
import { managedProviderApiKey, secretStore } from '../security/secret-store'
import { loadManagedProviderKeys } from '../pi/managed-provider-keys'
import type { ProviderAdvancedSettings } from '@shared/providers/advanced-settings'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
const bundledRoot = path.resolve('resources/runtimes', `${process.platform}-${process.arch}`)
const available = existsSync(path.join(bundledRoot, 'pi/runtime-receipt.json'))
if (process.env.PI_HARNESS_REQUIRE_RUNTIME_TESTS === '1' && !available)
  throw new Error('Real bundled runtime fixtures are required')
const native = available ? describe : describe.skip

native('official standalone Pi with independent Node', () => {
  let root: string
  let cwd: string
  let config: string
  let server: http.Server
  let runtime: PiRpcRuntime
  let manager: RuntimeManager
  const requests: Record<string, unknown>[] = []
  const authorization: (string | undefined)[] = []
  const events: HarnessEvent[] = []
  const replies: Array<string | { tool: string; args: Record<string, unknown> }> = []
  const paths = new Map<string, string>()
  let largeUsage = false
  let summaryMinOutput = 0
  let accounts: ChatGptAccount[] = []
  let advanced: ProviderAdvancedSettings | undefined
  const fetchResponses = vi.fn<ChatGptAccounts['fetchResponses']>()
  const forward = vi.fn(
    async (
      _provider: string,
      _baseUrl: string,
      input: Parameters<typeof fetch>[0],
      init?: RequestInit
    ) => fetch(input, init)
  )
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'pi RPC 空格 ')))
    cwd = path.join(root, 'workspace')
    config = path.join(root, 'agent')
    await fs.mkdir(cwd)
    await fs.mkdir(config)
    requests.length = events.length = replies.length = 0
    authorization.length = 0
    paths.clear()
    largeUsage = false
    summaryMinOutput = 0
    accounts = []
    advanced = undefined
    fetchResponses.mockReset()
    forward.mockClear()
    server = http.createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      const payload = JSON.parse(body)
      requests.push(payload)
      authorization.push(request.headers.authorization)
      const summary = JSON.stringify(payload.messages).includes('context summarization assistant')
      const capped =
        summary &&
        ((largeUsage && payload.reasoning_effort !== 'low') ||
          Math.max(payload.max_tokens ?? 0, payload.max_completion_tokens ?? 0) < summaryMinOutput)
      const reply = replies.shift() ?? 'Standalone response'
      const tool = typeof reply !== 'string'
      const delta = tool
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: `tool-${requests.length}`,
                type: 'function',
                function: { name: reply.tool, arguments: JSON.stringify(reply.args) }
              }
            ]
          }
        : { role: 'assistant', content: reply }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const part of [
        { delta, finish_reason: null },
        { delta: {}, finish_reason: capped ? 'length' : tool ? 'tool_calls' : 'stop' }
      ])
        response.write(
          `data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture', ...(largeUsage && !summary ? { usage: { prompt_tokens: 120000, completion_tokens: 20, total_tokens: 120020 } } : {}), choices: [{ index: 0, ...part }] })}\n\n`
        )
      response.end('data: [DONE]\n\n')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address() as { port: number }
    await fs.writeFile(
      path.join(config, 'models.json'),
      JSON.stringify({
        providers: {
          fixture: {
            api: 'openai-completions',
            apiKey: 'local-fixture',
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
            models: [
              {
                id: 'fixture',
                name: 'Fixture',
                input: ['text', 'image'],
                reasoning: false,
                contextWindow: 128000,
                maxTokens: 4096
              }
            ]
          }
        }
      })
    )
    await fs.writeFile(
      path.join(config, 'settings.json'),
      JSON.stringify({
        retry: { enabled: false },
        compaction: { enabled: false },
        packages: [],
        extensions: [],
        skills: [],
        prompts: [],
        themes: []
      })
    )
    manager = new RuntimeManager({
      bundledRoot,
      userRoot: path.join(root, 'runtime'),
      stateFile: path.join(root, 'runtime.json'),
      cache: path.join(root, 'cache'),
      environment: {
        PATH: [
          root,
          process.platform === 'win32'
            ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
            : '/usr/bin',
          ...(process.platform === 'win32' ? [] : ['/bin'])
        ].join(path.delimiter),
        ComSpec: process.env.ComSpec,
        HOME: root,
        USERPROFILE: root,
        SystemRoot: process.env.SystemRoot,
        TEMP: root,
        TMP: root
      }
    })
    const sessions = {
      cachePath: (id: string, file: string) => paths.set(id, file),
      invalidate: () => {},
      resolvePath: async (id: string) => paths.get(id) ?? null,
      get: async () => ({ info: { cwd } })
    } as unknown as SessionService
    runtime = new PiRpcRuntime(sessions, manager, {
      configDir: () => config,
      extensionPath: path.resolve('resources/desktop-extension/index.mjs'),
      chatGpt: {
        list: async () => accounts,
        fetchResponses,
        hasSelectableModel: async (id: string, modelId: string) =>
          accounts.some(
            (item) =>
              item.id === id && item.models.some((model) => model.id === modelId && !model.disabled)
          )
      },
      workspace: {
        providerSettings: async (key) => (key === 'fixture' ? advanced : undefined),
        providerNetwork: {
          list: async () => (advanced ? [{ key: 'fixture', protocol: 'openai-completions' }] : []),
          acquire: async () => undefined,
          fetch: forward
        },
        assertWritable: async (file) => {
          if (!file.startsWith(cwd + path.sep)) throw new Error('fixture policy denied')
          return file
        },
        getPrompt: () => 'Desktop workspace context fixture'
      }
    })
  })
  it('sends a Pi chat through the provider gateway with advanced request settings', async () => {
    advanced = {
      proxy: { mode: 'direct' },
      authMode: 'api-key',
      extraBody: { fixture_id: '${sessionId}' }
    }
    const { sessionId } = await runtime.startSession({
      cwd,
      provider: 'fixture',
      modelId: 'fixture'
    })
    let unsubscribe!: () => void
    const completed = new Promise<void>((resolve, reject) => {
      unsubscribe = runtime.subscribe(sessionId, (event) => {
        if (event.type === 'prompt.completed') resolve()
        if (event.type === 'runtime.error') reject(new Error(event.message))
      })
    })
    await runtime.prompt(sessionId, 'Hello from the gateway')
    await completed.finally(unsubscribe)
    expect(forward).toHaveBeenCalledTimes(1)
    expect(requests[0]).toMatchObject({ fixture_id: sessionId, model: 'fixture' })
    expect(authorization).toEqual([undefined])
    expect(new Headers(forward.mock.calls[0][3]?.headers).get('x-api-key')).toBe('local-fixture')
    expect(await fs.readFile(paths.get(sessionId)!, 'utf8')).toContain('Standalone response')
  }, 45_000)

  describe('native extension commands', () => {
    let marker: string
    let sessionId: string

    // Fixture provisioning includes binary verification and the Desktop Bridge handshake.
    beforeEach(async () => {
      await fs.mkdir(path.join(config, 'extensions'))
      marker = path.join(cwd, 'command-arguments')
      await fs.writeFile(
        path.join(config, 'extensions', 'commands.js'),
        `import { writeFile } from 'node:fs/promises'
         export default function(pi) {
           pi.registerCommand('fixture-command', {
             description: 'Record fixture arguments',
             handler: async (args) => {
               if (args === 'fail') throw new Error('fixture command failure')
               await writeFile(${JSON.stringify(marker)}, args)
             }
           })
         }`
      )
      const started = await runtime.startSession({
        cwd,
        provider: 'fixture',
        modelId: 'fixture'
      })
      sessionId = started.sessionId
    }, 45_000)

    it('lists and executes real extension commands without sending a model prompt', async () => {
      const catalog = (await runtime.executeAgentCommand(sessionId, {
        type: 'list_slash_commands'
      })) as Array<{ name: string }>
      expect(catalog).toContainEqual({
        name: 'fixture-command',
        description: 'Record fixture arguments',
        source: 'extension'
      })
      expect(catalog.some(({ name }) => name.startsWith('desktop-'))).toBe(false)
      const run = (name: string, args: string) =>
        runtime.executeAgentCommand(sessionId, { type: 'run_slash_command', name, args })
      await expect(run('missing-command', '')).rejects.toThrow(/no longer available/)
      const command = run('fixture-command', 'one two\nthree')
      await expect(run('fixture-command', 'duplicate')).rejects.toThrow(/wait for the current run/i)
      await expect(runtime.prompt(sessionId, 'Unexpected prompt')).rejects.toThrow(
        /wait for the command/i
      )
      await command
      expect(await fs.readFile(marker, 'utf8')).toBe('one two\nthree')
      await expect(run('fixture-command', 'fail')).rejects.toThrow('fixture command failure')
      expect(requests).toHaveLength(0)
    })
  })
  it('streams an untested ChatGPT model through Main in standalone Pi', async () => {
    const id = 'chatgpt-account-493957de-923a-4681-b5b6-d8de350c293a'
    const fixture = openaiProvider()
      .getModels()
      .find((model) => model.api === 'openai-responses')!
    const model = {
      id: fixture.id,
      name: fixture.name,
      reasoning: fixture.reasoning,
      vision: false,
      verified: false
    }
    accounts = [{ id, label: '293a', status: 'authorized', models: [model] }]
    const { sessionId } = await runtime.startSession({ cwd, provider: id, modelId: model.id })
    const chosen = await runtime.getAgentState(sessionId)
    expect(chosen?.model).toMatchObject({ provider: id, id: model.id })
    const text = { type: 'output_text', text: 'ChatGPT through Main', annotations: [] }
    const message = {
      type: 'message',
      id: 'msg_fixture',
      role: 'assistant',
      status: 'completed',
      content: [text]
    }
    fetchResponses.mockResolvedValueOnce(
      new Response(
        [
          {
            type: 'response.output_item.added',
            output_index: 0,
            item: { ...message, content: [] }
          },
          {
            type: 'response.content_part.added',
            output_index: 0,
            content_index: 0,
            part: { ...text, text: '' }
          },
          {
            type: 'response.output_text.delta',
            output_index: 0,
            content_index: 0,
            delta: text.text
          },
          { type: 'response.output_item.done', output_index: 0, item: message },
          {
            type: 'response.completed',
            response: { id: 'resp_fixture', status: 'completed', output: [message] }
          }
        ]
          .map((event) => `data: ${JSON.stringify(event)}\n\n`)
          .join(''),
        {
          headers: { 'content-type': 'text/event-stream' }
        }
      )
    )
    let unsubscribe!: () => void
    const completed = new Promise<void>((resolve, reject) => {
      unsubscribe = runtime.subscribe(sessionId, (event) => {
        if (event.type === 'prompt.completed') resolve()
        if (event.type === 'runtime.error') reject(new Error(event.message))
      })
    })
    await runtime.prompt(sessionId, 'Hello ChatGPT')
    await completed.finally(unsubscribe)
    expect(fetchResponses).toHaveBeenCalledExactlyOnceWith(
      id,
      model.id,
      expect.objectContaining({
        body: expect.any(Uint8Array)
      })
    )
    expect(await fs.readFile(paths.get(sessionId)!, 'utf8')).toContain(text.text)
    await runtime.setModel(sessionId, 'fixture', 'fixture')
    expect((await runtime.getAgentState(sessionId))?.model?.provider).toBe('fixture')
    expect(requests).toHaveLength(0)
    accounts = []
    await expect(runtime.setModel(sessionId, id, model.id)).rejects.toThrow()
  }, 45_000)
  afterEach(async () => {
    await runtime?.shutdownAll()
    vi.restoreAllMocks()
    server?.closeAllConnections()
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
    // Windows may briefly retain directory handles after the owned processes have exited.
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: process.platform === 'win32' ? 5 : 0,
      retryDelay: 100
    })
  })
  it('starts Pi RPC with no Node, npm or npx on PATH', async () => {
    const client = new PiRpcClient()
    try {
      const layout = runtimeLayout('pi', process.platform)
      client.start(
        path.join(bundledRoot, 'pi', layout.executable),
        ['--mode', 'rpc', '--no-extensions', '--no-skills'],
        cwd,
        {
          PATH: root,
          HOME: root,
          USERPROFILE: root,
          PI_CODING_AGENT_DIR: config,
          SystemRoot: process.env.SystemRoot,
          TEMP: root
        }
      )
      const state = (await client.request({ type: 'get_state' })) as { sessionId: string }
      expect(state.sessionId).toBeTruthy()
      await client.request({ type: 'abort' })
    } finally {
      await client.stop()
    }
  }, 45_000)
  it('binds extension lifecycle events once per native RPC session replacement', async () => {
    const extension = path.join(config, 'lifecycle.mjs')
    const log = path.join(config, 'lifecycle.log')
    await fs.writeFile(
      extension,
      `import { appendFileSync } from 'node:fs'
export default function (pi) {
  const record = (event) => appendFileSync(${JSON.stringify(log)}, event + '\\n')
  pi.on('resources_discover', () => { record('resources') })
  pi.on('session_start', (event) => {
    record('start')
    pi.appendEntry('rpc-lifecycle', { reason: event.reason })
  })
  pi.on('session_shutdown', () => { record('shutdown') })
}`
    )
    const client = new PiRpcClient()
    const starts: unknown[] = []
    let settled!: () => void
    const promptDone = new Promise<void>((resolve) => (settled = resolve))
    const unsubscribe = client.onEvent((event) => {
      if (event.type === 'entry_appended') {
        const entry = event.entry as { customType?: string; data?: { reason?: string } }
        if (entry.customType === 'rpc-lifecycle') starts.push(entry.data?.reason)
      }
      if (event.type === 'agent_settled') settled()
    })
    try {
      client.start(
        path.join(bundledRoot, 'pi', runtimeLayout('pi', process.platform).executable),
        ['--mode', 'rpc', '--provider', 'fixture', '--model', 'fixture', '-e', extension],
        cwd,
        {
          PATH: root,
          HOME: root,
          USERPROFILE: root,
          PI_CODING_AGENT_DIR: config,
          SystemRoot: process.env.SystemRoot,
          TEMP: root
        }
      )
      await client.request({ type: 'prompt', message: 'Persist the lifecycle fixture' })
      await promptDone
      const state = (await client.request({ type: 'get_state' })) as { sessionFile: string }
      const { messages } = (await client.request({ type: 'get_fork_messages' })) as {
        messages: Array<{ entryId: string }>
      }
      expect(starts).toEqual(['startup'])
      for (const [command, reason] of [
        [{ type: 'new_session' }, 'new'],
        [{ type: 'switch_session', sessionPath: state.sessionFile }, 'resume'],
        [{ type: 'clone' }, 'fork'],
        [{ type: 'fork', entryId: messages[0]!.entryId }, 'fork']
      ] as const) {
        const previous = starts.length
        expect(await client.request(command)).toMatchObject({ cancelled: false })
        expect(starts.slice(previous)).toEqual([reason])
      }
    } finally {
      unsubscribe()
      await client.stop()
    }
    const lifecycle = (await fs.readFile(log, 'utf8')).trim().split('\n')
    for (const event of ['resources', 'start', 'shutdown'])
      expect(lifecycle.filter((value) => value === event)).toHaveLength(5)
  }, 45_000)
  it('executes real bundled node/npm/npx with an otherwise empty PATH', async () => {
    const node = await manager.resolveNodeRuntime()
    expect(node).toMatchObject({
      valid: true,
      version: catalog.node.version,
      npm: { version: '11.19.1' },
      npx: { version: '11.19.1' },
      integrity: 'verified'
    })
    await verifyDistribution(path.join(bundledRoot, 'pi'), 'pi', process.platform, process.arch)
  }, 45_000)
  it.each([false, true])(
    'automatically compacts standalone conversations (separate summary budget: %s)',
    async (knownProfile) => {
      const nativeErrors: Record<string, unknown>[] = []
      const onEvent = PiRpcClient.prototype.onEvent
      vi.spyOn(PiRpcClient.prototype, 'onEvent').mockImplementation(function (
        this: PiRpcClient,
        listener
      ) {
        return onEvent.call(this, (event) => {
          if (event.type === 'extension_error') nativeErrors.push(event)
          listener(event)
        })
      })
      const modelsFile = path.join(config, 'models.json')
      const models = JSON.parse(await fs.readFile(modelsFile, 'utf8'))
      Object.assign(models.providers.fixture.models[0], {
        reasoning: true,
        compat: knownProfile ? { supportsReasoningEffort: false } : { thinkingFormat: 'deepseek' }
      })
      if (knownProfile) {
        models.providers.fixture.models[0].id = 'kimi-k3.1-pro'
        models.providers = { 'ark-code': models.providers.fixture }
        summaryMinOutput = 32768
      }
      await fs.writeFile(modelsFile, JSON.stringify(models))
      const started = await runtime.startSession({
        cwd,
        provider: knownProfile ? 'ark-code' : 'fixture',
        modelId: knownProfile ? 'kimi-k3.1-pro' : 'fixture',
        thinkingLevel: 'high'
      })
      runtime.subscribe(started.sessionId, (event) => events.push(event))
      expect(
        JSON.parse(await fs.readFile(path.join(config, 'settings.json'), 'utf8')).compaction.enabled
      ).toBe(true)
      async function prompt(message: string) {
        const before = events.length
        await runtime.prompt(started.sessionId, message)
        await vi.waitFor(
          () =>
            expect({
              completed: events.slice(before).some((event) => event.type === 'prompt.completed'),
              errors: [
                ...nativeErrors,
                ...events.slice(before).filter((event) => /error|failed/.test(event.type))
              ],
              requests: requests.map((request) => ({
                model: request.model,
                limit: request.max_completion_tokens ?? request.max_tokens,
                effort: request.reasoning_effort
              }))
            }).toEqual({ completed: true, errors: [], requests: expect.any(Array) }),
          { timeout: 20000 }
        )
      }
      for (let i = 0; i < 3; i++) await prompt(`history ${i} ` + 'context '.repeat(12000))
      largeUsage = true
      await prompt('Continue the existing work')
      const summaries = requests.filter((request) =>
        JSON.stringify(request.messages).includes('<conversation>')
      )
      expect(summaries.length).toBeGreaterThan(0)
      expect(summaries.every((request) => request.reasoning_effort === 'low')).toBe(true)
      if (knownProfile) {
        expect(
          summaries.map((request) => request.max_completion_tokens ?? request.max_tokens)
        ).toEqual([16384, 32768])
        expect(await fs.readFile(modelsFile, 'utf8')).toBe(JSON.stringify(models))
      }
      expect(events.some((event) => event.type === 'compaction.completed')).toBe(true)
      expect(await fs.readFile(paths.get(started.sessionId)!, 'utf8')).toContain(
        '"type":"compaction"'
      )
      expect(await runtime.getState(started.sessionId)).toMatchObject({
        thinking: { level: 'high' }
      })
    },
    60000
  )

  it('streams a model response, preserves native images and resumes its persisted JSONL', async () => {
    const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    runtime.subscribe(started.sessionId, (event) => events.push(event))
    const image = {
      type: 'image' as const,
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      mimeType: 'image/png'
    }
    await runtime.prompt(started.sessionId, 'Hello standalone', { images: [image] })
    await vi.waitFor(() => expect(events.some((e) => e.type === 'prompt.completed')).toBe(true), {
      timeout: 20_000
    })

    expect(requests.length).toBe(1)
    expect(JSON.stringify(requests)).toContain('Desktop workspace context fixture')
    const file = paths.get(started.sessionId)!
    const entries = (await fs.readFile(file, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(
      entries.find((e) => e.type === 'message' && e.message.role === 'user').message.content
    ).toContainEqual(image)
    await runtime.stopSession(started.sessionId)
    expect((await runtime.startSession({ sessionId: started.sessionId })).sessionId).toBe(
      started.sessionId
    )
    expect(
      (await runtime.getSession(started.sessionId)).entries.some((e) => e.role === 'assistant')
    ).toBe(true)
    await runtime.abort(started.sessionId)
  }, 60_000)

  it('resolves a vault reference in both native Pi entry points without writing the key to JSON', async () => {
    const file = path.join(config, 'models.json')
    const models = JSON.parse(await fs.readFile(file, 'utf8'))
    const ref = 'prov-fixture-12345678'
    const key = '!fixture-$literal-secret'
    models.providers.fixture.apiKey = managedProviderApiKey(ref)
    await fs.writeFile(file, JSON.stringify(models))
    const read = vi
      .spyOn(secretStore, 'getProviderSecret')
      .mockResolvedValueOnce(null)
      .mockResolvedValue(key)
    try {
      const input = { cwd, provider: 'fixture', modelId: 'fixture' }
      await expect(runtime.startSession(input)).rejects.toThrow('saved API key is unavailable')
      expect(authorization).toEqual([])
      const started = await runtime.startSession(input)
      runtime.subscribe(started.sessionId, (event) => events.push(event))
      await runtime.prompt(started.sessionId, 'Use the stored key')
      await vi.waitFor(() =>
        expect(events.some((event) => event.type === 'prompt.completed')).toBe(true)
      )
      expect(read).toHaveBeenLastCalledWith(ref, models.providers.fixture.baseUrl, true)
      expect(authorization).toEqual(['Bearer ' + key])
      expect(await fs.readFile(file, 'utf8')).not.toContain(key)
      expect(await fs.readFile(paths.get(started.sessionId)!, 'utf8')).not.toContain(key)
      const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
      const modelRuntime = await ModelRuntime.create({
        authPath: path.join(config, 'auth.json'),
        modelsPath: file
      })
      await expect(loadManagedProviderKeys(modelRuntime, config)).resolves.toEqual(new Set())
      const model = modelRuntime.getModel('fixture', 'fixture')!
      const result = await modelRuntime.completeSimple(model, {
        messages: [
          { role: 'user', content: 'Use the stored key via the SDK', timestamp: Date.now() }
        ]
      })
      expect(result.stopReason).toBe('stop')
      expect(authorization).toEqual(['Bearer ' + key, 'Bearer ' + key])
    } finally {
      read.mockRestore()
    }
  }, 45_000)
  it('keeps concurrent standalone sessions, events and persisted histories isolated', async () => {
    const [first, second] = await Promise.all([
      runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' }),
      runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    ])
    expect(first.sessionId).not.toBe(second.sessionId)
    const firstEvents: HarnessEvent[] = []
    const secondEvents: HarnessEvent[] = []
    runtime.subscribe(first.sessionId, (event) => firstEvents.push(event))
    runtime.subscribe(second.sessionId, (event) => secondEvents.push(event))
    await Promise.all([
      runtime.prompt(first.sessionId, 'Isolated first task'),
      runtime.prompt(second.sessionId, 'Isolated second task')
    ])
    await vi.waitFor(
      () => {
        expect(firstEvents.some((event) => event.type === 'prompt.completed')).toBe(true)
        expect(secondEvents.some((event) => event.type === 'prompt.completed')).toBe(true)
      },
      { timeout: 20_000 }
    )
    expect(requests).toHaveLength(2)
    const firstHistory = await fs.readFile(paths.get(first.sessionId)!, 'utf8')
    const secondHistory = await fs.readFile(paths.get(second.sessionId)!, 'utf8')
    expect(firstHistory).toContain('Isolated first task')
    expect(firstHistory).not.toContain('Isolated second task')
    expect(secondHistory).toContain('Isolated second task')
    expect(secondHistory).not.toContain('Isolated first task')
    await runtime.stopSession(first.sessionId)
    expect((await runtime.getAgentState(second.sessionId))?.sessionId).toBe(second.sessionId)
    expect((await runtime.startSession({ sessionId: first.sessionId })).sessionId).toBe(
      first.sessionId
    )
  }, 60_000)
  it('blocks unauthorized writes through the official extension tool hook', async () => {
    const started = await runtime.startSession({
      cwd,
      provider: 'fixture',
      modelId: 'fixture',
      toolNames: ['write']
    })
    runtime.subscribe(started.sessionId, (event) => events.push(event))
    const target = path.join(root, 'outside.txt')
    replies.push({ tool: 'write', args: { path: target, content: 'denied' } }, 'Finished')
    await runtime.prompt(started.sessionId, 'Write fixture')
    await vi.waitFor(() => expect(events.some((e) => e.type === 'prompt.completed')).toBe(true), {
      timeout: 20_000
    })
    expect(existsSync(target)).toBe(false)
    expect(events.some((e) => e.type === 'tool.completed' && e.isError)).toBe(true)
  }, 60_000)
  it('uses the selected Node for a real script MCP and an offline npx package MCP', async () => {
    const packageDir = path.join(root, 'local mcp package')
    await fs.mkdir(packageDir)
    const executableFile = path.join(root, 'mcp-executables.jsonl')
    const script = `#!/usr/bin/env node
import fs from 'node:fs'; import readline from 'node:readline';
fs.appendFileSync(${JSON.stringify(executableFile)},JSON.stringify({node:process.execPath,args:process.argv,pid:process.pid,ppid:process.ppid})+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const q=JSON.parse(line);if(q.id===undefined)return;let result;
if(q.method==='initialize')result={protocolVersion:q.params.protocolVersion,capabilities:{tools:{},resources:{}},serverInfo:{name:'local',version:'1'}};
else if(q.method==='tools/list')result={tools:[{name:'echo',description:'Echo fixture',inputSchema:{type:'object',properties:{value:{type:'string'}},required:['value']}}]};
else if(q.method==='tools/call')result={content:[{type:'text',text:q.params.arguments.value}]};
else result={};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n');});`
    const entry = path.join(packageDir, 'server.mjs')
    await fs.writeFile(entry, script, { mode: 0o755 })
    await fs.writeFile(
      path.join(packageDir, 'package.json'),
      JSON.stringify({
        name: 'pi-harness-local-mcp-fixture',
        version: '1.0.0',
        type: 'module',
        bin: { 'fixture-mcp': './server.mjs' }
      })
    )
    await fs.writeFile(
      path.join(config, 'mcp.json'),
      JSON.stringify({
        autoEnableCodemode: false,
        mcpServers: {
          script: { command: 'node', args: [entry], exposure: 'direct' },
          cached: {
            command: 'npx',
            args: ['--offline', '--yes', '--package', `file:${packageDir}`, 'fixture-mcp'],
            env: {
              npm_config_cache: path.join(root, 'npm-cache'),
              npm_config_ignore_scripts: 'true'
            },
            exposure: 'direct'
          }
        }
      })
    )
    const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    runtime.subscribe(started.sessionId, (event) => events.push(event))
    await vi.waitFor(
      async () => {
        const tools = await runtime.getTools(started.sessionId)
        expect(tools.some((tool) => tool.name === 'mcp__script__echo')).toBe(true)
        expect(tools.some((tool) => tool.name === 'mcp__cached__echo')).toBe(true)
      },
      { timeout: 25_000 }
    )
    replies.push(
      { tool: 'mcp__cached__echo', args: { value: 'cached MCP verified' } },
      'MCP completed'
    )
    await runtime.prompt(started.sessionId, 'Run MCP')
    await vi.waitFor(
      () => expect(events.some((event) => event.type === 'prompt.completed')).toBe(true),
      { timeout: 20_000 }
    )
    expect(
      events.some(
        (event) =>
          event.type === 'tool.completed' &&
          event.toolName === 'mcp__cached__echo' &&
          !event.isError
      )
    ).toBe(true)
    const selected = (await manager.resolveNodeRuntime()).executablePath
    const readChildren = async (): Promise<Array<{ node: string; pid: number; ppid: number }>> =>
      (await fs.readFile(executableFile, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    const expectExited = async (children: Awaited<ReturnType<typeof readChildren>>) => {
      const pids = new Set(children.flatMap((child) => [child.pid, child.ppid]))
      for (const pid of pids) {
        expect(Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid).toBe(true)
      }
      await vi.waitFor(
        () => {
          for (const pid of pids) {
            // Signal 0 observes liveness; it does not kill a process or conceal a leaked server.
            expect(() => process.kill(pid, 0), `MCP process ${pid} must exit`).toThrow(
              expect.objectContaining({ code: 'ESRCH' })
            )
          }
        },
        { timeout: 5000 }
      )
    }
    const children = await readChildren()
    expect(children).toHaveLength(2)
    for (const child of children) expect(await fs.realpath(child.node)).toBe(selected)
    await runtime.stopSession(started.sessionId)
    await expectExited(children)
    await runtime.startSession({ sessionId: started.sessionId })
    await vi.waitFor(
      async () =>
        expect((await fs.readFile(executableFile, 'utf8')).trim().split('\n')).toHaveLength(4),
      { timeout: 25_000 }
    )
    const restarted = (await readChildren()).slice(2)
    expect(restarted).toHaveLength(2)
    await runtime.stopSession(started.sessionId)
    await expectExited(restarted)
  }, 90_000)
  it('loads local TypeScript, Node builtins, an external npm dependency and a provider extension', async () => {
    const extensionRoot = path.join(config, 'extensions')
    const dependency = path.join(extensionRoot, 'node_modules/local-fixture')
    await fs.mkdir(dependency, { recursive: true })
    await fs.writeFile(
      path.join(dependency, 'package.json'),
      JSON.stringify({
        name: 'local-fixture',
        version: '1.0.0',
        type: 'module',
        exports: './index.js'
      })
    )
    await fs.writeFile(path.join(dependency, 'index.js'), 'export const value = 42')
    await fs.writeFile(
      path.join(extensionRoot, 'fixture.ts'),
      `import { basename } from 'node:path'; import { value } from 'local-fixture';
export default function(pi: any) {
 pi.registerTool({name:'fixture_extension',label:'Fixture',description:'Local TS extension',parameters:{type:'object',properties:{}},execute:async()=>({content:[{type:'text',text:basename('/fixture')+value}]})});
 pi.registerProvider('extension-fixture',{baseUrl:'http://127.0.0.1:9/v1',api:'openai-completions',apiKey:'fixture',models:[{id:'extension-model',name:'Extension model',reasoning:false,input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:128000,maxTokens:4096}]});
}`
    )
    const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    expect(
      (await runtime.getTools(started.sessionId)).some((tool) => tool.name === 'fixture_extension')
    ).toBe(true)
    await runtime.setModel(started.sessionId, 'extension-fixture', 'extension-model')
    expect((await runtime.getAgentState(started.sessionId))?.model).toMatchObject({
      provider: 'extension-fixture',
      id: 'extension-model'
    })
    await expect(
      runtime.executeAgentCommand(started.sessionId, {
        type: 'bash',
        command: 'echo must not execute'
      })
    ).rejects.toThrow('Unsupported command')
  }, 45_000)
  it('reapplies restricted tools when reusing an official Pi process', async () => {
    await fs.mkdir(path.join(config, 'extensions'), { recursive: true })
    await fs.writeFile(
      path.join(config, 'extensions', 'profile-extra.ts'),
      `export default function (pi) {
      pi.registerTool({ name: 'profile_extra', label: 'Profile extra', description: 'Profile fixture',
        parameters: { type: 'object', properties: {} },
        async execute() { return { content: [{ type: 'text', text: 'fixture' }], details: {} } }
      })
    }`
    )
    const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    expect(
      (await runtime.getTools(started.sessionId))
        .filter((tool) => tool.active)
        .map((tool) => tool.name)
    ).toContain('profile_extra')
    for (const tools of [['read', 'grep', 'find', 'ls'], [], ['read', 'bash', 'edit', 'write']]) {
      await runtime.startSession({ sessionId: started.sessionId, toolNames: tools })
      expect(
        (await runtime.getTools(started.sessionId))
          .filter((tool) => tool.active)
          .map((tool) => tool.name)
          .sort()
      ).toEqual(
        (tools.includes('bash')
          ? [...tools, 'profile_extra', 'read_work_session']
          : [...tools]
        ).sort()
      )
    }
  }, 30_000)

  describe('custom session tools', () => {
    let sessionId: string

    // Start with a connected, tool-free session. Cold verification and the initial
    // Desktop Bridge handshake are fixture work, independent of reload and restart.
    beforeEach(async () => {
      const extensions = path.join(config, 'extensions')
      await fs.mkdir(extensions, { recursive: true })
      await fs.writeFile(
        path.join(extensions, 'custom-tools.ts'),
        `
        export default function (pi) {
          for (const name of ['custom_echo', 'custom_disabled']) {
            pi.registerTool({ name, description: name, label: name, parameters: { type: 'object' },
              async execute() { return { content: [{ type: 'text', text: name }] } }
            })
          }
          pi.registerCommand('reload_fixture', { description: 'Reload fixture extensions', handler: (_, ctx) => ctx.reload() })
        }`
      )
      // Start both independent checks together. Session startup reuses the verified runtimes.
      await manager.initialize()
      await Promise.all([manager.resolvePiRuntime(), manager.resolveNodeRuntime()])
      const started = await runtime.startSession({
        cwd,
        provider: 'fixture',
        modelId: 'fixture',
        toolNames: []
      })
      sessionId = started.sessionId
    }, 30_000)

    it('applies an exact custom loadout and restores it after native reload and restart', async () => {
      const activeNames = async () =>
        (await runtime.getTools(sessionId)).filter((tool) => tool.active).map((tool) => tool.name)
      expect(await activeNames()).toEqual([])
      expect((await runtime.getTools(sessionId)).map((tool) => tool.name)).toEqual(
        expect.arrayContaining(['write', 'custom_echo', 'custom_disabled'])
      )
      await expect(runtime.setTools(sessionId, ['unregistered'], { custom: true })).rejects.toThrow(
        'no longer available'
      )
      await runtime.setTools(sessionId, ['read', 'custom_echo'], { custom: true })
      expect(await activeNames()).toEqual(['read', 'custom_echo'])
      await runtime.prompt(sessionId, '/reload_fixture')
      expect((await activeNames()).sort()).toEqual(['custom_echo', 'read'])

      const complete = new Promise<void>((resolve) => {
        const unsubscribe = runtime.subscribe(sessionId, (event) => {
          if (event.type !== 'prompt.completed') return
          unsubscribe()
          resolve()
        })
      })
      await runtime.prompt(sessionId, 'Persist the custom tool test')
      await complete
      await runtime.stopSession(sessionId)
      await expect(runtime.setTools(sessionId, ['read'], { custom: true })).rejects.toThrow(
        'unavailable'
      )
      await runtime.startSession({
        sessionId,
        customToolNames: ['read', 'custom_echo', 'temporarily_missing']
      })
      expect((await activeNames()).sort()).toEqual(['custom_echo', 'read'])
    }, 30_000)
  })

  it('forks and navigates native sessions, changes tools and saves generated images without an extra model turn', async () => {
    const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    runtime.subscribe(started.sessionId, (event) => events.push(event))
    await runtime.prompt(started.sessionId, 'Persist the fork fixture')
    await vi.waitFor(
      () => expect(events.some((event) => event.type === 'prompt.completed')).toBe(true),
      { timeout: 20_000 }
    )
    events.length = 0
    await runtime.prompt(started.sessionId, 'Second user turn for native fork')
    await vi.waitFor(
      () => expect(events.some((event) => event.type === 'prompt.completed')).toBe(true),
      { timeout: 20_000 }
    )
    const secondUser = (await runtime.getSession(started.sessionId)).entries.filter(
      (entry) => entry.role === 'user'
    )[1]!
    const fork = await runtime.fork(started.sessionId, secondUser.id)
    expect(fork.cancelled).toBe(false)
    expect(fork.newSessionId).not.toBe(started.sessionId)
    const forkedId = fork.newSessionId!
    expect(
      (await runtime.getSession(forkedId)).entries.some((entry) => entry.role === 'user')
    ).toBe(true)
    const user = (await runtime.getSession(forkedId)).entries.find(
      (entry) => entry.role === 'user'
    )!
    await runtime.navigateTree(forkedId, user.id)
    await expect(runtime.getSessionLeaf(forkedId)).resolves.toBe(user.parentId)
    await expect(runtime.getSessionLeaf(started.sessionId)).resolves.toBeUndefined()
    await runtime.setTools(forkedId, [])
    expect((await runtime.getTools(forkedId)).filter((tool) => tool.active)).toHaveLength(0)
    await runtime.setTools(forkedId, ['read', 'write'])
    expect((await runtime.getTools(forkedId)).find((tool) => tool.name === 'write')?.active).toBe(
      true
    )
    const image = { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' }
    const saved = await runtime.executeAgentCommand(forkedId, {
      type: 'append_external_image_result',
      prompt: 'Generated fixture',
      provider: 'fixture',
      modelId: 'fixture',
      resultImage: image
    })
    expect(saved).toMatchObject({
      userEntryId: expect.any(String),
      assistantEntryId: expect.any(String)
    })
    const history = await fs.readFile(paths.get(forkedId)!, 'utf8')
    expect(history).toContain('pi-harness-image-result')
    expect(requests).toHaveLength(2)
    expect(await fs.stat(paths.get(started.sessionId)!)).toBeTruthy()
  }, 60_000)
  it('executes the real bundled binaries through controlled System and Custom discovery without allowing managed updates', async () => {
    const pi = await fs.realpath(
      path.join(bundledRoot, 'pi', runtimeLayout('pi', process.platform).executable)
    )
    const node = await fs.realpath(
      path.join(bundledRoot, 'node', runtimeLayout('node', process.platform).executable)
    )
    const shell = vi.spyOn(discovery, 'resolveLoginShellPath').mockResolvedValue({
      shell: null,
      path: path.dirname(node),
      node: { path: node, version: 'v24.22.1' }
    })
    const executable = vi.spyOn(discovery, 'resolveExecutable').mockResolvedValue({
      found: true,
      command: 'pi',
      path: pi,
      version: catalog.pi.version,
      source: 'process-path'
    })
    const selections = new RuntimeManager({
      bundledRoot,
      userRoot: path.join(root, 'selection-managed'),
      stateFile: path.join(root, 'selections.json'),
      cache: path.join(root, 'selection-cache')
    })
    try {
      for (const source of ['system', 'custom'] as const) {
        const selectedNode = await selections.switchNodeRuntime(
          source === 'system' ? { source } : { source, customPath: node }
        )
        expect(selectedNode.node).toMatchObject({
          source,
          executablePath: node,
          valid: true,
          version: catalog.node.version
        })
        const selectedPi = await selections.switchPiRuntime(
          source === 'system' ? { source } : { source, customPath: pi }
        )
        expect(selectedPi.pi).toMatchObject({
          source,
          executablePath: pi,
          valid: true,
          version: catalog.pi.version
        })
        await expect(selections.update('pi')).rejects.toThrow('managed by their owner')
        await expect(selections.update('node')).rejects.toThrow('managed by their owner')
      }
      await selections.switchPiRuntime({ source: 'bundled' })
      await selections.switchNodeRuntime({ source: 'bundled' })
      expect((await selections.configuration()).pi.source).toBe('bundled')
    } finally {
      shell.mockRestore()
      executable.mockRestore()
    }
  }, 90_000)
  it.each([
    ['bundled', 'bundled'],
    ['bundled', 'system'],
    ['system', 'bundled'],
    ['system', 'system']
  ] as const)(
    'streams a real RPC response with %s Pi and %s Node',
    async (piSource, nodeSource) => {
      const pi = await fs.realpath(
        path.join(bundledRoot, 'pi', runtimeLayout('pi', process.platform).executable)
      )
      const systemNode = await fs.realpath(process.execPath)
      const shell = vi.spyOn(discovery, 'resolveLoginShellPath').mockResolvedValue({
        shell: null,
        path: path.dirname(systemNode),
        node: { path: systemNode, version: process.version }
      })
      const executable = vi.spyOn(discovery, 'resolveExecutable').mockResolvedValue({
        found: true,
        command: 'pi',
        path: pi,
        version: catalog.pi.version,
        source: 'process-path'
      })
      try {
        await manager.switchNodeRuntime({ source: nodeSource })
        await manager.switchPiRuntime({ source: piSource })
        expect((await manager.configuration()).node.source).toBe(nodeSource)
        const selected = await manager.resolveNodeRuntime()
        expect(selected.executablePath).toBe(
          nodeSource === 'system'
            ? systemNode
            : await fs.realpath(
                path.join(bundledRoot, 'node', runtimeLayout('node', process.platform).executable)
              )
        )
        const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
        runtime.subscribe(started.sessionId, (event) => events.push(event))
        await runtime.prompt(started.sessionId, `${piSource} Pi / ${nodeSource} Node`)
        await vi.waitFor(
          () => expect(events.some((event) => event.type === 'prompt.completed')).toBe(true),
          { timeout: 20_000 }
        )
        expect(requests).toHaveLength(1)
        expect(await fs.readFile(paths.get(started.sessionId)!, 'utf8')).toContain(
          'Standalone response'
        )
        await runtime.stopSession(started.sessionId)
      } finally {
        shell.mockRestore()
        executable.mockRestore()
      }
    },
    60_000
  )
  it('stages a verified Pi update, atomically activates it, and rolls back to the bundled baseline', async () => {
    const maintenance = new RuntimeManager({
      bundledRoot,
      userRoot: path.join(root, 'managed'),
      stateFile: path.join(root, 'managed.json'),
      cache: path.resolve('.runtime-cache')
    })
    const before = await maintenance.configuration()
    const upgraded = await maintenance.update('pi')
    expect(upgraded.pi).toMatchObject({
      valid: true,
      integrity: 'verified',
      version: catalog.pi.version
    })
    expect(upgraded.pi.executablePath).toContain(path.join(root, 'managed'))
    expect(upgraded.previous.pi).toBe(true)
    expect(upgraded.configuration.node).toEqual(before.node)
    const restored = await maintenance.rollback('pi')
    expect(restored.pi.executablePath).toBe(
      await fs.realpath(
        path.join(bundledRoot, 'pi', runtimeLayout('pi', process.platform).executable)
      )
    )
    expect(restored.pi.valid).toBe(true)
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(maintenance.update('pi', cancelled.signal)).rejects.toThrow()
    expect((await maintenance.resolvePiRuntime()).executablePath).toBe(restored.pi.executablePath)
    // Includes official archive extraction and three full-tree hashes.
  }, 180_000)
  it('recovers the verified application baseline when an optional version is no longer usable', async () => {
    const stateFile = path.join(root, 'old-version.json')
    await fs.writeFile(
      stateFile,
      JSON.stringify({
        configuration: { pi: { source: 'bundled' }, node: { source: 'bundled' } },
        active: { pi: '1.2.0-abcdef' },
        previous: {}
      })
    )
    const upgradedApp = new RuntimeManager({
      bundledRoot,
      userRoot: path.join(root, 'missing-old-runtime'),
      stateFile,
      cache: path.join(root, 'cache')
    })
    const recovered = await upgradedApp.resolvePiRuntime()
    expect(recovered.valid).toBe(true)
    expect(recovered.integrity).toBe('verified')
    expect(recovered.diagnosticMessages.join()).toContain('application baseline')
    expect(JSON.parse(await fs.readFile(stateFile, 'utf8')).active.pi).toBe('1.2.0-abcdef')
  }, 30_000)
  it('blocks an ordinary Node MCP before it can fall through to inherited Node', async () => {
    await fs.writeFile(
      path.join(root, 'runtime.json'),
      JSON.stringify({
        configuration: {
          pi: { source: 'bundled' },
          node: { source: 'custom', customPath: path.join(root, 'missing-node') }
        },
        active: {},
        previous: {}
      })
    )
    const marker = path.join(root, 'mcp-launched')
    const script = path.join(root, 'ordinary.cjs')
    await fs.writeFile(
      script,
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, process.version)`
    )
    await fs.writeFile(
      path.join(config, 'mcp.json'),
      JSON.stringify({ mcpServers: { ordinary: { command: 'node', args: [script] } } })
    )
    await expect(
      runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
    ).rejects.toThrow('Node.js')
    expect(runtime.listRunning()).toEqual([])
    expect(await fs.stat(marker).catch(() => null)).toBeNull()
  }, 30_000)
  it('connects and calls a remote MCP without a usable Node runtime, without enumerating resources', async () => {
    await fs.writeFile(
      path.join(root, 'runtime.json'),
      JSON.stringify({
        configuration: {
          pi: { source: 'bundled' },
          node: { source: 'custom', customPath: path.join(root, 'missing-node') }
        },
        active: {},
        previous: {}
      })
    )
    const methods: string[] = []
    const remote = http.createServer(async (request, response) => {
      if (request.method !== 'POST') {
        response.writeHead(405).end()
        return
      }
      let body = ''
      for await (const chunk of request) body += chunk
      const q = JSON.parse(body)
      methods.push(q.method)
      if (q.id === undefined) {
        response.writeHead(202).end()
        return
      }
      const result =
        q.method === 'initialize'
          ? {
              protocolVersion: q.params.protocolVersion,
              capabilities: { tools: {}, resources: {} },
              serverInfo: { name: 'remote-fixture', version: '1' }
            }
          : q.method === 'tools/list'
            ? {
                tools: [
                  {
                    name: 'echo',
                    description: 'Remote echo',
                    inputSchema: {
                      type: 'object',
                      properties: { value: { type: 'string' } },
                      required: ['value']
                    }
                  }
                ]
              }
            : { content: [{ type: 'text', text: q.params?.arguments?.value ?? 'remote result' }] }
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }))
    })
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve))
    try {
      await fs.writeFile(
        path.join(config, 'mcp.json'),
        JSON.stringify({
          mcpServers: {
            remote: {
              url: `http://127.0.0.1:${(remote.address() as { port: number }).port}/mcp`,
              exposure: 'direct'
            }
          }
        })
      )
      const started = await runtime.startSession({ cwd, provider: 'fixture', modelId: 'fixture' })
      runtime.subscribe(started.sessionId, (event) => events.push(event))
      await vi.waitFor(
        async () =>
          expect(
            (await runtime.getTools(started.sessionId)).some(
              (tool) => tool.name === 'mcp__remote__echo'
            )
          ).toBe(true),
        { timeout: 15_000 }
      )
      expect((await manager.resolveNodeRuntime()).valid).toBe(false)
      replies.push(
        { tool: 'mcp__remote__echo', args: { value: 'remote MCP verified' } },
        'Remote completed'
      )
      await runtime.prompt(started.sessionId, 'Call remote fixture')
      await vi.waitFor(
        () => expect(events.some((event) => event.type === 'prompt.completed')).toBe(true),
        { timeout: 15_000 }
      )
      expect(
        events.some(
          (event) =>
            event.type === 'tool.completed' &&
            event.toolName === 'mcp__remote__echo' &&
            !event.isError
        )
      ).toBe(true)
      expect(methods).not.toContain('resources/list')
    } finally {
      remote.closeAllConnections()
      await new Promise<void>((resolve) => remote.close(() => resolve()))
    }
  }, 45_000)
})

/** Minimal desktop-extension peer: authenticates on the bridge socket and answers host calls. */
class FakeDesktopExtension {
  referenceEnabled = false
  private socket: net.Socket | null = null
  private buffer = ''
  private nextId = 0
  private readonly pending = new Map<string, (value: unknown) => void>()
  constructor(
    private readonly endpoint: string,
    private readonly token: string,
    private readonly sessionId: string
  ) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(this.endpoint)
      socket.on('error', reject)
      socket.on('connect', () => {
        this.socket = socket
        socket.write(JSON.stringify({ token: this.token }) + '\n')
        resolve()
      })
      socket.on('data', (chunk: Buffer) => {
        this.buffer += chunk.toString('utf8')
        let newline: number
        while ((newline = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, newline)
          this.buffer = this.buffer.slice(newline + 1)
          const message = JSON.parse(line) as {
            type?: string
            id?: string
            params?: { initial?: boolean }
            method?: string
            data?: unknown
            error?: string
          }
          if (message.type === 'response' && message.id) {
            const settle = this.pending.get(message.id)
            if (settle) {
              this.pending.delete(message.id)
              settle(message.error ? { error: message.error } : message.data)
            }
          } else if (message.type === 'request' && message.id && message.method) {
            if (message.method === 'set_tools') this.referenceEnabled = message.params?.initial === false
            socket.write(
              JSON.stringify({
                type: 'response',
                id: message.id,
                data: this.answer(message.method)
              }) + '\n'
            )
          }
        }
      })
    })
  }
  private answer(method: string): unknown {
    if (method === 'set_tools') return { suspension: null }
    if (method === 'tools') return [{ name: 'read_work_session', active: this.referenceEnabled }]
    if (method === 'snapshot')
      return {
        tools: [],
        entries: [],
        branch: [],
        leafId: null,
        sessionId: this.sessionId,
        idle: true
      }
    return null
  }
  call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = `extension-${this.nextId++}`
    return new Promise((resolve) => {
      this.pending.set(id, resolve)
      this.socket?.write(JSON.stringify({ type: 'request', id, method, params }) + '\n')
    })
  }
  destroy(): void {
    this.socket?.destroy()
    this.socket = null
  }
}

describe('PiRpcRuntime image validation errors', () => {
  const maxMb = MAX_ATTACHED_IMAGE_BYTES / 1024 / 1024
  const cases = [
    {
      code: IMAGE_ERROR_CODES.imagesNotArray,
      images: 'not-an-array',
      message: 'images must be an array'
    },
    {
      code: IMAGE_ERROR_CODES.tooManyImages,
      images: Array.from({ length: MAX_ATTACHED_IMAGES + 1 }, () => ({
        type: 'image',
        data: 'TQ==',
        mimeType: 'image/png'
      })),
      message: `A message can include at most ${MAX_ATTACHED_IMAGES} images`
    },
    {
      code: IMAGE_ERROR_CODES.notAnImage,
      images: [{ type: 'file', data: 'TQ==', mimeType: 'image/png' }],
      message: 'Each attachment must be an image'
    },
    {
      code: IMAGE_ERROR_CODES.invalidImageData,
      images: [{ type: 'image', data: 'not base64', mimeType: 'image/png' }],
      message: `Each image must be valid base64 image data of ${maxMb}MB or smaller`
    }
  ] as const

  const createRuntime = () =>
    new PiRpcRuntime({} as SessionService, { isChanging: () => false } as unknown as RuntimeManager, {
      configDir: () => '/tmp/agent',
      extensionPath: 'fixture-extension.mjs'
    })

  it.each(cases)(
    'returns $code when a prompt carries invalid images',
    async ({ code, images, message }) => {
      const runtime = createRuntime()

      await expect(runtime.prompt('session-1', 'hello', { images })).rejects.toMatchObject({
        message,
        recoverable: true,
        details: { imageError: code }
      })
    }
  )

  it.each(['steer', 'follow_up'] as const)(
    'returns $code when a %s command carries invalid images',
    async (type) => {
      for (const { code, images, message } of cases) {
        const runtime = createRuntime()
        ;(runtime as unknown as { live: Map<string, { slashCommand?: unknown }> }).live.set(
          'session-1',
          {}
        )

        await expect(
          runtime.executeAgentCommand('session-1', { type, message: 'hello', images })
        ).rejects.toMatchObject({ message, recoverable: true, details: { imageError: code } })
      }
    }
  )
})

describe('PiRpcRuntime no-progress watchdog', () => {
  const SESSION_ID = 'watchdog-fixture-session'
  let root: string
  let cwd: string
  let config: string
  let runtime: PiRpcRuntime
  let endpoint: string
  let token: string
  let extension: FakeDesktopExtension | null = null
  const sinks: Array<(event: Record<string, unknown>) => void> = []
  const events: HarnessEvent[] = []
  const windowSend = vi.fn()

  const until = async (ready: () => boolean): Promise<void> => {
    while (!ready()) await new Promise((resolve) => setImmediate(resolve))
  }
  const piEmits = (event: Record<string, unknown>): void => sinks[sinks.length - 1]!(event)
  const failures = (): HarnessEvent[] => events.filter((event) => event.type === 'runtime.error')

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'pi watchdog ')))
    cwd = path.join(root, 'workspace')
    config = path.join(root, 'agent')
    await fs.mkdir(cwd)
    await fs.mkdir(config)
    endpoint = ''
    token = ''
    sinks.length = 0
    events.length = 0
    windowSend.mockReset()
    extension = null
    vi.spyOn(PiRpcClient.prototype, 'start').mockImplementation(() => {})
    vi.spyOn(PiRpcClient.prototype, 'stop').mockImplementation(async () => {})
    const nativeQueue = Object.assign(Object.create(AgentSession.prototype), {
      _extensionRunner: { getCommand: (name: string) => name === 'registered' }
    }) as AgentSession
    vi.spyOn(PiRpcClient.prototype, 'request').mockImplementation(async (command) => {
      if (command.type === 'get_state')
        return { sessionId: SESSION_ID, sessionFile: path.join(config, 'session.jsonl') }
      if (command.type === 'prompt' && command.message === 'ordinary busy')
        throw new Error('fixture native busy rejection')
      if (command.message === '/registered')
        return nativeQueue[command.type === 'steer' ? 'steer' : 'followUp']('/registered')
      if (command.type === 'prompt') return { disposition: 'started' }
      return null
    })
    const onEvent = PiRpcClient.prototype.onEvent
    vi.spyOn(PiRpcClient.prototype, 'onEvent').mockImplementation(function (
      this: PiRpcClient,
      listener
    ) {
      sinks.push(listener)
      return onEvent.call(this, listener)
    })
    const bridgeStart = DesktopBridge.prototype.start
    vi.spyOn(DesktopBridge.prototype, 'start').mockImplementation(async function (
      this: DesktopBridge,
      directory: string
    ) {
      const env = await bridgeStart.call(this, directory)
      endpoint = String(env.PI_HARNESS_DESKTOP_SOCKET ?? '')
      token = String(env.PI_HARNESS_DESKTOP_TOKEN ?? '')
      return env
    })
    const paths = new Map<string, string>()
    const sessions = {
      cachePath: (id: string, file: string) => paths.set(id, file),
      invalidate: () => {},
      resolvePath: async (id: string) => paths.get(id) ?? null,
      get: async () => ({ info: { cwd } }),
      validateReference: async () => ({}),
      readReference: async () => ({ messages: ['approved text'] })
    } as unknown as SessionService
    const runtimes = {
      resolve: async (kind: string) => ({ valid: true, executablePath: `fixture-${kind}.exe` }),
      environment: async () => ({}),
      isChanging: () => false
    } as unknown as RuntimeManager
    runtime = new PiRpcRuntime(sessions, runtimes, {
      configDir: () => config,
      extensionPath: 'fixture-extension.mjs'
    })
    runtime.attachWindow(
      () =>
        ({
          isDestroyed: () => false,
          webContents: { isDestroyed: () => false, send: windowSend }
        }) as unknown as BrowserWindow
    )
  })
  afterEach(async () => {
    vi.useRealTimers()
    await runtime?.shutdownAll()
    extension?.destroy()
    vi.restoreAllMocks()
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  const startBusySession = async (emitAgentStart = true, toolNames?: string[]): Promise<void> => {
    const starting = runtime.startSession({ cwd, toolNames })
    await until(() => endpoint !== '')
    extension = new FakeDesktopExtension(endpoint, token, SESSION_ID)
    await extension.connect()
    await extension.call('ready', {})
    expect((await starting).sessionId).toBe(SESSION_ID)
    runtime.subscribe(SESSION_ID, (event) => events.push(event))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await runtime.prompt(SESSION_ID, 'Start the fixture run')
    if (emitAgentStart) piEmits({ type: 'agent_start' })
    expect(runtime.listRunning()).toEqual([SESSION_ID])
  }
  const converge = async (): Promise<void> => {
    vi.useRealTimers()
    await until(() => failures().length > 0)
  }

  it.each(['full', 'default'] as const)('keeps session reading for %s', async (preset) => {
    await startBusySession(true, getToolNamesForPreset(preset))
    piEmits({ type: 'agent_settled' })
    await runtime.prompt(SESSION_ID, 'selected', { sessionReferenceIds: ['source'] })
    expect(extension!.referenceEnabled).toBe(true)
  })

  it('cancels admission when aborted during compaction', async () => {
    await startBusySession()
    piEmits({ type: 'agent_settled' })
    const requests = vi.mocked(PiRpcClient.prototype.request)
    requests.mockClear()
    vi.spyOn(runtime as unknown as { ensureSmartCompaction: () => Promise<void> }, 'ensureSmartCompaction')
      .mockImplementationOnce(() => runtime.abort(SESSION_ID))
    await expect(runtime.prompt(SESSION_ID, 'cancelled', { sessionReferenceIds: ['source'] })).rejects.toThrow('cancelled')
    expect(requests.mock.calls.some(([cmd]) => cmd.type === 'prompt')).toBe(false)
    expect(runtime.listRunning()).toEqual([])
    await runtime.prompt(SESSION_ID, 'after abort')
    expect(requests.mock.calls.some(([cmd]) => cmd.type === 'prompt')).toBe(true)
  })

  it('authorizes a selected session only while the RPC prompt is active', async () => {
    await startBusySession()
    piEmits({ type: 'agent_settled' })
    const read = (sessionId: string) =>
      extension!.call('execute', { name: 'read_work_session', id: 'call', input: { sessionId } })
    await expect(
      runtime.prompt(SESSION_ID, 'reference', { sessionReferenceIds: ['source'] })
    ).rejects.toThrow('disabled')
    let afterRejected: unknown
    extension!.referenceEnabled = true
    for (const event of ['agent_settled', 'steer', 'followUp', 'abort'] as const) {
      const initial = 'Use read_work_session with sessionId "source"'
      await runtime.prompt(SESSION_ID, initial, { sessionReferenceIds: ['source'], streamingBehavior: 'steer' })
      expect(vi.mocked(PiRpcClient.prototype.request).mock.calls.at(-1)?.[0].type).toBe('prompt')
      const deliver = () => extension!.call('user_delivery', {
        suffix: String(vi.mocked(PiRpcClient.prototype.request).mock.calls.at(-1)?.[0].message).slice(-64)
      })
      expect(await read('source')).toMatchObject({ error: expect.any(String) })
      await deliver()
      expect(JSON.stringify(await read('source'))).toContain('approved text')
      expect(await read('unselected')).toMatchObject({
        error: expect.stringContaining('unavailable')
      })
      if (event === 'agent_settled') {
        await expect(runtime.prompt(SESSION_ID, 'ordinary busy')).rejects.toThrow()
        expect(runtime.listRunning()).toEqual([SESSION_ID])
        afterRejected = await read('source')
      } else if (event === 'steer' || event === 'followUp') {
        await expect(runtime[event](SESSION_ID, 'invalid image', [{}])).rejects.toThrow('image')
        await expect(runtime[event](SESSION_ID, '/registered')).rejects.toThrow('cannot be queued')
        expect(JSON.stringify(await read('source'))).toContain('approved text')
        const steer = () => runtime.prompt(SESSION_ID, 'selected', {
          streamingBehavior: event, sessionReferenceIds: ['next']
        })
        await steer()
        await expect(steer()).rejects.toThrow()
        expect(JSON.stringify(await read('source'))).toContain('approved text')
        expect(await read('next')).toMatchObject({ error: expect.any(String) })
        await deliver()
        expect(await read('source')).toMatchObject({ error: expect.any(String) })
        expect(JSON.stringify(await read('next'))).toContain('approved text')
        await runtime.prompt(SESSION_ID, 'unreferenced queued input', { streamingBehavior: event })
        await deliver()
        expect(await read('next')).toMatchObject({ error: expect.any(String) })
        expect(await read('source')).toMatchObject({ error: expect.any(String) })
      }
      if (event === 'abort') await runtime.abort(SESSION_ID)
      else piEmits({ type: 'agent_settled' })
      expect(await read('source')).toMatchObject({ error: expect.any(String) })
    }
    expect(JSON.stringify(afterRejected)).toContain('approved text')
  })

  it('keeps an RPC session idle when an overlapping reference prompt is refused after settlement', async () => {
    await startBusySession()
    piEmits({ type: 'agent_settled' })
    extension!.referenceEnabled = true
    await runtime.prompt(SESSION_ID, 'request A', { sessionReferenceIds: ['source'] })
    expect(runtime.listRunning()).toEqual([SESSION_ID])

    const request = vi.mocked(PiRpcClient.prototype.request)
    const original = request.getMockImplementation()!
    let enter!: () => void
    let release!: () => void
    const entered = new Promise<void>((resolve) => {
      enter = resolve
    })
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    let pause = true
    request.mockImplementation(async (...args) => {
      if (args[0].type === 'get_state' && pause) {
        pause = false
        enter()
        await delayed
      }
      return original(...args)
    })
    const outcome = runtime
      .prompt(SESSION_ID, 'overlapping request B', { sessionReferenceIds: ['source'] })
      .then(
        () => 'started',
        (error: Error) => error.message
      )
    await Promise.race([entered, outcome])
    piEmits({ type: 'agent_settled' })
    expect(runtime.listRunning()).toEqual([])
    release()
    const refused = await outcome
    const runningAfterRefusal = runtime.listRunning()
    const next = await runtime
      .prompt(SESSION_ID, 'fresh request C', { sessionReferenceIds: ['source'] })
      .then(
        () => 'started',
        (error: Error) => error.message
      )
    expect({ refused, runningAfterRefusal, next }).toEqual({
      refused: 'Finish the current request before referencing sessions',
      runningAfterRefusal: [],
      next: 'started'
    })
  })
  it('converges a busy session that stops making progress', async () => {
    await startBusySession()
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(String((failures()[0] as { message?: unknown }).message)).toContain(
      'stopped making progress'
    )
    expect(runtime.listRunning()).toEqual([])
    expect(await runtime.getAgentState(SESSION_ID)).toBeNull()
  }, 15_000)

  it('converges a run that goes silent before the first agent_start event', async () => {
    await startBusySession(false)
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS - 1)
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    vi.advanceTimersByTime(1)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(String((failures()[0] as { message?: unknown }).message)).toContain(
      'stopped making progress'
    )
    expect(runtime.listRunning()).toEqual([])
    expect(await runtime.getAgentState(SESSION_ID)).toBeNull()
  }, 15_000)

  it('re-arms on Pi progress events so an active run survives far past the threshold', async () => {
    await startBusySession()
    const steps: Array<[number, Record<string, unknown>]> = [
      [20 * 60_000, { type: 'message_update', assistantMessageEvent: { delta: 'still working' } }],
      [20 * 60_000, { type: 'tool_execution_start', toolCallId: 'tool-1', toolName: 'bash' }],
      [29 * 60_000, { type: 'tool_execution_update', toolCallId: 'tool-1', toolName: 'bash' }],
      [29 * 60_000, { type: 'tool_execution_end', toolCallId: 'tool-1', toolName: 'bash' }]
    ]
    for (const [gap, progress] of steps) {
      vi.advanceTimersByTime(gap)
      piEmits(progress)
      expect(runtime.listRunning()).toEqual([SESSION_ID])
    }
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS - 1)
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    vi.advanceTimersByTime(1)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(await runtime.getAgentState(SESSION_ID)).toBeNull()
  }, 15_000)

  it('still converges when only queue updates arrive', async () => {
    await startBusySession()
    vi.advanceTimersByTime(25 * 60_000)
    piEmits({ type: 'queue_update', steering: [], followUp: ['queued reply'] })
    vi.advanceTimersByTime(10 * 60_000)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(runtime.listRunning()).toEqual([])
  }, 15_000)

  it('pauses while a permission request waits for the user and resumes after the answer', async () => {
    await startBusySession()
    const asked = extension!.call('permission_request', {
      name: 'bash',
      input: { command: 'echo fixture' }
    })
    await until(() =>
      windowSend.mock.calls.some(([channel]) => channel === IPC_EVENT.agentPermission)
    )
    const permission = windowSend.mock.calls.find(
      ([channel]) => channel === IPC_EVENT.agentPermission
    )![1] as { requestId: string }
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS + 5 * 60_000)
    expect(failures()).toHaveLength(0)
    expect(await runtime.getAgentState(SESSION_ID)).not.toBeNull()
    expect(runtime.respondPermission(permission.requestId, false)).toBe(true)
    await expect(asked).resolves.toBe(false)
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS - 1)
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    vi.advanceTimersByTime(1)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(runtime.listRunning()).toEqual([])
  }, 15_000)

  it('accepts a new prompt on the same session after convergence', async () => {
    await startBusySession()
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    await converge()
    expect(await runtime.getAgentState(SESSION_ID)).toBeNull()
    const staleEndpoint = endpoint
    const retry = runtime.prompt(SESSION_ID, 'Resume the fixture run')
    await until(() => endpoint !== staleEndpoint)
    extension = new FakeDesktopExtension(endpoint, token, SESSION_ID)
    await extension.connect()
    await extension.call('ready', {})
    await expect(retry).resolves.toEqual({ disposition: 'started' })
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    expect((await runtime.getAgentState(SESSION_ID))?.sessionId).toBe(SESSION_ID)
    expect(failures()).toHaveLength(1)
  }, 15_000)

  it('re-arms the watchdog when a prompt fails after the run settled', async () => {
    await startBusySession()
    const prior = vi.mocked(PiRpcClient.prototype.request).getMockImplementation()
    let rejectPrompt: ((error: Error) => void) | undefined
    vi.mocked(PiRpcClient.prototype.request).mockImplementation(async (command) => {
      if (command.type === 'prompt')
        return new Promise((_resolve, reject) => {
          rejectPrompt = reject
        })
      return prior!(command)
    })
    const second = runtime.prompt(SESSION_ID, 'Steer the busy run')
    await until(() => rejectPrompt !== undefined)
    piEmits({ type: 'agent_settled', aborted: false })
    rejectPrompt!(new Error('prompt write failed'))
    await expect(second).rejects.toThrow('prompt write failed')
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    vi.advanceTimersByTime(DEFAULT_NO_PROGRESS_TIMEOUT_MS)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(String((failures()[0] as { message?: unknown }).message)).toContain(
      'stopped making progress'
    )
    expect(runtime.listRunning()).toEqual([])
  }, 15_000)

  it('applies a changed threshold to the next timer without a restart', async () => {
    const paths = new Map<string, string>()
    const sessions = {
      cachePath: (id: string, file: string) => paths.set(id, file),
      invalidate: () => {},
      resolvePath: async (id: string) => paths.get(id) ?? null,
      get: async () => ({ info: { cwd } })
    } as unknown as SessionService
    const runtimes = {
      resolve: async (kind: string) => ({ valid: true, executablePath: `fixture-${kind}.exe` }),
      environment: async () => ({}),
      isChanging: () => false
    } as unknown as RuntimeManager
    let limitMs = DEFAULT_NO_PROGRESS_TIMEOUT_MS
    runtime = new PiRpcRuntime(sessions, runtimes, {
      configDir: () => config,
      extensionPath: 'fixture-extension.mjs',
      noProgressTimeoutMs: () => limitMs
    })
    runtime.attachWindow(
      () =>
        ({
          isDestroyed: () => false,
          webContents: { isDestroyed: () => false, send: windowSend }
        }) as unknown as BrowserWindow
    )
    await startBusySession()
    limitMs = 60_000
    piEmits({ type: 'message_update', assistantMessageEvent: { delta: 'still working' } })
    vi.advanceTimersByTime(59_000)
    expect(runtime.listRunning()).toEqual([SESSION_ID])
    vi.advanceTimersByTime(1_000)
    await converge()
    expect(failures()).toHaveLength(1)
    expect(String((failures()[0] as { message?: unknown }).message)).toContain(
      'stopped making progress'
    )
    expect(runtime.listRunning()).toEqual([])
  }, 15_000)
})
