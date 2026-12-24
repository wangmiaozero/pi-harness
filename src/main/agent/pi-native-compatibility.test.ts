// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import type { RetrySettings } from '@earendil-works/pi-coding-agent'
import type { AgentEvent } from '@shared/types/workspace'
import type { ResolvedRuntime } from '@shared/runtime/schema'
import { setRuntimeProvider, type RuntimeProvider } from '../runtime/active'
import { SessionService } from '../sessions/session-service'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import { AgentRuntimeService } from './agent-runtime-service'
import { loadPiCodingAgent } from './pi-sdk'
import { mapAgentEvent } from '../harness/harness-events'
import { RunRegistry } from '../harness/runs/run-registry'

type Reply =
  | { tool: string; args: Record<string, unknown> }
  | { error: string; status: number; retryAfter?: string }
  | string

describe('Pi native execution compatibility', () => {
  let root: string
  let cwd: string
  let agentDir: string
  let server: http.Server
  let runtime: AgentRuntimeService
  const replies: Reply[] = []
  const requests: Record<string, unknown>[] = []
  const requestTimes: number[] = []
  const events: AgentEvent[] = []
  let workspace = 'first project'
  let policySignal: AbortSignal | undefined
  let largeUsage = false
  let capEverySummary = false
  let summaryMinOutput = 0

  async function writeFixtureSettings(retry: RetrySettings = { enabled: false }): Promise<void> {
    await fs.writeFile(
      path.join(agentDir, 'settings.json'),
      JSON.stringify({
        retry,
        compaction: { enabled: false },
        packages: [],
        skills: [],
        extensions: [],
        prompts: [],
        themes: []
      })
    )
  }

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'pi harness native-'))
    cwd = path.join(root, 'project')
    agentDir = path.join(root, 'agent')
    await fs.mkdir(cwd)
    await fs.mkdir(agentDir)
    vi.stubEnv('PI_CODING_AGENT_DIR', agentDir)
    replies.length = requests.length = requestTimes.length = events.length = 0
    workspace = 'first project'
    policySignal = undefined
    largeUsage = capEverySummary = false
    summaryMinOutput = 0
    server = http.createServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) body += chunk
      const payload = JSON.parse(body)
      requests.push(payload)
      requestTimes.push(performance.now())
      const summary = JSON.stringify(payload.messages).includes('context summarization assistant')
      const capped =
        summary &&
        (capEverySummary ||
          (largeUsage && payload.reasoning_effort !== 'low') ||
          Math.max(payload.max_tokens ?? 0, payload.max_completion_tokens ?? 0) < summaryMinOutput)
      const reply = replies.shift() ?? 'completed'
      if (typeof reply !== 'string' && 'error' in reply) {
        response.writeHead(reply.status, {
          'Content-Type': 'application/json',
          ...(reply.retryAfter ? { 'Retry-After': reply.retryAfter } : {})
        })
        response.end(JSON.stringify({ error: { message: reply.error } }))
        return
      }
      if (reply === 'provider-error-fixture') {
        response
          .writeHead(500, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: { message: 'fixture final provider failure' } }))
        return
      }
      const tool = typeof reply !== 'string'
      const delta = tool
        ? {
            role: 'assistant',
            reasoning_content: 'native reasoning retained',
            tool_calls: [
              {
                index: 0,
                id: `call-${requests.length}`,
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
      ]) {
        response.write(
          `data: ${JSON.stringify({
            id: 'local',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'fixture',
            ...(largeUsage && !summary
              ? { usage: { prompt_tokens: 120000, completion_tokens: 20, total_tokens: 120020 } }
              : {}),
            choices: [{ index: 0, ...part }]
          })}\n\n`
        )
      }
      response.end('data: [DONE]\n\n')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing local provider')
    await fs.writeFile(
      path.join(agentDir, 'models.json'),
      JSON.stringify({
        providers: {
          fixture: {
            api: 'openai-completions',
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
            apiKey: 'local-fixture-placeholder',
            models: [
              {
                id: 'fixture',
                name: 'Local fixture',
                reasoning: true,
                input: ['text'],
                contextWindow: 128000,
                maxTokens: 4096,
                compat: { thinkingFormat: 'deepseek' }
              }
            ]
          }
        }
      })
    )
    await writeFixtureSettings()
    runtime = new AgentRuntimeService(
      { invalidate: () => {}, cachePath: () => {} } as unknown as SessionService,
      {
        getPrompt: () =>
          `--- BEGIN PI-HARNESS WORKSPACE ---\n${workspace}\n--- END PI-HARNESS WORKSPACE ---`,
        assertWritable: async (target) => {
          if (target.includes('denied')) throw new Error('read-only fixture')
          return path.resolve(cwd, target)
        },
        assertToolAllowed: async (name, input, _sessionId, signal) => {
          if (name === 'bash' && JSON.stringify(input).includes('blocked-policy')) {
            throw new Error('policy fixture denied')
          }
          if (JSON.stringify(input).includes('policy-cancel-fixture')) {
            policySignal = signal
            await new Promise<void>((_resolve, reject) => {
              if (!signal) {
                reject(new Error('Missing native abort signal'))
                return
              }
              signal.addEventListener(
                'abort',
                () => reject(new Error('fixture permission cancelled')),
                { once: true }
              )
            })
          }
        }
      }
    )
  })

  afterEach(async () => {
    await runtime?.shutdownAll()
    server?.closeAllConnections()
    await new Promise<void>((resolve) => server?.close(() => resolve()))
    vi.unstubAllEnvs()
    await fs.rm(root, { recursive: true, force: true })
  })

  async function start(toolNames?: string[], model = { provider: 'fixture', modelId: 'fixture' }) {
    const started = await runtime.start({
      cwd,
      ...model,
      thinkingLevel: 'high',
      ...(toolNames ? { toolNames } : {})
    })
    runtime.subscribe(started.sessionId, (event) => events.push(event))
    return runtime.get(started.sessionId)!
  }

  async function run(sessionId: string, reply: Reply, message = 'Run fixture') {
    replies.push(reply, 'completed')
    const before = events.length
    let finish!: () => void
    const completed = new Promise<void>((resolve) => {
      finish = resolve
    })
    const unsubscribe = runtime.subscribe(sessionId, (event: AgentEvent) => {
      if (event.type === 'prompt_done') finish()
    })
    try {
      await runtime.prompt(sessionId, message)
      await completed
    } finally {
      unsubscribe()
    }
    return events.slice(before).filter((event) => event.type === 'tool_execution_end')
  }

  async function startRetrySession(retry: RetrySettings): Promise<string> {
    await writeFixtureSettings(retry)
    const { sessionId } = await start()
    // Prepare the SDK's lazy provider module before sending the first request.
    await import('@earendil-works/pi-ai/api/openai-completions')
    return sessionId
  }

  describe('session retries', () => {
    let sessionId: string

    beforeEach(async () => {
      sessionId = await startRetrySession({
        enabled: true,
        maxRetries: 1,
        baseDelayMs: 1,
        provider: { maxRetries: 0 }
      })
    })

    it.each([
      ['read ECONNRESET', 400],
      ['connect ETIMEDOUT', 400],
      ['write EPIPE', 400],
      ['Connection closed.', 400],
      [
        'Rate limit reached on tokens per min (TPM). Please try again in 0.1s. You can increase your rate limit by adding a payment method to your account at https://platform.openai.com/account/billing.',
        429
      ]
    ])('recovers a single native retry after %s', async (error, status) => {
      await run(sessionId, { error, status })
      expect(requests).toHaveLength(2)
      expect(events.filter((event) => event.type === 'prompt_done')).toEqual([
        { type: 'prompt_done', success: true }
      ])
    })
  })

  describe('provider retries', () => {
    let sessionId: string

    beforeEach(async () => {
      sessionId = await startRetrySession({ enabled: false, provider: { maxRetries: 1 } })
    })

    it.each(['tokens per minute (TPM)', 'requests per minute (RPM)'])(
      'honors Retry-After for a 429 on %s',
      async (scope) => {
        await run(sessionId, {
          error: `Rate limit exceeded on ${scope}`,
          status: 429,
          retryAfter: '0.1'
        })
        expect(requests).toHaveLength(2)
        expect(requestTimes[1]! - requestTimes[0]!).toBeGreaterThanOrEqual(95)
        expect(events.filter((event) => event.type === 'prompt_done')).toEqual([
          { type: 'prompt_done', success: true }
        ])
      }
    )
  })

  it('executes native tools and nested Codemode through workspace and policy guards', async () => {
    const wrapper = await start(['read', 'write', 'edit', 'bash', 'codemode'])
    await run(wrapper.sessionId, {
      tool: 'write',
      args: { path: 'allowed.txt', content: 'written' }
    })
    expect(await fs.readFile(path.join(cwd, 'allowed.txt'), 'utf8')).toBe('written')
    const direct = await run(wrapper.sessionId, {
      tool: 'write',
      args: { path: 'denied.txt', content: 'blocked' }
    })
    expect(direct).toContainEqual(expect.objectContaining({ toolName: 'write', isError: true }))
    const nested = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: 'await tools.write({path: "denied-nested.txt", content: "blocked"})'
      }
    })
    expect(JSON.stringify(nested)).toContain('read-only fixture')
    await expect(fs.stat(path.join(cwd, 'denied-nested.txt'))).rejects.toThrow()
    const policy = await run(wrapper.sessionId, {
      tool: 'bash',
      args: { command: 'echo blocked-policy' }
    })
    expect(JSON.stringify(policy)).toContain('policy fixture denied')
    workspace = 'second project'
    await run(wrapper.sessionId, { tool: 'read', args: { path: 'allowed.txt' } })
    const wire = JSON.stringify(requests.at(-1))
    expect(wire).toContain('second project')
    expect(wire).not.toContain('first project')
    expect(wire.match(/BEGIN PI-HARNESS WORKSPACE/g)).toHaveLength(1)
    const persisted = await fs.readFile(wrapper.inner.sessionFile!, 'utf8')
    expect(persisted).toContain('native reasoning retained')
    const sdk = await loadPiCodingAgent()
    expect(sdk.serializeConversation(sdk.convertToLlm(wrapper.inner.messages))).not.toContain(
      'native reasoning retained'
    )
  }, 60000)

  it('preserves inactive native tools and releases extensions on reload and shutdown', async () => {
    const extension = path.join(agentDir, 'extensions', 'fixture.js')
    await fs.mkdir(path.dirname(extension))
    await fs.writeFile(
      extension,
      `import fs from 'node:fs';
      export default function(pi) {
        pi.registerTool({ name: 'fixture_echo', label: 'Fixture', description: 'Echo',
          parameters: {type:'object',properties:{},additionalProperties:false},
          execute: async () => ({content:[{type:'text',text:'echo'}],details:{}}) });
        pi.on('session_shutdown', e => fs.appendFileSync(${JSON.stringify(path.join(root, 'shutdown'))}, e.reason+'\\n'));
      }`
    )
    // Auto-discovered extensions are native resources, not a mocked registry.
    const wrapper = await start(['read'])
    expect(wrapper.inner.getActiveToolNames()).toContain('fixture_echo')
    expect(wrapper.inner.getAllTools().map((tool) => tool.name)).toContain('codemode')
    expect(wrapper.inner.getActiveToolNames()).not.toContain('codemode')
    expect(wrapper.inner.getActiveToolNames()).not.toContain('tool_search')
    await run(wrapper.sessionId, { tool: 'fixture_echo', args: {} })
    await fs.unlink(extension)
    await wrapper.inner.reload()
    expect(wrapper.inner.getAllTools().map((tool) => tool.name)).not.toContain('fixture_echo')
    expect(await fs.readFile(path.join(root, 'shutdown'), 'utf8')).toBe('reload\n')
    await wrapper.shutdown()
    expect(runtime.get(wrapper.sessionId)).toBeUndefined()
  }, 60000)

  it('validates and coerces plain JSON Schema and legacy TypeBox extension tools through Pi 1.5', async () => {
    const extension = path.join(agentDir, 'extensions', 'schemas.ts')
    const observations = path.join(root, 'schema-inputs.jsonl')
    await fs.mkdir(path.dirname(extension))
    await fs.writeFile(
      extension,
      `
      import fs from 'node:fs'
      import { Type } from '@earendil-works/pi-ai'
      export default function(pi) {
        const schemas = {
          fixture_json: { type: 'object', properties: { count: { type: 'number' }, paths: { type: 'array', items: { type: 'string' } } }, required: ['count', 'paths'] },
          fixture_typebox: Type.Object({ count: Type.Number(), paths: Type.Array(Type.String()) })
        }
        for (const [name, parameters] of Object.entries(schemas)) pi.registerTool({ name, label: name, description: name, parameters,
          execute: async (_id, args) => {
            fs.appendFileSync(${JSON.stringify(observations)}, JSON.stringify({name, args})+'\\n')
            return { content: [{type:'text', text: JSON.stringify(args)}], details: {} }
          }
        })
      }
    `
    )
    const wrapper = await start(['read'])
    for (const tool of ['fixture_json', 'fixture_typebox']) {
      const valid = await run(wrapper.sessionId, { tool, args: { count: '2', paths: 'file.ts' } })
      expect(valid).toContainEqual(expect.objectContaining({ toolName: tool, isError: false }))
      const invalid = await run(wrapper.sessionId, { tool, args: { count: 'invalid', paths: [] } })
      expect(invalid).toContainEqual(expect.objectContaining({ toolName: tool, isError: true }))
      expect(JSON.stringify(invalid)).toContain('expected number')
    }
    const calls = (await fs.readFile(observations, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(calls).toEqual(
      ['fixture_json', 'fixture_typebox'].map((name) => ({
        name,
        args: { count: 2, paths: ['file.ts'] }
      }))
    )
    expect(await fs.readFile(wrapper.inner.sessionFile!, 'utf8')).toContain('fixture_typebox')
  }, 60000)

  it('propagates native cancellation through asynchronous tool permission checks', async () => {
    const wrapper = await start(['bash'])
    replies.push({ tool: 'bash', args: { command: 'echo policy-cancel-fixture' } })
    await runtime.prompt(wrapper.sessionId, 'Permission cancellation fixture')
    await expect.poll(() => Boolean(policySignal)).toBe(true)
    await wrapper.send({ type: 'abort' })
    expect(policySignal?.aborted).toBe(true)
    expect(wrapper.isRunning()).toBe(false)
    expect(requests).toHaveLength(1)
    expect(events).toContainEqual(expect.objectContaining({ type: 'agent_settled', aborted: true }))
  }, 60000)

  it('handles custom runs and aborts startup while the native session is busy', async () => {
    const extension = path.join(agentDir, 'extensions', 'startup.js')
    const observations = path.join(root, 'starts.jsonl')
    const release = path.join(root, 'release')
    await fs.mkdir(path.dirname(extension))
    await fs.writeFile(
      extension,
      `import fs from 'node:fs/promises';
      export default function(pi) {
        pi.registerCommand('fixture-custom', {description:'Custom run', handler: async () => {
          pi.sendMessage({customType:'fixture',content:'custom trigger',display:true},{triggerTurn:true});
        }});
        pi.on('before_agent_start',async (e,ctx)=>{
          await fs.appendFile(${JSON.stringify(observations)},JSON.stringify({type:e.messageType,idle:ctx.isIdle(),hasUI:ctx.hasUI})+'\\n');
          if(e.messageType==='user' && e.prompt==='blocked startup') {
            for(let i=0;i<4500;i++) {
              try {await fs.stat(${JSON.stringify(release)});break;}catch{}
              await new Promise(r=>setTimeout(r,10));
            }
          }
        });
      }`
    )
    const wrapper = await start()
    await runtime.prompt(wrapper.sessionId, '/fixture-custom')
    await expect
      .poll(async () => (await fs.readFile(observations, 'utf8')).includes('custom'))
      .toBe(true)
    await expect.poll(() => wrapper.isRunning()).toBe(false)
    const custom = JSON.parse((await fs.readFile(observations, 'utf8')).trim().split('\n')[0])
    expect(custom).toEqual({ type: 'custom', idle: false, hasUI: false })
    const before = requests.length
    const starting = runtime.prompt(wrapper.sessionId, 'blocked startup')
    await expect
      .poll(async () => (await fs.readFile(observations, 'utf8')).includes('user'))
      .toBe(true)
    expect(wrapper.isRunning()).toBe(true)
    const duplicate = expect(
      runtime.prompt(wrapper.sessionId, 'duplicate startup')
    ).rejects.toThrow()
    const aborting = wrapper.send({ type: 'abort' })
    await fs.writeFile(release, '')
    await aborting
    await starting
    await duplicate
    await expect.poll(() => wrapper.isRunning()).toBe(false)
    expect(requests).toHaveLength(before)
    expect(JSON.parse((await fs.readFile(observations, 'utf8')).trim().split('\n')[1]).idle).toBe(
      false
    )
  }, 60000)

  it('forks through native lifecycle hooks and restores thinking history without rewriting it', async () => {
    const extension = path.join(agentDir, 'extensions', 'fork.js')
    const cancelled = path.join(root, 'cancel-fork')
    const log = path.join(root, 'fork-events')
    await fs.mkdir(path.dirname(extension))
    await fs.writeFile(
      extension,
      `import fs from 'node:fs'; export default function(pi) {
      pi.on('session_before_fork',()=> {fs.appendFileSync(${JSON.stringify(log)},'before\\n');
        if(fs.existsSync(${JSON.stringify(cancelled)})) return {cancel:true}; });
      pi.on('session_shutdown',e=>fs.appendFileSync(${JSON.stringify(log)},e.reason+'\\n'));
    }`
    )
    const wrapper = await start()
    await run(wrapper.sessionId, {
      tool: 'write',
      args: { path: 'history.txt', content: 'history' }
    })
    const file = wrapper.inner.sessionFile!
    const original = await fs.readFile(file, 'utf8')
    const user = wrapper.inner.sessionManager
      .getEntries()
      .find((entry) => entry.type === 'message' && entry.message.role === 'user')!
    await fs.writeFile(cancelled, '')
    expect(await wrapper.send({ type: 'fork', entryId: user.id })).toEqual({ cancelled: true })
    expect(wrapper.isAlive()).toBe(true)
    await fs.unlink(cancelled)
    const fork = (await wrapper.send({ type: 'fork', entryId: user.id })) as {
      cancelled: boolean
      newSessionId: string
    }
    expect(fork.cancelled).toBe(false)
    expect(fork.newSessionId).not.toBe(wrapper.sessionId)
    expect(runtime.get(wrapper.sessionId)).toBeUndefined()
    expect(runtime.get(fork.newSessionId)?.isAlive()).toBe(true)
    expect(await fs.readFile(log, 'utf8')).toBe('before\nbefore\nfork\n')
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    const sdk = await loadPiCodingAgent()
    const restored = sdk.SessionManager.open(file)
    expect(JSON.stringify(restored.buildSessionContext().messages)).toContain(
      'native reasoning retained'
    )
    expect(restored.buildSessionContext().thinkingLevel).toBe('high')
  }, 60000)

  it('rejects SDK startup before starting the global MCP retained by Pi', async () => {
    const child = path.join(root, 'mcp-start.mjs')
    const marker = path.join(root, 'mcp-started.txt')
    await fs.writeFile(
      child,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'started')`
    )
    await fs.writeFile(
      path.join(agentDir, 'mcp.json'),
      JSON.stringify({ mcpServers: { fixture: { command: 'node', args: [child] } } })
    )
    await fs.mkdir(path.join(cwd, '.pi'))
    await fs.writeFile(
      path.join(cwd, '.pi/mcp.json'),
      JSON.stringify({ mcpServers: { fixture: { type: 'stdio' } } })
    )
    const selected: ResolvedRuntime = {
      source: 'system',
      executablePath: process.execPath,
      version: '24.22.0',
      platform: process.platform,
      arch: process.arch,
      valid: false,
      integrity: 'unmanaged',
      diagnosticMessages: []
    }
    vi.stubEnv('PATH', [path.dirname(process.execPath), process.env.PATH].join(path.delimiter))
    setRuntimeProvider({ resolve: async () => selected } as unknown as RuntimeProvider)
    try {
      await expect(start()).rejects.toMatchObject({ code: 'NODE_VERSION_TOO_LOW' })
      await expect(fs.stat(marker)).rejects.toMatchObject({ code: 'ENOENT' })
      selected.version = process.versions.node
      selected.valid = true
      await start()
      await expect
        .poll(() =>
          fs.stat(marker).then(
            () => true,
            () => false
          )
        )
        .toBe(true)
      expect(await fs.readFile(marker, 'utf8')).toBe('started')
    } finally {
      setRuntimeProvider(null)
    }
  }, 60000)

  it('runs stdio MCP with all JSON result shapes, resources and native Codemode limits', async () => {
    const child = path.join(root, 'mcp.mjs')
    const pidPath = path.join(root, 'mcp.pid')
    await fs.writeFile(
      child,
      `import fs from 'node:fs'; import readline from 'node:readline';
      fs.writeFileSync(${JSON.stringify(pidPath)},String(process.pid));
      const lines=readline.createInterface({input:process.stdin});
      lines.on('line',line=>{ const q=JSON.parse(line); if(q.id===undefined)return;
        let result;
        if(q.method==='initialize') result={protocolVersion:q.params.protocolVersion,capabilities:{tools:{},resources:{}},serverInfo:{name:'fixture',version:'1'},instructions:'Fixture namespace'};
        else if(q.method==='tools/list') result={tools:[{name:'echo',description:'Echo any JSON value',inputSchema:{type:'object',properties:{value:{}},required:['value']}}]};
        else if(q.method==='tools/call') result={content:[{type:'text',text:'echo'}],structuredContent:q.params.arguments.value};
        else if(q.method==='resources/list') result={resources:[{uri:'fixture://readme',name:'Readme',mimeType:'text/plain'}]};
        else if(q.method==='resources/templates/list') result={resourceTemplates:[]};
        else if(q.method==='resources/read') result={contents:[{uri:q.params.uri,text:'resource content',mimeType:'text/plain'}]};
        else return process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,error:{code:-32601,message:'Unknown'}})+'\\n');
        process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n');
      });`
    )
    await fs.writeFile(
      path.join(agentDir, 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          fixture: { command: process.execPath, args: [child], exposure: 'codemode' }
        }
      })
    )
    const wrapper = await start(['read'])
    expect(wrapper.inner.getActiveToolNames()).toContain('codemode')
    const shapes = [{ ok: true }, [1, 2], 'string', 42, true, null]
    const result = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: `text(await searchTools('echo',{namespace:'fixture'})); text(await describeNamespace('fixture')); const actual=[]; for (const value of ${JSON.stringify(shapes)}) { actual.push((await tools.mcp__fixture__echo({value})).structuredContent); } if(JSON.stringify(actual)!==${JSON.stringify(JSON.stringify(shapes))})throw new Error('JSON shapes changed'); text('all-shapes-verified');`
      }
    })
    const output = JSON.stringify(result)
    for (const fragment of ['all-shapes-verified', 'Fixture namespace'])
      expect(output).toContain(fragment)
    expect(result.find((event) => event.toolName === 'codemode')?.isError).toBe(false)

    // The first script waits for the pending MCP namespace. The next script can
    // use the resource tools that the connected server has now declared.
    const resources = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: `text(await tools.list_mcp_resources({})); text(await tools.read_mcp_resource({server:'fixture',uri:'fixture://readme'}));`
      }
    })
    expect(JSON.stringify(resources)).toContain('fixture://readme')
    expect(JSON.stringify(resources)).toContain('resource content')
    expect(resources.find((event) => event.toolName === 'codemode')?.isError).toBe(false)
    const reach = wrapper.inner.getAllTools().find((tool) => tool.name === 'codemode')?.reachesTools
    expect(
      typeof reach === 'function' ? reach({ code: 'text(await searchTools("echo"))' }) : reach
    ).toEqual([])
    const timeout = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: '// @options: {"timeout_ms": 100}\nwhile (true) {}'
      }
    })
    expect(timeout).toContainEqual(expect.objectContaining({ toolName: 'codemode', isError: true }))
    const lots = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: 'for (let i = 0; i < 100; i++) text("output-" + i)'
      }
    })
    expect(JSON.stringify(lots)).toContain('output-99')
    const invalid = await run(wrapper.sessionId, {
      tool: 'codemode',
      args: {
        code: 'throw new Error("fixture script failure")'
      }
    })
    expect(invalid).toContainEqual(expect.objectContaining({ toolName: 'codemode', isError: true }))
    expect(JSON.stringify(invalid)).toContain('fixture script failure')
    replies.push({ tool: 'codemode', args: { code: 'while (true) {}' } })
    const before = events.length
    await runtime.prompt(wrapper.sessionId, 'Cancel sandbox fixture')
    await expect
      .poll(() =>
        events
          .slice(before)
          .some((event) => event.type === 'tool_execution_start' && event.toolName === 'codemode')
      )
      .toBe(true)
    await wrapper.send({ type: 'abort' })
    await expect.poll(() => wrapper.isRunning()).toBe(false)
    expect(events.slice(before)).toContainEqual(
      expect.objectContaining({ type: 'agent_settled', aborted: true })
    )
    const pid = Number(await fs.readFile(pidPath, 'utf8'))
    await wrapper.shutdown()
    await expect
      .poll(() => {
        try {
          process.kill(pid, 0)
          return false
        } catch {
          return true
        }
      })
      .toBe(true)
  }, 60000)

  it('isolates missing and failed extensions while preserving valid native tools', async () => {
    const extensions = path.join(agentDir, 'extensions')
    await fs.mkdir(extensions)
    const bad = path.join(extensions, 'failed.js')
    await fs.writeFile(bad, 'export default function(){throw new Error("fixture init failure")}')
    const dependency = path.join(extensions, 'dependency.js')
    await fs.writeFile(
      dependency,
      'import "missing-pi-fixture-dependency"; export default function(){}'
    )
    const settings = path.join(agentDir, 'settings.json')
    const previous = JSON.parse(await fs.readFile(settings, 'utf8'))
    await fs.writeFile(
      settings,
      JSON.stringify({ ...previous, extensions: [path.join(root, 'missing.js')] })
    )
    const wrapper = await start()
    const failures = JSON.stringify(wrapper.inner.resourceLoader.getExtensions().errors)
    expect(failures).toContain('fixture init failure')
    expect(failures).toContain('missing-pi-fixture-dependency')
    // Native discovery skips absent resource paths; failed factories/imports report errors.
    expect(
      wrapper.inner.resourceLoader
        .getExtensions()
        .extensions.some((extension) => extension.path === path.join(root, 'missing.js'))
    ).toBe(false)
    const result = await run(wrapper.sessionId, {
      tool: 'write',
      args: { path: 'survives.txt', content: 'survives' }
    })
    expect(result).toContainEqual(expect.objectContaining({ toolName: 'write', isError: false }))
    expect(await fs.readFile(path.join(cwd, 'survives.txt'), 'utf8')).toBe('survives')
  }, 60000)

  it('uses native HTTP MCP discovery, deferred tools, request timeout and reconnect', async () => {
    let initializations = 0
    let markHungCall!: () => void
    const hungCall = new Promise<void>((resolve) => {
      markHungCall = resolve
    })
    const web = http.createServer(async (request, response) => {
      if (request.method !== 'POST') {
        response.writeHead(405).end()
        return
      }
      let body = ''
      for await (const chunk of request) body += chunk
      const call = JSON.parse(body)
      if (call.id === undefined) {
        response.writeHead(202).end()
        return
      }
      let result: unknown
      if (call.method === 'initialize') {
        initializations++
        result = {
          protocolVersion: call.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'web', version: '1' }
        }
      } else if (call.method === 'tools/list')
        result = {
          tools: [
            {
              name: 'echo',
              description: 'Echo HTTP',
              inputSchema: { type: 'object', properties: { hang: { type: 'boolean' } } }
            }
          ]
        }
      else if (call.method === 'tools/call') {
        if (call.params.arguments.hang) {
          markHungCall()
          return
        }
        result = { content: [{ type: 'text', text: 'HTTP native result' }], structuredContent: 42 }
      } else result = {}
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: call.id, result }))
    })
    await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve))
    const address = web.address()
    if (!address || typeof address === 'string') throw new Error('Missing MCP address')
    await fs.writeFile(
      path.join(agentDir, 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          web: {
            url: `http://127.0.0.1:${address.port}/mcp`,
            exposure: 'deferred',
            timeout: 0.1
          }
        }
      })
    )
    try {
      // Pi applies the same deadline to initialize, tools/list and tools/call.
      // Let real HTTP discovery finish before advancing the deliberately hung call's deadline.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const wrapper = await start(['read'])
      expect(wrapper.inner.getActiveToolNames()).toContain('tool_search')
      expect(wrapper.inner.getActiveToolNames()).not.toContain('mcp__web__echo')
      const found = await run(wrapper.sessionId, { tool: 'tool_search', args: { query: 'echo' } })
      expect(JSON.stringify(found)).toContain('mcp__web__echo')
      expect(wrapper.inner.getActiveToolNames()).toContain('mcp__web__echo')
      const called = await run(wrapper.sessionId, { tool: 'mcp__web__echo', args: {} })
      expect(JSON.stringify(called)).toContain('HTTP native result')
      const pending = run(wrapper.sessionId, { tool: 'mcp__web__echo', args: { hang: true } })
      await hungCall
      await vi.advanceTimersByTimeAsync(100)
      const timeout = await pending
      expect(timeout).toContainEqual(
        expect.objectContaining({ toolName: 'mcp__web__echo', isError: true })
      )
      expect(JSON.stringify(timeout)).toContain('MCP request timed out after 100ms')
      await runtime.prompt(wrapper.sessionId, '/mcp reconnect web')
      await expect.poll(() => initializations).toBe(2)
      await wrapper.shutdown()
    } finally {
      vi.useRealTimers()
      web.closeAllConnections()
      await new Promise<void>((resolve) => web.close(() => resolve()))
    }
  }, 60000)

  it('loads native theme vars and safely falls back without changing renderer settings', async () => {
    const sdk = await loadPiCodingAgent()
    const colors = Object.fromEntries(
      [
        'accent',
        'border',
        'borderAccent',
        'borderMuted',
        'success',
        'error',
        'warning',
        'muted',
        'dim',
        'text',
        'thinkingText',
        'selectedBg',
        'userMessageBg',
        'userMessageText',
        'customMessageBg',
        'customMessageText',
        'customMessageLabel',
        'toolPendingBg',
        'toolSuccessBg',
        'toolErrorBg',
        'toolTitle',
        'toolOutput',
        'mdHeading',
        'mdLink',
        'mdLinkUrl',
        'mdCode',
        'mdCodeBlock',
        'mdCodeBlockBorder',
        'mdQuote',
        'mdQuoteBorder',
        'mdHr',
        'mdListBullet',
        'toolDiffAdded',
        'toolDiffRemoved',
        'toolDiffContext',
        'syntaxComment',
        'syntaxKeyword',
        'syntaxFunction',
        'syntaxVariable',
        'syntaxString',
        'syntaxNumber',
        'syntaxType',
        'syntaxOperator',
        'syntaxPunctuation',
        'thinkingOff',
        'thinkingMinimal',
        'thinkingLow',
        'thinkingMedium',
        'thinkingHigh',
        'thinkingXhigh',
        'bashMode'
      ].map((key) => [key, 'brand'])
    )
    const themes = path.join(agentDir, 'themes')
    await fs.mkdir(themes)
    const file = path.join(themes, 'fixture.json')
    const original = JSON.stringify({
      name: 'fixture',
      appearance: 'dark',
      vars: { brand: '#ff00ff' },
      colors
    })
    await fs.writeFile(file, original)
    sdk.initTheme('fixture')
    // eslint-disable-next-line no-control-regex -- Assert the actual ANSI color escape byte.
    const magenta = /\u001b\[38;(?:2;255;0;255|5;201)m/
    expect(sdk.getMarkdownTheme().quote('sample')).toMatch(magenta)
    await fs.writeFile(
      file,
      JSON.stringify({ name: 'fixture', colors: { mdQuote: 'broken color' } })
    )
    expect(() => sdk.initTheme('fixture')).not.toThrow()
    expect(sdk.getMarkdownTheme().quote('sample')).not.toMatch(magenta)
    await fs.writeFile(file, original)
    sdk.initTheme('fixture')
    expect(sdk.getMarkdownTheme().quote('sample')).toMatch(magenta)
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    await fs.unlink(file)
    expect(() => sdk.initTheme('fixture')).not.toThrow()
  })

  it('dispatches only registered native extension commands and surfaces handler failures', async () => {
    await fs.mkdir(path.join(agentDir, 'extensions'))
    const marker = path.join(cwd, 'command-arguments')
    await fs.writeFile(
      path.join(agentDir, 'extensions', 'commands.js'),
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
    const { sessionId } = await start()
    await expect(
      runtime.command(sessionId, { type: 'list_slash_commands' })
    ).resolves.toContainEqual({
      name: 'fixture-command',
      description: 'Record fixture arguments',
      source: 'extension'
    })
    const run = (name: string, args: string) =>
      runtime.command(sessionId, { type: 'run_slash_command', name, args })
    await expect(run('missing-command', '')).rejects.toThrow(/no longer available/)
    await run('fixture-command', 'one two\nthree')
    expect(await fs.readFile(marker, 'utf8')).toBe('one two\nthree')
    await expect(run('fixture-command', 'fail')).rejects.toThrow('fixture command failure')
    expect(requests).toHaveLength(0)
  })

  it('reads legacy and truncated history through native migration without changing source bytes', async () => {
    const file = path.join(root, 'legacy.jsonl')
    const entries = [
      { type: 'session', version: 2, id: 'legacy', cwd, timestamp: '2026-10-13T00:00:00Z' },
      {
        type: 'thinking_level_change',
        id: 'thinking',
        parentId: null,
        thinkingLevel: 'high',
        timestamp: '2026-10-13T00:00:01Z'
      },
      {
        type: 'message',
        id: 'custom',
        parentId: 'thinking',
        timestamp: '2026-10-13T00:00:02Z',
        message: {
          role: 'hookMessage',
          customType: 'fixture',
          display: true,
          content: 'legacy custom',
          timestamp: 1
        }
      },
      {
        type: 'message',
        id: 'assistant',
        parentId: 'custom',
        timestamp: '2026-10-13T00:00:03Z',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'retained thinking' },
            { type: 'text', text: 'visible' }
          ],
          model: 'fixture',
          provider: 'fixture',
          timestamp: 2
        }
      }
    ]
    const original = entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n{"partial"'
    await fs.writeFile(file, original)
    const service = new SessionService(
      {} as never,
      {} as never,
      { invalidate: () => {} } as never,
      { list: async () => [], close: async () => {} }
    )
    service.cachePath('legacy', file)
    const detail = await service.get('legacy')
    expect(detail.context.thinkingLevel).toBe('high')
    expect(JSON.stringify(detail.context.messages)).toContain('retained thinking')
    expect(detail.context.messages).toContainEqual(
      expect.objectContaining({ role: 'custom', content: 'legacy custom' })
    )
    expect(await fs.readFile(file, 'utf8')).toBe(original)
    await service.close()
  })

  it('compacts a real native session while retaining original thinking and restoring its level', async () => {
    const wrapper = await start()
    await run(wrapper.sessionId, {
      tool: 'write',
      args: { path: 'compact.txt', content: 'fixture' }
    })
    for (let index = 0; index < 30; index++)
      wrapper.inner.sessionManager.appendMessage({
        role: 'user',
        content: `history ${index} ` + 'context '.repeat(2000),
        timestamp: Date.now()
      })
    wrapper.inner.refreshContext()
    const result = (await wrapper.send({ type: 'compact' })) as {
      summary: string
      firstKeptEntryId: string
    }
    // Pi appends tracked file operations to the provider's summary.
    expect(result.summary).toBe('completed\n\n<modified-files>\ncompact.txt\n</modified-files>')
    expect(result.firstKeptEntryId).toBeTruthy()
    expect(wrapper.inner.thinkingLevel).toBe('high')
    expect(wrapper.inner.sessionManager.getEntries()).toContainEqual(
      expect.objectContaining({ type: 'compaction', summary: result.summary })
    )
    expect(await fs.readFile(wrapper.inner.sessionFile!, 'utf8')).toContain(
      'native reasoning retained'
    )
  }, 60000)

  it('automatically compacts long conversations with low reasoning and restores the user level', async () => {
    const wrapper = await start()
    expect(wrapper.inner.autoCompactionEnabled).toBe(true)
    for (let i = 0; i < 3; i++)
      await run(wrapper.sessionId, 'completed', `history ${i} ` + 'context '.repeat(12000))
    largeUsage = true
    await run(wrapper.sessionId, 'completed', 'Continue the existing work')
    await expect
      .poll(() =>
        events.some((event) => event.type === 'compaction_end' && event.reason === 'threshold')
      )
      .toBe(true)
    const summaries = requests.filter((request) =>
      JSON.stringify(request.messages).includes('<conversation>')
    )
    expect(summaries.length).toBeGreaterThan(0)
    expect(summaries.every((request) => request.reasoning_effort === 'low')).toBe(true)
    expect(
      wrapper.inner.sessionManager.getEntries().some((entry) => entry.type === 'compaction')
    ).toBe(true)
    expect(wrapper.inner.thinkingLevel).toBe('high')
    expect(events.some((event) => event.type === 'prompt_error')).toBe(false)
  }, 60000)

  it('gives native summaries a separate budget and retries a capped summary without changing chat limits', async () => {
    const file = path.join(agentDir, 'models.json')
    const config = JSON.parse(await fs.readFile(file, 'utf8'))
    const provider = config.providers.fixture
    provider.models[0].id = 'kimi-k3.1-pro'
    provider.models[0].compat = { supportsReasoningEffort: false }
    config.providers = { 'ark-code': provider }
    await fs.writeFile(file, JSON.stringify(config))
    const wrapper = await start(undefined, { provider: 'ark-code', modelId: 'kimi-k3.1-pro' })
    for (let i = 0; i < 3; i++)
      await run(wrapper.sessionId, 'completed', `history ${i} ` + 'context '.repeat(12000))
    summaryMinOutput = 32768
    await wrapper.send({ type: 'compact' })
    const summaries = requests.filter((request) =>
      JSON.stringify(request.messages).includes('context summarization assistant')
    )
    expect(summaries).toHaveLength(2)
    expect(summaries.map((request) => request.max_completion_tokens ?? request.max_tokens)).toEqual(
      [16384, 32768]
    )
    expect(summaries.every((request) => request.reasoning_effort === 'low')).toBe(true)
    await run(wrapper.sessionId, 'completed', 'Continue after the complete checkpoint')
    const normal = requests.filter(
      (request) => !JSON.stringify(request.messages).includes('context summarization assistant')
    )
    expect(
      normal.every((request) => (request.max_completion_tokens ?? request.max_tokens) === 4096)
    ).toBe(true)
    expect(wrapper.inner.model?.maxTokens).toBe(4096)
    expect(wrapper.inner.thinkingLevel).toBe('high')
    expect(await fs.readFile(file, 'utf8')).toBe(JSON.stringify(config))
    expect(
      wrapper.inner.sessionManager.getEntries().filter((entry) => entry.type === 'compaction')
    ).toHaveLength(1)
  }, 60000)

  it.each([false, true])(
    'never persists an incomplete summary (separate budget: %s)',
    async (knownProfile) => {
      if (knownProfile) {
        const file = path.join(agentDir, 'models.json')
        const config = JSON.parse(await fs.readFile(file, 'utf8'))
        config.providers.fixture.models[0].id = 'kimi-k3.1-pro'
        config.providers = { 'ark-code': config.providers.fixture }
        await fs.writeFile(file, JSON.stringify(config))
      }
      const wrapper = await start(
        undefined,
        knownProfile ? { provider: 'ark-code', modelId: 'kimi-k3.1-pro' } : undefined
      )
      await run(wrapper.sessionId, 'completed')
      for (let i = 0; i < 30; i++)
        wrapper.inner.sessionManager.appendMessage({
          role: 'user',
          content: `history ${i} ` + 'context '.repeat(2000),
          timestamp: Date.now()
        })
      wrapper.inner.refreshContext()
      capEverySummary = true
      await expect(wrapper.send({ type: 'compact' })).rejects.toThrow('summary is incomplete')
      expect(
        wrapper.inner.sessionManager.getEntries().some((entry) => entry.type === 'compaction')
      ).toBe(false)
      if (knownProfile) {
        const summaries = requests.filter((request) =>
          JSON.stringify(request.messages).includes('context summarization assistant')
        )
        // The serialized history nearly fills this fixture's 128k window. Both
        // summary attempts must fit, followed by Pi's native fallback.
        const budgets = summaries.map(
          (request) => request.max_completion_tokens ?? request.max_tokens
        )
        expect(budgets).toEqual([expect.any(Number), budgets[0], 4096])
        expect(budgets[0]).toBeGreaterThan(4096)
        expect(budgets[0]).toBeLessThan(16384)
      }
      expect(await fs.readFile(wrapper.inner.sessionFile!, 'utf8')).toContain('history 29')
      expect(wrapper.inner.thinkingLevel).toBe('high')
    },
    60000
  )

  it('settles final provider errors as failed rather than successful idle runs', async () => {
    const wrapper = await start()
    const registry = new RunRegistry({
      emit: () => {},
      getBudget: () => ({
        maxTokens: null,
        maxCost: null,
        maxToolCalls: null,
        maxRunDurationMs: null
      }),
      getEntries: async () =>
        wrapper.inner.sessionManager.getEntries().map((entry) => ({ ...entry })),
      getLastAssistantText: async () => '',
      onRunSettled: async () => {}
    })
    runtime.subscribe(wrapper.sessionId, (event) => {
      for (const mapped of mapAgentEvent(event)) registry.handleEvent(wrapper.sessionId, mapped)
    })
    registry.handleEvent(wrapper.sessionId, {
      type: 'prompt.started',
      timestamp: Date.now(),
      message: 'failure fixture'
    })
    replies.push('provider-error-fixture')
    await runtime.prompt(wrapper.sessionId, 'failure fixture')
    await expect
      .poll(async () => (await registry.listRuns(wrapper.sessionId))[0]?.status)
      .toBe('failed')
    const run = (await registry.listRuns(wrapper.sessionId))[0]
    expect(run.error).toContain('fixture final provider failure')
    expect(run.steps.filter((step) => step.kind === 'error')).toHaveLength(1)
    expect(events.findIndex((event) => event.type === 'prompt_error')).toBeLessThan(
      events.findIndex((event) => event.type === 'agent_settled')
    )
  }, 60000)
})
