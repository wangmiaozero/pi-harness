import { afterEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VideoService, sanitizeError } from './video-service'
import { VideoTaskStore } from './video-task-store'
import { mergeVideoModelConfig } from '@shared/video/model-config'
import type { VideoModelConfig } from '@shared/video/types'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)))
  dirs.push(dir)
  return dir
}

interface HarnessOptions {
  respond?: (
    url: string,
    method: string,
    init?: RequestInit
  ) => Response | Promise<Response>
  capabilities?: { t2v: boolean; i2v: boolean }
  waitTimeoutMs?: number
  media?: Record<string, unknown>
  /** models.json `video` block; when set it wins over the legacy media fixture. */
  video?: VideoModelConfig
  apiKey?: string | null
  /** Project folders the app knows about; only these may receive media. */
  projects?: string[]
  /** App profile folder a plain session writes into. */
  appRoot?: string
  /** Model id registered in metadata; defaults to the sora-2 fixture. */
  modelId?: string
}

async function harness(options: HarnessOptions = {}) {
  // The project Home has open; a session save must never land inside it.
  const workspaceDir = await tempDir('pi-video-ws-')
  const appRoot = options.appRoot ?? (await tempDir('pi-video-app-'))
  const taskDir = await tempDir('pi-video-store-')
  const calls: Array<{
    url: string
    method: string
    body?: string
    form?: FormData
    headers?: Record<string, string>
  }> = []
  const store = new VideoTaskStore(taskDir)
  await store.init()

  const legacy = {
    media: options.media ?? { protocol: 'openai-videos' as const },
    t2v: (options.capabilities ?? { t2v: true, i2v: false }).t2v,
    i2v: (options.capabilities ?? { t2v: true, i2v: false }).i2v
  }

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    calls.push({
      url,
      method,
      body: typeof init?.body === 'string' ? init.body : undefined,
      form: init?.body instanceof FormData ? init.body : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>
    })
    if (options.respond) return options.respond(url, method, init)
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
        options.apiKey === undefined ? 'test-key' : options.apiKey,
      readVideoModelConfig: async () =>
        mergeVideoModelConfig(options.video, legacy)
    },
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

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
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
    expect(result.resolved.protocol).toBe('openai-videos')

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

  it('keeps the network cause of a failed create request', async () => {
    const { service, calls } = await harness({
      respond: () => {
        const failure = new TypeError('fetch failed')
        Object.assign(failure, {
          cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
        })
        throw failure
      }
    })
    const result = await service.generate(request)
    expect(result.task.error).toContain('fetch failed')
    expect(result.task.error).toContain('ECONNRESET')
    expect(result.task.error).toContain('read ECONNRESET')
    expect(result.task.status).toBe('submission_unknown')
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('refuses to re-query a task that never got an upstream id', async () => {
    const { service, calls } = await harness({
      respond: () => new Response('upstream exploded', { status: 502 })
    })
    const result = await service.generate(request)
    expect(result.task.taskId).toBeNull()
    const before = calls.length

    await expect(service.query(result.task.operationId)).rejects.toThrow(/usage log/)
    expect(calls).toHaveLength(before)
  })

  it('gives the create call the model media timeout instead of a fixed 120s', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'openai-videos', timeoutMs: 2_000 },
      respond: (_url, _method, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('This operation was aborted'))
          )
        })
    })

    const started = Date.now()
    const result = await service.generate(request)
    // The create POST is never retried and the record says so.
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_900)
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(result.task.status).toBe('submission_unknown')
    expect(result.task.error).toContain('This operation was aborted')
    expect(result.task.nextAction).toBe('check_usage_logs')
  })

  it('refuses an over-long prompt before paying for the task', async () => {
    const { service, calls } = await harness({
      respond: () => json({ id: 'never', status: 'queued' })
    })

    await expect(service.generate({ ...request, prompt: 'x'.repeat(2_501) })).rejects.toThrow(
      /accepts at most 2500/
    )
    expect(calls).toHaveLength(0)
  })

  it('accepts a prompt at the default limit and honours a model override', async () => {
    const { service, calls } = await harness({
      waitTimeoutMs: 5,
      respond: (url, method) =>
        method === 'POST'
          ? json({ id: 'video_1', status: 'queued' })
          : json({ id: 'video_1', status: 'running' })
    })

    await service.generate({ ...request, prompt: 'x'.repeat(2_500) })
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)

    const wide = await harness({
      media: { protocol: 'openai-videos', maxPromptLength: 4_000 },
      waitTimeoutMs: 5,
      respond: (url, method) =>
        method === 'POST'
          ? json({ id: 'video_2', status: 'queued' })
          : json({ id: 'video_2', status: 'running' })
    })
    await wide.service.generate({ ...request, prompt: 'y'.repeat(3_200) })
    expect(wide.calls.filter((call) => call.method === 'POST')).toHaveLength(1)
  })

  it('puts an upstream rejection in the error line, not twice in the turn', async () => {
    const { service } = await harness({
      respond: (_url, method) =>
        method === 'POST'
          ? json({ id: 'video_bad', status: 'queued' })
          : json({
              id: 'video_bad',
              status: 'failed',
              error: { message: 'prompt: size must be between 0 and 2500' }
            })
    })

    const result = await service.generate(request)
    expect(result.task.status).toBe('failed')
    expect(result.task.failedStage).toBe('poll')
    expect(result.task.error).toContain('prompt: size must be between 0 and 2500')
    expect(result.task.message).toBe('The upstream service reported a failure')
    expect(result.task.message).not.toBe(result.task.error)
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

  it('forwards DashScope parameters without a request-format gate', async () => {
    const { service, calls } = await harness({
      capabilities: { t2v: true, i2v: false },
      media: { protocol: 'dashscope' },
      respond: (url, method) => {
        if (method === 'POST') return json({ output: { task_id: 't1', task_status: 'PENDING' } })
        return json({ output: { task_status: 'RUNNING' } })
      },
      waitTimeoutMs: 5
    })
    await service.generate({ ...request, generateAudio: true, resolution: '720p', seed: 7 })
    const submit = calls.find((call) => call.url.endsWith('/video-synthesis'))
    expect(JSON.parse(submit!.body!).parameters).toEqual({
      resolution: '720p',
      audio: true,
      seed: 7
    })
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

  it('names a protocol this build no longer ships instead of guessing one', async () => {
    const { service, calls } = await harness({
      // A model configured by a build that still offered a retired video
      // protocol must not silently POST to an endpoint it never used.
      media: { protocol: 'pika-legacy' }
    })
    await expect(service.generate(request)).rejects.toThrow(
      /"pika-legacy" video protocol, which this build no longer provides/
    )
    expect(calls).toHaveLength(0)
  })

  it('uploads the Sora 2 reference frame as a multipart input_reference part', async () => {
    const { service, calls } = await harness({
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/videos'))
          return json({ id: 'video_1', status: 'queued' })
        if (url.endsWith('/videos/video_1'))
          return json({ id: 'video_1', status: 'completed', url: 'https://cdn.test/clip.mp4' })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([3]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' },
      duration: 8
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/videos'))!
    // `/v1/videos` takes input_reference as an uploaded file, so the body must
    // be multipart and the boundary-carrying Content-Type must not be frozen.
    expect(submit.body).toBeUndefined()
    expect(submit.form).toBeInstanceOf(FormData)
    const form = submit.form!
    expect(form.get('model')).toBe('sora-2')
    expect(form.get('prompt')).toBe(request.prompt)
    expect(form.get('seconds')).toBe('8')
    expect(form.get('input_reference')).toBeInstanceOf(Blob)
    expect((form.get('input_reference') as File).name).toBe('reference.png')
    expect((form.get('input_reference') as File).type).toBe('image/png')
  })

  it('sends the reference frame as a JSON input_reference when the model says so', async () => {
    const { service, calls } = await harness({
      capabilities: { t2v: true, i2v: true },
      media: { protocol: 'openai-videos', openaiReference: 'json' },
      waitTimeoutMs: 5
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' },
      duration: 8
    })
    expect(result.task.status).not.toBe('submission_unknown')

    const submit = calls.find((call) => call.method === 'POST' && call.url.endsWith('/videos'))!
    // A relay that proxies a vendor model behind `/v1/videos` often rejects the
    // multipart file part, so the body stays JSON and carries the data URL.
    expect(submit.form).toBeUndefined()
    expect(JSON.parse(submit.body!)).toMatchObject({
      model: 'sora-2',
      prompt: request.prompt,
      seconds: '8',
      input_reference: 'data:image/png;base64,AAAA'
    })
    expect(result.task.submit).toEqual({
      form: 'json',
      fields: ['model', 'prompt', 'seconds', 'input_reference']
    })
  })

  it('records the create request field names without the image or prompt bytes', async () => {
    const { service, store } = await harness({
      capabilities: { t2v: true, i2v: true },
      waitTimeoutMs: 5
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAB', fileName: 'frame.png' }
    })
    expect(result.task.submit).toEqual({ form: 'multipart', fields: ['model', 'prompt', 'input_reference'] })

    // The record is on disk: it may name the fields but must never hold the
    // prompt or the base64 image.
    const persisted = JSON.stringify(await store.get(result.task.operationId))
    expect(persisted).toContain('input_reference')
    expect(persisted).not.toContain('AAAB')
    expect(persisted).not.toContain(request.prompt)
  })

  it('records the field names of a rejected create request too', async () => {
    const { service } = await harness({
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) =>
        method === 'POST' && url.endsWith('/videos')
          ? new Response(JSON.stringify({ error: { message: 'unsupported field input_reference' } }), {
              status: 400,
              headers: { 'content-type': 'application/json' }
            })
          : new Response('nope', { status: 404 }),
      waitTimeoutMs: 5
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAB', fileName: 'frame.png' }
    })
    expect(result.task.status).toBe('submission_unknown')
    expect(result.task.submit?.fields).toContain('input_reference')
  })

  it('sends a DashScope wan3 image as input.media first_frame', async () => {
    const { service, calls } = await harness({
      modelId: 'wan3.0-i2v',
      capabilities: { t2v: true, i2v: true },
      media: { protocol: 'dashscope' },
      respond: (url, method) => {
        if (
          method === 'POST' &&
          url.endsWith('/services/aigc/video-generation/video-synthesis')
        )
          return json({ output: { task_id: 't1', task_status: 'PENDING' } })
        if (url.endsWith('/tasks/t1'))
          return json({
            output: {
              task_status: 'SUCCEEDED',
              video_url: 'https://cdn.test/clip.mp4'
            }
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([5]))
        return new Response('nope', { status: 404 })
      }
    })

    await service.generate({
      ...request,
      modelId: 'wan3.0-i2v',
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })

    const submit = calls.find((call) => call.url.endsWith('/video-synthesis'))
    expect(JSON.parse(submit!.body!)).toMatchObject({
      model: 'wan3.0-i2v',
      input: {
        prompt: request.prompt,
        media: [{ type: 'first_frame', url: 'data:image/png;base64,AAAA' }]
      }
    })
    expect(JSON.parse(submit!.body!).input).not.toHaveProperty('img_url')
  })

  // The gateway's own video API nests the task under `data` on a status read,
  // so one mapping has to serve both the flat submit answer and the envelope.
  it('drives the New API gateway video API through one custom-json mapping', async () => {
    const { service, calls } = await harness({
      media: {
        protocol: 'custom-json',
        customJson: {
          createPath: '/video/generations',
          queryPath: '/video/generations/{taskId}',
          auth: 'bearer',
          fields: {
            model: 'model',
            prompt: 'prompt',
            duration: 'duration',
            sourceImage: 'image'
          },
          response: {
            taskId: 'task_id',
            status: 'data.status',
            progress: 'data.progress',
            resultUrl: 'data.result_url',
            error: 'data.fail_reason'
          },
          states: { completed: ['SUCCESS'], failed: ['FAILURE'] }
        }
      },
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/video/generations'))
          return json({ id: 'abcd1234', task_id: 'abcd1234', status: 'queued' })
        if (url.endsWith('/video/generations/abcd1234'))
          return json({
            code: 'success',
            data: {
              task_id: 'abcd1234',
              status: 'SUCCESS',
              progress: '100%',
              result_url: 'https://cdn.test/clip.mp4',
              fail_reason: ''
            }
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([9]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      duration: 5,
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.method === 'POST')
    expect(JSON.parse(submit!.body!)).toEqual({
      model: 'sora-2',
      prompt: request.prompt,
      duration: 5,
      image: 'data:image/png;base64,AAAA'
    })
  })

  // A relay can hand back only the task and serve the bytes from its own
  // endpoint; that endpoint needs the credential, so it cannot be a plain URL.
  it('downloads a custom-json artifact from contentPath when the status carries no URL', async () => {
    const { service, calls } = await harness({
      media: {
        protocol: 'custom-json',
        customJson: {
          createPath: '/video-generations',
          queryPath: '/video-tasks/{taskId}',
          contentPath: '/video-tasks/{taskId}/file',
          auth: 'bearer',
          fields: {
            model: 'model',
            prompt: 'prompt',
            duration: 'duration',
            aspectRatio: 'aspect_ratio',
            resolution: 'resolution',
            sourceImage: 'image.url'
          },
          response: { taskId: 'request_id', status: 'status' },
          states: { completed: ['done'], failed: ['failed'], cancelled: ['expired'] }
        }
      },
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) => {
        if (method === 'POST') return json({ request_id: 'rq-1' })
        if (url.endsWith('/video-tasks/rq-1/file')) return new Response(new Uint8Array([4, 5]))
        if (url.endsWith('/video-tasks/rq-1')) return json({ status: 'done' })
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      duration: 8,
      aspectRatio: '16:9',
      resolution: '720p',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.method === 'POST')
    expect(JSON.parse(submit!.body!)).toEqual({
      model: 'sora-2',
      prompt: request.prompt,
      duration: 8,
      aspect_ratio: '16:9',
      resolution: '720p',
      image: { url: 'data:image/png;base64,AAAA' }
    })

    const download = calls.find((call) => call.url.endsWith('/file'))
    expect(download).toBeDefined()
    expect(download!.headers).toMatchObject({ Authorization: 'Bearer test-key' })
  })

  it('keeps the legacy wan2 input.img_url shape for older DashScope image models', async () => {
    const { service, calls } = await harness({
      modelId: 'wanx2.1-i2v-turbo',
      capabilities: { t2v: true, i2v: true },
      media: { protocol: 'dashscope' },
      respond: (url, method) => {
        if (method === 'POST') return json({ output: { task_id: 't1', task_status: 'PENDING' } })
        return json({ output: { task_status: 'RUNNING' } })
      },
      waitTimeoutMs: 5
    })

    await service.generate({
      ...request,
      modelId: 'wanx2.1-i2v-turbo',
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })

    const submit = calls.find((call) => call.url.endsWith('/video-synthesis'))
    expect(JSON.parse(submit!.body!).input).toMatchObject({
      img_url: 'data:image/png;base64,AAAA'
    })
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

  it.each([401, 403, 404])('counts HTTP %s as a reachable task endpoint', async (status) => {
    const { service, calls } = await harness({ respond: () => new Response('', { status }) })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject(
      { rejection: 'rejected', httpStatus: status }
    )
    expect(calls).toHaveLength(1)
  })

  // A gateway on New API answers a missing task with 400, not 404, and only the
  // body code proves the credential was accepted.
  it('counts a 400 task_not_exist body as a reachable task endpoint', async () => {
    const { service } = await harness({
      respond: () => json({ code: 'task_not_exist', message: 'task not exist' }, 400)
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject(
      { rejection: 'rejected', httpStatus: 400 }
    )
  })

  it.each([
    [400, { code: 'invalid_request', message: 'model is required' }],
    [422, { code: 'task_not_exist' }],
    [400, 'not json']
  ] as const)('does not treat a %s answer without the task_not_exist code as reachable', async (status, body) => {
    const { service } = await harness({
      // Only New API's exact 400 is recognised; a 422 never is.
      respond: () =>
        new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      rejection: 'unreadable'
    })
  })

  it('keeps a 400 unreadable for protocols that do not report a missing task that way', async () => {
    const { service } = await harness({
      media: { protocol: 'dashscope' },
      respond: () => json({ output: { task_status: 'FAILED', code: 'task_not_exist' } }, 400)
    })
    await expect(service.test({ providerKey: 'relay', modelId: 'sora-2' })).resolves.toMatchObject({
      rejection: 'unreadable'
    })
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
      media: { protocol: 'dashscope' },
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

  it('submits Vidu with the Token scheme and reads its creation list', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'vidu' },
      capabilities: { t2v: true, i2v: true },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/ent/v2/img2video'))
          return json({ task_id: 'v1', state: 'created' })
        if (url.endsWith('/ent/v2/tasks/v1/creations'))
          return json({ state: 'success', creations: [{ url: 'https://cdn.test/clip.mp4' }] })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([6]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' },
      duration: 5,
      resolution: '1080p'
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/img2video'))!
    expect(submit.headers?.Authorization).toBe('Token test-key')
    expect(JSON.parse(submit.body!)).toEqual({
      model: 'sora-2',
      prompt: request.prompt,
      duration: '5',
      resolution: '1080p',
      images: ['data:image/png;base64,AAAA']
    })
    expect(calls.find((call) => call.url.endsWith('/creations'))?.headers?.Authorization).toBe(
      'Token test-key'
    )
  })

  it('submits Runway with its pinned version header and reads output[0]', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'runway' },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/text_to_video')) return json({ id: 'r1' })
        if (url.endsWith('/tasks/r1'))
          return json({ status: 'SUCCEEDED', output: ['https://cdn.test/clip.mp4'] })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([8]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({ ...request, aspectRatio: '9:16', duration: 10 })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/text_to_video'))!
    expect(submit.headers?.['X-Runway-Version']).toBe('2024-11-06')
    expect(JSON.parse(submit.body!)).toEqual({
      model: 'sora-2',
      promptText: request.prompt,
      ratio: '720:1280',
      duration: 10
    })
  })

  it('reads a SiliconFlow task with a POST status body', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'siliconflow' },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/video/submit')) return json({ requestId: 'sf1' })
        if (method === 'POST' && url.endsWith('/video/status'))
          return json({
            status: 'Succeed',
            results: { videos: [{ url: 'https://cdn.test/clip.mp4' }] }
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([3]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({ ...request, size: '1280x720' })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/video/submit'))!
    expect(JSON.parse(submit.body!)).toMatchObject({ model: 'sora-2', image_size: '1280x720' })
    const status = calls.find((call) => call.url.endsWith('/video/status'))!
    expect(status.method).toBe('POST')
    expect(JSON.parse(status.body!)).toEqual({ requestId: 'sf1' })
  })

  it('downloads the Stability result body with credentials', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'stability' },
      capabilities: { t2v: false, i2v: true },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/image-to-video')) return json({ id: 'st1' })
        if (url.endsWith('/image-to-video/result/st1')) return new Response(new Uint8Array([4, 2]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({
      ...request,
      mode: 'i2v',
      sourceImage: { mimeType: 'image/png', base64: 'AAAA', fileName: 'frame.png' }
    })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/image-to-video'))!
    // The frame is a file part, so the runtime owns the multipart boundary.
    expect(submit.form?.get('image')).toBeInstanceOf(Blob)
    expect(submit.headers?.['Content-Type']).toBeUndefined()

    const download = calls.filter((call) => call.url.endsWith('/result/st1')).at(-1)!
    expect(download.headers?.Authorization).toBe('Bearer test-key')
    const saved = await fs.readFile(result.task.savedTo!, null)
    expect([...saved]).toEqual([4, 2])
  })

  it('keeps Luma dreaming as running and writes the 5s duration string', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'luma' },
      waitTimeoutMs: 5,
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/generations'))
          return json({ id: 'l1', state: 'dreaming' })
        return json({ id: 'l1', state: 'dreaming' })
      }
    })

    const result = await service.generate({ ...request, duration: 5 })
    expect(result.task.status).toBe('pending')
    expect(result.task.lastKnownStatus).toBe('running')

    const submit = calls.find((call) => call.method === 'POST')!
    expect(JSON.parse(submit.body!).duration).toBe('5s')
  })

  it('reads Zhipu CogVideoX results from video_result', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'zhipu' },
      respond: (url, method) => {
        if (method === 'POST' && url.endsWith('/video/generations'))
          return json({ id: 'z1', task_status: 'PROCESSING' })
        if (url.endsWith('/async-result/z1'))
          return json({
            task_status: 'SUCCESS',
            video_result: [{ url: 'https://cdn.test/clip.mp4' }]
          })
        if (url === 'https://cdn.test/clip.mp4') return new Response(new Uint8Array([1, 1]))
        return new Response('nope', { status: 404 })
      }
    })

    const result = await service.generate({ ...request, size: '1280x720', generateAudio: true })
    expect(result.task.status).toBe('completed')

    const submit = calls.find((call) => call.url.endsWith('/video/generations'))!
    expect(JSON.parse(submit.body!)).toEqual({
      model: 'sora-2',
      prompt: request.prompt,
      with_audio: true,
      size: '1280x720'
    })
  })

  it('folds a pixel size into --rs rather than --ratio for volcengine', async () => {
    const { service, calls } = await harness({
      media: { protocol: 'volcengine' },
      waitTimeoutMs: 5,
      respond: (url, method) => {
        if (method === 'POST') return json({ id: 'c1', status: 'queued' })
        return json({ status: 'running' })
      }
    })

    await service.generate({ ...request, size: '1280x720' })
    const submit = calls.find((call) => call.method === 'POST')!
    const text = JSON.parse(submit.body!).content[0].text as string
    expect(text).toContain('--rs 1280x720')
    expect(text).not.toContain('--ratio')
  })
})

describe('sanitizeError', () => {
  it('keeps the cause code and message behind a bare fetch failure', () => {
    const failure = new TypeError('fetch failed')
    Object.assign(failure, {
      cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:7890'), {
        code: 'ECONNREFUSED'
      })
    })

    // The message already carries the code, so it is not prefixed twice.
    expect(sanitizeError(failure)).toBe(
      'fetch failed <- connect ECONNREFUSED 127.0.0.1:7890'
    )
  })

  it('prefixes a cause code the message does not spell out', () => {
    const failure = new TypeError('fetch failed')
    Object.assign(failure, {
      cause: Object.assign(new Error('Connect Timeout Error'), {
        code: 'UND_ERR_CONNECT_TIMEOUT'
      })
    })

    expect(sanitizeError(failure)).toBe(
      'fetch failed <- UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error'
    )
  })

  it('still redacts credentials found in the cause chain', () => {
    const failure = new Error('fetch failed')
    Object.assign(failure, {
      cause: new Error('proxy rejected Authorization: Bearer abcdef0123456789')
    })

    expect(sanitizeError(failure)).toBe(
      'fetch failed <- proxy rejected Authorization: Bearer [redacted]'
    )
  })

  it('keeps plain strings and objects readable', () => {
    expect(sanitizeError('HTTP 502: boom')).toBe('HTTP 502: boom')
    expect(sanitizeError({ error: { code: 'task_not_found' } })).toBe(
      '{"error":{"code":"task_not_found"}}'
    )
  })

  it('stops walking a deep cause chain and stays under the cap', () => {
    let node: Error = new Error('depth-five')
    for (const name of ['four', 'three', 'two', 'one']) {
      const outer: Error = new Error(`depth-${name}`)
      Object.assign(outer, { cause: node })
      node = outer
    }

    const text = sanitizeError(node)
    expect(text).toContain('depth-four')
    expect(text).not.toContain('depth-five')
    expect(sanitizeError(new Error('x'.repeat(2_000)))).toHaveLength(800)
  })
})
