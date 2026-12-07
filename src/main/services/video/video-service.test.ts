import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AppMetadata } from '../metadata-store'
import { VideoService } from './video-service'
import { VideoTaskStore } from './video-task-store'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

interface HarnessOptions {
  respond?: (url: string, method: string) => Response | Promise<Response>
  capabilities?: { t2v: boolean; i2v: boolean }
  waitTimeoutMs?: number
  media?: Record<string, unknown>
  apiKey?: string | null
  /** Project folders the app knows about; only these may receive media. */
  projects?: string[]
  /** App profile folder a plain session writes into. */
  appRoot?: string
}

async function harness(options: HarnessOptions = {}) {
  // The project Home has open; a session save must never land inside it.
  const workspaceDir = await tempDir('pi-video-ws-')
  const appRoot = options.appRoot ?? (await tempDir('pi-video-app-'))
  const taskDir = await tempDir('pi-video-store-')
  const calls: Array<{ url: string; method: string; body?: string }> = []
  const store = new VideoTaskStore(taskDir)
  await store.init()

  const metadata = {
    read: async () =>
      ({
        providers: {},
        models: {
          'relay::sora-2': {
            capabilities: { text: true, video: options.capabilities ?? { t2v: true, i2v: false } },
            media: options.media ?? { protocol: 'openai-videos', parameterFormat: 'standard' }
          }
        }
      }) as unknown as AppMetadata
  }

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined })
    if (options.respond) return options.respond(url, method)
    if (method === 'POST' && url.endsWith('/videos'))
      return json({ id: 'video_1', status: 'queued' })
    if (url.endsWith('/videos/video_1')) return json({ id: 'video_1', status: 'running' })
    if (url.endsWith('/videos/video_1/content')) return new Response(new Uint8Array([1, 2, 3]))
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch

  const service = new VideoService({
    providers: {
      get: async () =>
        ({
          id: 'p1',
          key: 'relay',
          displayName: 'Relay',
          enabled: true,
          protocol: 'openai-completions',
          baseUrl: 'https://relay.test/v1',
          apiKeyRef: null,
          apiKey: null,
          headers: {},
          authHeader: true,
          timeout: null,
          defaultModelId: null,
          modelCount: 1,
          createdAt: 0,
          updatedAt: 0
        }) as never,
      resolveProviderCredential: async () =>
        options.apiKey === undefined ? 'test-key' : options.apiKey
    },
    metadata: metadata as never,
    store,
    settings: { read: async () => ({ media: { videoFolder: '' } }) } as never,
    access: {
      assertWritable: async (target: string) => target,
      assertMediaWritable: async (target: string) => target
    } as never,
    projects: { listProjectRoots: () => options.projects ?? [] },
    userData: appRoot,
    fetchImpl,
    sleep: async () => undefined,
    waitTimeoutMs: options.waitTimeoutMs ?? 600_000
  })

  return { service, calls, store, workspaceDir, appRoot }
}

function json(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}

const request = {
  providerKey: 'relay',
  modelId: 'sora-2',
  mode: 't2v' as const,
  prompt: 'a slow push-in through neon rain'
}

describe('VideoService', () => {
  it('submits once, polls, downloads and saves the artifact', async () => {
    const { service, calls, workspaceDir, appRoot } = await harness({
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/videos')) return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({
            id: 'video_1',
            status: 'completed',
            progress: 100,
            url: 'https://cdn.test/clip.mp4'
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([9, 8, 7, 6]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate(request)
    expect(result.task.status).toBe('completed')
    expect(result.task.mediaUrl).toBe(`pi-media://video/${result.task.operationId}`)
    expect(result.resolved.parameterFormat).toBe('standard')

    const saved = await fs.readFile(result.task.savedTo!, null).catch(() => null)
    expect(saved && [...saved]).toEqual([9, 8, 7, 6])
    expect(result.task.savedTo).toContain(path.join('generate', 'video'))
    expect(result.task.savedTo!.startsWith(appRoot)).toBe(true)
    expect(result.task.savedTo!.startsWith(workspaceDir)).toBe(false)

    const posts = calls.filter((call) => call.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0]!.body).toContain('"model":"sora-2"')
  })

  it('stores the media session on the task without changing the paid fingerprint', async () => {
    const { service, store } = await harness({
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/videos'))
          return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([1]))
        return new Response('nope', { status: 404 })
      }
    })

    const first = await service.generate({ ...request, sessionId: 'session-a' })
    expect(first.task.sessionId).toBe('session-a')
    expect((await store.list()).at(0)?.sessionId).toBe('session-a')

    // Same prompt in another media session: the existing paid task is reused,
    // so the record keeps the session that actually produced it.
    const second = await service.generate({ ...request, sessionId: 'session-b' })
    expect(second.task.operationId).toBe(first.task.operationId)
    expect(second.task.sessionId).toBe('session-a')
  })

  it('never pays twice for the same fingerprint', async () => {
    const { service, calls } = await harness({
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/videos')) return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([1]))
        return new Response('nope', { status: 404 })
      }
    })

    const first = await service.generate(request)
    const second = await service.generate(request)
    expect(second.task.operationId).toBe(first.task.operationId)
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('records an unknown submission instead of retrying the create POST', async () => {
    const { service, calls } = await harness({
      respond: () => new Response('upstream exploded', { status: 502 })
    })
    const result = await service.generate(request)
    expect(result.task.status).toBe('submission_unknown')
    expect(result.task.failedStage).toBe('submit')
    expect(result.task.nextAction).toBe('check_usage_logs')
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('returns pending when the wait window closes without inventing success', async () => {
    const { service, calls } = await harness({
      waitTimeoutMs: 5,
      respond: (url, method) => {
        if (method === 'POST') return json({ id: 'video_1', status: 'queued' })
        return json({ id: 'video_1', status: 'running' })
      }
    })
    const result = await service.generate(request)
    expect(result.task.status).toBe('pending')
    expect(result.task.nextAction).toBe('query_video_task')
    expect(result.task.mediaUrl).toBeNull()
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('refuses image-to-video before any network call when the model is t2v-only', async () => {
    const { service, calls } = await harness()
    await expect(
      service.generate({
        ...request,
        mode: 'i2v',
        sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
      })
    ).rejects.toThrow(/image-to-video/)
    expect(calls).toHaveLength(0)
  })

  it('rejects a Chinese wan model that is asked for audio', async () => {
    const { service, calls } = await harness({
      capabilities: { t2v: true, i2v: false },
      media: { protocol: 'dashscope', parameterFormat: 'wan' }
    })
    await expect(service.generate({ ...request, generateAudio: true })).rejects.toThrow(
      /does not generate audio/
    )
    expect(calls).toHaveLength(0)
  })

  it('keeps a failed download recoverable without regenerating', async () => {
    const { service, calls } = await harness({
      respond: (url, method) => {
        if (method === 'POST') return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        return new Response('cdn down', { status: 503 })
      }
    })
    const result = await service.generate(request)
    expect(result.task.status).toBe('download_pending')
    expect(result.task.nextAction).toBe('retry_download')
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)

    const retried = await service.query(result.task.operationId)
    expect(retried.task.status).toBe('download_pending')
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('refuses a missing provider credential before submitting', async () => {
    const { service, calls } = await harness({ apiKey: null })
    await expect(service.generate(request)).rejects.toThrow(/No API key/)
    expect(calls).toHaveLength(0)
  })

  it('submits and polls the SiliconFlow video API with body-carried task ids', async () => {
    let polls = 0
    const { service, calls } = await harness({
      media: { protocol: 'siliconflow' },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/video/submit')) return json({ requestId: 'req-1' })
        if (method === 'POST' && url.endsWith('/video/status')) {
          polls += 1
          if (polls < 2) return json({ requestId: 'req-1', status: 'InProgress' })
          return json({
            requestId: 'req-1',
            status: 'Succeed',
            results: { videos: [{ url: 'https://cdn.test/clip.mp4' }] }
          })
        }
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([4, 5]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      duration: 5,
      resolution: '768p',
      aspectRatio: '16:9'
    })
    expect(result.task.status).toBe('completed')
    expect(result.task.lastKnownStatus).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/video/submit'))
    expect(JSON.parse(submit!.body!)).toEqual({
      model: 'sora-2',
      prompt: request.prompt,
      duration: 5,
      resolution: '768p',
      ratio: '16:9'
    })

    const status = calls.filter((call) => call.url.endsWith('/video/status'))
    expect(status).toHaveLength(2)
    expect(status[0]!.method).toBe('POST')
    expect(JSON.parse(status[0]!.body!)).toEqual({ requestId: 'req-1' })
  })

  it('tests a video model with one read-only status read, never a create POST', async () => {
    const { service, calls } = await harness({
      respond: () => json({ error: { code: 'task_not_found' } })
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      rejection: 'rejected',
      httpStatus: 200,
      endpoint: 'https://relay.test/v1/videos/pi-harness-connection-probe'
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe('GET')
  })

  it('submits and polls the MiniMax v2 video API with a multimodal content array', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'minimax' },
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/video_generation'))
          return json({ task_id: '424010985738629' })
        if (method === 'GET' && url.endsWith('/query/video_generation/424010985738629'))
          return json({
            task: {
              id: '424010985738629',
              status: 'succeeded',
              content: { url: 'https://cdn.test/clip.mp4' }
            }
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([7]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' },
      duration: 5,
      resolution: '2K'
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/video_generation'))
    expect(JSON.parse(submit!.body!)).toEqual({
      model: 'sora-2',
      content: [
        { type: 'text', text: request.prompt },
        {
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,AAAA' },
          role: 'first_frame'
        }
      ],
      resolution: '2K',
      duration: 5,
      ratio: 'adaptive'
    })
  })

  it('fills the MiniMax fields the API requires when the model declares none', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'minimax' },
      respond: (url, method) => {
        if (method === 'POST') return json({ task_id: '1' })
        return json({ task: { id: '1', status: 'running' } })
      },
      waitTimeoutMs: 5
    })

    await service.generate(request)
    const submit = calls.find((call) => call.url.endsWith('/video_generation'))
    expect(JSON.parse(submit!.body!)).toEqual({
      model: 'sora-2',
      content: [{ type: 'text', text: request.prompt }],
      resolution: '768P',
      duration: 6,
      ratio: '16:9'
    })
  })

  it('reads a SiliconFlow failed status as a reachable task endpoint', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'siliconflow' },
      respond: () =>
        json({
          requestId: 'pi-harness-connection-probe',
          status: 'Failed',
          reason: 'requestId not found'
        })
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      rejection: 'rejected',
      httpStatus: 200,
      endpoint: 'https://relay.test/v1/video/status'
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe('POST')
  })

  it.each([401, 403, 404])('counts HTTP %s as a reachable task endpoint', async (status) => {
    const { service, calls } = await harness({ respond: () => new Response('', { status }) })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject(
      { rejection: 'rejected', httpStatus: status }
    )
    expect(calls).toHaveLength(1)
  })

  it.each([
    [200, { id: 'video_1', status: 'queued' }, undefined],
    [200, 'not json', undefined],
    [500, { error: { code: 'boom' } }, undefined],
    [404, {}, { apiKey: null }]
  ] as const)('never claims success from an unusable answer: %s', async (status, body, options) => {
    const { service } = await harness({
      ...options,
      respond: () =>
        new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      rejection: 'unreadable'
    })
  })

  it('derives the probed endpoint from the model protocol, not the chat endpoint', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'dashscope', parameterFormat: 'standard' },
      respond: () => new Response('', { status: 404 })
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      endpoint: 'https://relay.test/v1/tasks/pi-harness-connection-probe'
    })
    expect(calls[0]?.url).toBe('https://relay.test/v1/tasks/pi-harness-connection-probe')
  })

  it('refuses to probe an incomplete custom-json mapping', async () => {
    const { service, calls } = await harness({ media: { protocol: 'custom-json' } })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).rejects.toThrow(
      /custom-json/
    )
    expect(calls).toHaveLength(0)
  })

  it('saves a project-scoped video into that project folder', async () => {
    const project = await tempDir('pi-video-project-')
    const { service, workspaceDir } = await harness({
      projects: [project],
      respond: (url, method) => {
        if (method === 'POST') return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([5, 5]))
        return new Response('nope', { status: 404 })
      }
    })
    const result = await service.generate({ ...request, target: { scope: 'project', projectRoot: project } })
    expect(result.task.status).toBe('completed')
    expect(result.task.savedTo).toContain(path.join('generate', 'video'))
    expect(result.task.savedTo!.startsWith(project)).toBe(true)
    expect(result.task.savedTo!.startsWith(workspaceDir)).toBe(false)
  })

  it('refuses the app profile as a media project', async () => {
    const appRoot = await tempDir('pi-video-app-')
    const { service } = await harness({
      appRoot,
      projects: [appRoot],
      respond: (url, method) => {
        if (method === 'POST') return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([7]))
        return new Response('nope', { status: 404 })
      }
    })
    const result = await service.generate({
      ...request,
      target: { scope: 'project', projectRoot: appRoot }
    })
    expect(result.task.status).not.toBe('completed')
    expect(result.task.savedTo).toBeNull()
    expect(result.task.error ?? '').toContain('cannot be used as a media project')
  })

  it('refuses a project folder the app does not know', async () => {
    const stranger = await tempDir('pi-video-stranger-')
    const { service, calls } = await harness({
      projects: [],
      respond: () => new Response('unavailable', { status: 503 })
    })
    const result = await service.generate({
      ...request,
      resubmit: true,
      target: { scope: 'project', projectRoot: stranger }
    })
    // The paid call already happened; only the download/save may fail.
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(result.task.status).not.toBe('completed')
    expect(result.task.savedTo).toBeNull()
  })
})
