/**
 * Video protocol adapters.
 *
 * Every adapter is a pure translation between the router's normalized
 * parameters and one async task API family: build the create request, read the
 * task id, build the status request, and normalize the status payload.
 *
 * Nothing in here retries. Retrying a create POST may charge the user twice, so
 * the router submits at most once per fingerprint (see video-service.ts).
 */

import type {
  VideoCustomJsonConfig,
  VideoParameterFormat,
  VideoParameterName,
  VideoParameterValue,
  VideoProtocolId,
  VideoUpstreamStatus
} from '@shared/video/types'

export interface VideoRoute {
  protocol: VideoProtocolId
  parameterFormat: VideoParameterFormat
  /** API version root, no trailing slash. */
  baseUrl: string
  modelId: string
  apiKey: string | null
  /** Provider headers (fixed, user-visible). */
  headers: Record<string, string>
  authHeader: boolean
  /** The provider is meant to run without a credential (local endpoints). */
  localNoAuth?: boolean
  customJson?: VideoCustomJsonConfig
}

export interface VideoSubmitInput {
  prompt: string
  parameters: Partial<Record<VideoParameterName, VideoParameterValue>>
  /** `data:<mime>;base64,...` for image-to-video. */
  sourceImageDataUrl?: string
}

export interface VideoRequestPlan {
  url: string
  method: 'POST' | 'GET'
  headers: Record<string, string>
  body?: string
}

export interface VideoSubmitOutcome {
  taskId: string | null
  status: VideoUpstreamStatus
}

export interface VideoQueryOutcome {
  status: VideoUpstreamStatus
  progress: number | null
  resultUrl: string | null
  /** The result URL is a vendor endpoint that must be fetched with credentials. */
  resultRequiresAuth: boolean
  error: string | null
}

const CREATED: VideoUpstreamStatus = 'queued'

function authHeaders(route: VideoRoute): Record<string, string> {
  const headers: Record<string, string> = { ...route.headers }
  if (route.apiKey && route.authHeader && !hasHeader(headers, 'authorization')) {
    headers.Authorization = `Bearer ${route.apiKey}`
  }
  return headers
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name)
}

function jsonHeaders(route: VideoRoute): Record<string, string> {
  const headers = authHeaders(route)
  if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = 'application/json'
  if (!hasHeader(headers, 'accept')) headers.Accept = 'application/json'
  return headers
}

function root(route: VideoRoute, path: string): string {
  return `${route.baseUrl.replace(/\/+$/, '')}${path}`
}

/** JSON path reader (`output.task_id`, `data.0.url`). */
export function readPath(payload: unknown, path: string | undefined): unknown {
  if (!path) return undefined
  let cursor: unknown = payload
  for (const segment of path.split('.')) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    if (Array.isArray(cursor)) {
      const index = Number(segment)
      if (!Number.isInteger(index)) return undefined
      cursor = cursor[index]
    } else {
      cursor = (cursor as Record<string, unknown>)[segment]
    }
  }
  return cursor
}

/** JSON path writer used by the declarative protocol. */
export function writePath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split('.')
  let cursor: Record<string, unknown> = target
  for (const segment of segments.slice(0, -1)) {
    const next = cursor[segment]
    if (!next || typeof next !== 'object' || Array.isArray(next)) cursor[segment] = {}
    cursor = cursor[segment] as Record<string, unknown>
  }
  cursor[segments[segments.length - 1]!] = value
}

/**
 * SiliconFlow reports `Queued` / `InProgress` / `Succeed` / `Failed`. Matching is
 * case-insensitive, so only the spellings the generic table lacks are listed.
 */
const SILICONFLOW_STATES: NonNullable<VideoCustomJsonConfig['states']> = {
  running: ['inprogress'],
  completed: ['succeed']
}

/** MiniMax H3 requires all three; these are the cheapest values every H3 model accepts. */
const MINIMAX_DEFAULT_RESOLUTION = '768P'
const MINIMAX_DEFAULT_DURATION = 6
const MINIMAX_DEFAULT_RATIO = '16:9'

const GENERIC_STATES: Record<Exclude<VideoUpstreamStatus, 'unknown'>, readonly string[]> = {
  queued: ['queued', 'pending', 'submitted', 'created'],
  running: ['running', 'in_progress', 'processing', 'in-progress', 'generating'],
  completed: ['completed', 'succeeded', 'success', 'done', 'finished'],
  failed: ['failed', 'failure', 'error', 'rejected'],
  cancelled: ['cancelled', 'canceled', 'cancelled_by_user']
}

export function normalizeVideoStatus(
  raw: unknown,
  states?: VideoCustomJsonConfig['states']
): VideoUpstreamStatus {
  if (typeof raw !== 'string') return 'unknown'
  const value = raw.trim().toLowerCase()
  if (!value) return 'unknown'
  const merged = {
    ...GENERIC_STATES,
    ...Object.fromEntries(
      Object.entries(states ?? {}).map(([state, values]) => [
        state,
        (values ?? []).map((entry) => entry.toLowerCase())
      ])
    )
  } as Record<Exclude<VideoUpstreamStatus, 'unknown'>, readonly string[]>
  for (const state of Object.keys(merged) as Array<Exclude<VideoUpstreamStatus, 'unknown'>>) {
    if (merged[state].includes(value)) return state
  }
  return 'unknown'
}

function progressOf(raw: unknown): number | null {
  const value = typeof raw === 'string' ? Number(raw.replace(/%$/, '')) : raw
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < 0 || value > 100) return null
  return Math.round(value)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Result URLs must be http(s) and must not embed credentials. */
export function safeResultUrl(value: unknown): string | null {
  const raw = asString(value)
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  return url.toString()
}

function sizeForOpenAi(
  parameters: Partial<Record<VideoParameterName, VideoParameterValue>>
): string | undefined {
  const size = parameters.size
  if (typeof size === 'string' && /^\d{2,5}x\d{2,5}$/.test(size)) return size
  const resolution = parameters.resolution
  const ratio = parameters.aspectRatio
  const table: Record<string, Record<string, string>> = {
    '720p': { '16:9': '1280x720', '9:16': '720x1280', '1:1': '720x720' },
    '1080p': { '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1080x1080' }
  }
  if (typeof resolution === 'string' && typeof ratio === 'string')
    return table[resolution.toLowerCase()]?.[ratio]
  if (typeof ratio === 'string' && table['1080p']![ratio]) return table['1080p']![ratio]
  return undefined
}

function customAuthApply(route: VideoRoute, plan: VideoRequestPlan): VideoRequestPlan {
  const config = route.customJson
  if (!config || !route.apiKey) return plan
  const mode = config.auth ?? 'bearer'
  if (mode === 'query') {
    const url = new URL(plan.url)
    url.searchParams.set(config.authName ?? 'key', route.apiKey)
    return { ...plan, url: url.toString() }
  }
  const headers = { ...plan.headers }
  if (mode === 'bearer') {
    if (!hasHeader(headers, 'authorization')) headers.Authorization = `Bearer ${route.apiKey}`
  } else {
    headers[config.authName ?? 'x-api-key'] = route.apiKey
  }
  return { ...plan, headers }
}

function customValueFor(name: VideoParameterName, value: VideoParameterValue): unknown {
  return value
}

/** Build the create request for one protocol. */
export function buildVideoSubmit(route: VideoRoute, input: VideoSubmitInput): VideoRequestPlan {
  const p = input.parameters
  const headers = jsonHeaders(route)

  switch (route.protocol) {
    case 'openai-videos': {
      const size = sizeForOpenAi(p)
      const body: Record<string, unknown> = {
        model: route.modelId,
        prompt: input.prompt
      }
      if (typeof p.duration === 'number') body.seconds = String(p.duration)
      if (size) body.size = size
      if (typeof p.seed === 'number') body.seed = p.seed
      if (input.sourceImageDataUrl) body.input_reference = input.sourceImageDataUrl
      return { url: root(route, '/videos'), method: 'POST', headers, body: JSON.stringify(body) }
    }

    case 'dashscope': {
      const parameters: Record<string, unknown> = {}
      if (route.parameterFormat === 'wan') {
        if (p.size !== undefined) parameters.size = p.size
        if (p.duration !== undefined) parameters.duration = p.duration
      } else {
        if (p.size !== undefined) parameters.size = p.size
        if (p.resolution !== undefined) parameters.resolution = p.resolution
        if (p.aspectRatio !== undefined) parameters.ratio = p.aspectRatio
        if (p.duration !== undefined) parameters.duration = p.duration
        if (p.generateAudio !== undefined) parameters.audio = p.generateAudio
        if (p.seed !== undefined) parameters.seed = p.seed
      }
      const body = {
        model: route.modelId,
        input: {
          prompt: input.prompt,
          ...(input.sourceImageDataUrl ? { img_url: input.sourceImageDataUrl } : {})
        },
        parameters
      }
      const submitHeaders = { ...headers, 'X-DashScope-Async': 'enable' }
      return {
        url: root(route, '/services/aigc/video-generation/video-synthesis'),
        method: 'POST',
        headers: submitHeaders,
        body: JSON.stringify(body)
      }
    }

    case 'volcengine': {
      const flags: string[] = []
      const ratio = typeof p.aspectRatio === 'string' ? p.aspectRatio : undefined
      const resolution =
        typeof p.resolution === 'string'
          ? p.resolution
          : typeof p.size === 'string' && /^\d{3,4}p$/i.test(p.size)
            ? p.size
            : undefined
      const dimensionSize =
        typeof p.size === 'string' && /^\d{2,5}x\d{2,5}$/.test(p.size) ? p.size : undefined
      if (route.parameterFormat === 'seedance') {
        if (ratio) flags.push(`--ratio ${ratio}`)
        if (resolution) flags.push(`--resolution ${resolution.toLowerCase()}`)
        if (dimensionSize) flags.push(`--rs ${dimensionSize}`)
      } else {
        if (ratio || dimensionSize) flags.push(`--ratio ${ratio ?? dimensionSize}`)
        if (resolution) flags.push(`--resolution ${resolution.toLowerCase()}`)
      }
      if (p.duration !== undefined) flags.push(`--dur ${p.duration}`)
      if (p.seed !== undefined) flags.push(`--seed ${p.seed}`)
      if (p.generateAudio !== undefined) flags.push(`--audio ${p.generateAudio ? 'true' : 'false'}`)
      const text = flags.length ? `${input.prompt}\n${flags.join(' ')}` : input.prompt
      const content: Array<Record<string, unknown>> = [{ type: 'text', text }]
      if (input.sourceImageDataUrl) {
        content.push({ type: 'image_url', image_url: { url: input.sourceImageDataUrl } })
      }
      return {
        url: root(route, '/contents/generations/tasks'),
        method: 'POST',
        headers,
        body: JSON.stringify({ model: route.modelId, content })
      }
    }

    case 'google': {
      const parameters: Record<string, unknown> = {}
      if (p.duration !== undefined) parameters.durationSeconds = p.duration
      if (p.aspectRatio !== undefined) parameters.aspectRatio = p.aspectRatio
      if (p.resolution !== undefined) parameters.resolution = p.resolution
      if (p.generateAudio !== undefined) parameters.generateAudio = p.generateAudio
      if (p.seed !== undefined) parameters.seed = p.seed
      if (p.size !== undefined) parameters.size = p.size
      const instance: Record<string, unknown> = { prompt: input.prompt }
      if (input.sourceImageDataUrl) {
        const match = /^data:([^;,]+);base64,(.*)$/s.exec(input.sourceImageDataUrl)
        if (match)
          instance.image = { mimeType: match[1], bytesBase64Encoded: match[2] }
      }
      const googleHeaders = { ...headers }
      if (route.apiKey && !hasHeader(googleHeaders, 'x-goog-api-key'))
        googleHeaders['x-goog-api-key'] = route.apiKey
      return {
        url: root(route, `/models/${encodeURIComponent(route.modelId)}:predictLongRunning`),
        method: 'POST',
        headers: googleHeaders,
        body: JSON.stringify({ instances: [instance], parameters })
      }
    }

    case 'siliconflow': {
      // Flat body: duration, resolution ("768p") and ratio ("16:9"). A local
      // source image travels as a data URL; this API has no audio switch.
      const body: Record<string, unknown> = { model: route.modelId, prompt: input.prompt }
      if (typeof p.duration === 'number') body.duration = p.duration
      const dimensionSize =
        typeof p.size === 'string' && /^\d{2,5}x\d{2,5}$/.test(p.size) ? p.size : undefined
      const resolution = typeof p.resolution === 'string' ? p.resolution : dimensionSize
      if (resolution) body.resolution = resolution
      const ratio =
        typeof p.aspectRatio === 'string'
          ? p.aspectRatio
          : typeof p.size === 'string' && /^\d{1,2}:\d{1,2}$/.test(p.size)
            ? p.size
            : undefined
      if (ratio) body.ratio = ratio
      if (typeof p.seed === 'number') body.seed = p.seed
      if (input.sourceImageDataUrl) body.image = input.sourceImageDataUrl
      return {
        url: root(route, '/video/submit'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'minimax': {
      // Multimodal `content` array: exactly one text item is required, and a
      // local source image joins it as a first_frame data URI. `resolution`,
      // `duration` and `ratio` are mandatory here, so the router fills them in
      // instead of leaving the vendor to reject the request.
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: input.prompt }]
      if (input.sourceImageDataUrl) {
        content.push({
          type: 'image_url',
          image_url: { url: input.sourceImageDataUrl },
          role: 'first_frame'
        })
      }
      const body: Record<string, unknown> = {
        model: route.modelId,
        content,
        resolution:
          typeof p.resolution === 'string' ? p.resolution : MINIMAX_DEFAULT_RESOLUTION,
        duration: typeof p.duration === 'number' ? p.duration : MINIMAX_DEFAULT_DURATION,
        // An image-to-video task takes its ratio from the frame; `adaptive` is
        // the only value this API honours there.
        ratio: input.sourceImageDataUrl
          ? 'adaptive'
          : typeof p.aspectRatio === 'string'
            ? p.aspectRatio
            : typeof p.size === 'string' && /^\d{1,2}:\d{1,2}$/.test(p.size)
              ? p.size
              : MINIMAX_DEFAULT_RATIO
      }
      if (typeof p.generateAudio === 'boolean') body.generate_audio = p.generateAudio
      return {
        url: root(route, '/video_generation'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'custom-json': {
      const config = route.customJson
      if (!config) throw new Error('custom-json protocol requires a mapping')
      const body: Record<string, unknown> = { ...(config.fixedBody ?? {}) }
      const fields = config.fields ?? {}
      for (const [field, path] of Object.entries(fields) as Array<
        [keyof typeof fields, string | undefined]
      >) {
        if (!path) continue
        if (field === 'model') writePath(body, path, route.modelId)
        else if (field === 'prompt') writePath(body, path, input.prompt)
        else if (field === 'sourceImage')
          writePath(body, path, input.sourceImageDataUrl ?? null)
        else {
          const name = field as VideoParameterName
          const value = p[name]
          if (value !== undefined) writePath(body, path, customValueFor(name, value))
        }
      }
      const headers = { ...jsonHeaders(route), ...(config.fixedHeaders ?? {}) }
      const plan = customAuthApply(route, {
        url: root(route, config.createPath),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      })
      return plan
    }
  }
}

/** Build the read-only status request. Never creates a task. */
/** Status of a synthetic task id, i.e. the read-back of a task that never existed. */
export type VideoProbeReadback = 'rejected' | 'unreadable'

/**
 * Build the read-only status request used by a connection test.
 *
 * The task id is one the account cannot own, so the request accepts exactly two
 * answers: "no such task" (the task API is reachable and the credential is
 * valid) or an unusable answer. Anything else is never treated as a success.
 * A create POST is deliberately not sent: submitting a task may cost money and
 * cannot be undone.
 */
export function buildVideoProbe(route: VideoRoute, taskId: string): VideoRequestPlan {
  return buildVideoQuery(route, taskId)
}

/**
 * Classify a probe answer. Never invents a success from an unknown body.
 *
 * A rejection only proves the video route when the request actually carried a
 * credential, or when the provider intentionally runs without one (a local
 * fixture). Otherwise an unauthenticated 404 says nothing about the key.
 */
export function parseVideoProbeResponse(
  route: VideoRoute,
  httpStatus: number,
  payload: unknown,
  credentialSent: boolean
): VideoProbeReadback {
  if (!credentialSent && !route.localNoAuth) return 'unreadable'
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) return 'rejected'
  // MiniMax reports an unknown task id as a client error rather than a 404.
  if (route.protocol === 'minimax' && (httpStatus === 400 || httpStatus === 422)) return 'rejected'
  if (httpStatus !== 200) return 'unreadable'
  // Some vendors answer an unknown task id with 200 and a body-level code.
  const config = route.customJson
  const code = asString(
    readPath(payload, 'error.code') ??
      readPath(payload, 'code') ??
      readPath(payload, 'status_code') ??
      (config?.response.error ? readPath(payload, config.response.error) : undefined)
  )
  if (!code) {
    // SiliconFlow answers an unknown request id with a failed status plus a
    // reason, so a body-level failure is this vendor's "no such task".
    if (
      route.protocol === 'siliconflow' &&
      normalizeVideoStatus(readPath(payload, 'status'), SILICONFLOW_STATES) === 'failed'
    )
      return 'rejected'
    return 'unreadable'
  }
  const declared = config?.states?.failed ?? []
  const rejections = [...GENERIC_STATES.failed, 'not_found', 'task_not_found', 'invalid_task_id', ...declared]
  return rejections.some((entry) => entry.toLowerCase() === code.toLowerCase())
    ? 'rejected'
    : 'unreadable'
}

/** Build the read-only status request. Never creates a task. */
export function buildVideoQuery(route: VideoRoute, taskId: string): VideoRequestPlan {
  const headers = authHeaders(route)
  if (!hasHeader(headers, 'accept')) headers.Accept = 'application/json'
  switch (route.protocol) {
    case 'openai-videos':
      return {
        url: root(route, `/videos/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'dashscope':
      return { url: root(route, `/tasks/${encodeURIComponent(taskId)}`), method: 'GET', headers }
    case 'volcengine':
      return {
        url: root(route, `/contents/generations/tasks/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'google': {
      const name = taskId.startsWith('operations/') ? taskId : `operations/${taskId}`
      const googleHeaders = { ...headers }
      if (route.apiKey && !hasHeader(googleHeaders, 'x-goog-api-key'))
        googleHeaders['x-goog-api-key'] = route.apiKey
      return { url: root(route, `/${name}`), method: 'GET', headers: googleHeaders }
    }
    case 'siliconflow':
      // The task id travels in the body; the URL is fixed and read-only.
      return {
        url: root(route, '/video/status'),
        method: 'POST',
        headers: jsonHeaders(route),
        body: JSON.stringify({ requestId: taskId })
      }
    case 'minimax':
      return {
        url: root(route, `/query/video_generation/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'custom-json': {
      const config = route.customJson
      if (!config) throw new Error('custom-json protocol requires a mapping')
      const plan = customAuthApply(route, {
        url: root(route, config.queryPath.replace('{taskId}', encodeURIComponent(taskId))),
        method: 'GET',
        headers: { ...authHeaders(route), ...(config.fixedHeaders ?? {}) }
      })
      return plan
    }
  }
}

/** Parse the create response into a task id + initial status. */
export function parseVideoSubmit(route: VideoRoute, payload: unknown): VideoSubmitOutcome {
  switch (route.protocol) {
    case 'openai-videos':
      return {
        taskId: asString(readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'status'))
      }
    case 'dashscope':
      return {
        taskId: asString(readPath(payload, 'output.task_id')),
        status: normalizeVideoStatus(readPath(payload, 'output.task_status'))
      }
    case 'volcengine':
      return {
        taskId: asString(readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'status'))
      }
    case 'google':
      return { taskId: asString(readPath(payload, 'name')), status: CREATED }
    case 'siliconflow':
      return {
        taskId: asString(readPath(payload, 'requestId')),
        status: normalizeVideoStatus(readPath(payload, 'status'), SILICONFLOW_STATES)
      }
    case 'minimax':
      // The create answer carries the task id only; the first status read
      // reports the real state.
      return {
        taskId: asString(
          readPath(payload, 'task_id') ?? readPath(payload, 'task.id') ?? readPath(payload, 'id')
        ),
        status: CREATED
      }
    case 'custom-json': {
      const config = route.customJson
      if (!config) throw new Error('custom-json protocol requires a mapping')
      const statusPath = config.response.status
      return {
        taskId: asString(readPath(payload, config.response.taskId)),
        status: statusPath ? normalizeVideoStatus(readPath(payload, statusPath), config.states) : CREATED
      }
    }
  }
}

/** Parse a status response; never invents a completed status. */
export function parseVideoQuery(route: VideoRoute, payload: unknown): VideoQueryOutcome {
  const none = {
    progress: null,
    resultUrl: null,
    resultRequiresAuth: false,
    error: null
  }
  switch (route.protocol) {
    case 'openai-videos': {
      const status = normalizeVideoStatus(readPath(payload, 'status'))
      const direct = safeResultUrl(
        readPath(payload, 'output.url') ?? readPath(payload, 'url') ?? readPath(payload, 'video_url')
      )
      const taskId = asString(readPath(payload, 'id'))
      return {
        ...none,
        status,
        progress: progressOf(readPath(payload, 'progress')),
        resultUrl:
          status === 'completed' && !direct && taskId
            ? `${root(route, `/videos/${encodeURIComponent(taskId)}/content`)}`
            : direct,
        resultRequiresAuth: status === 'completed' && !direct,
        error: asString(readPath(payload, 'error.message') ?? readPath(payload, 'error'))
      }
    }
    case 'dashscope': {
      const status = normalizeVideoStatus(readPath(payload, 'output.task_status'))
      const code = asString(readPath(payload, 'output.code') ?? readPath(payload, 'code'))
      const message = asString(
        readPath(payload, 'output.message') ?? readPath(payload, 'message')
      )
      return {
        ...none,
        status,
        progress: progressOf(readPath(payload, 'output.progress')),
        resultUrl: safeResultUrl(readPath(payload, 'output.video_url')),
        error: status === 'failed' ? message ?? code ?? 'Video task failed' : null
      }
    }
    case 'volcengine': {
      const status = normalizeVideoStatus(readPath(payload, 'status'))
      return {
        ...none,
        status,
        progress: progressOf(readPath(payload, 'progress')),
        resultUrl: safeResultUrl(readPath(payload, 'content.video_url')),
        error: asString(readPath(payload, 'error.message') ?? readPath(payload, 'error'))
      }
    }
    case 'google': {
      const done = readPath(payload, 'done') === true
      const error = asString(readPath(payload, 'error.message'))
      const status: VideoUpstreamStatus = error ? 'failed' : done ? 'completed' : 'running'
      const uri = safeResultUrl(
        readPath(payload, 'response.generateVideoResponse.generatedSamples.0.video.uri') ??
          readPath(payload, 'response.generatedVideos.0.video.uri')
      )
      return {
        ...none,
        status: done && uri ? 'completed' : done && !error ? 'completed' : status,
        resultUrl: uri,
        error
      }
    }
    case 'siliconflow': {
      const status = normalizeVideoStatus(readPath(payload, 'status'), SILICONFLOW_STATES)
      return {
        ...none,
        status,
        progress: progressOf(readPath(payload, 'progress')),
        resultUrl: safeResultUrl(readPath(payload, 'results.videos.0.url')),
        error: asString(readPath(payload, 'reason') ?? readPath(payload, 'message'))
      }
    }
    case 'minimax': {
      // Task fields sit under `task` unless the task was created with
      // response_format=flat.
      const task = readPath(payload, 'task') ?? payload
      const status = normalizeVideoStatus(readPath(task, 'status'))
      return {
        ...none,
        status,
        resultUrl: safeResultUrl(readPath(task, 'content.url')),
        error: asString(readPath(task, 'error.message') ?? readPath(task, 'error.code'))
      }
    }
    case 'custom-json': {
      const config = route.customJson
      if (!config) throw new Error('custom-json protocol requires a mapping')
      const status = normalizeVideoStatus(
        config.response.status ? readPath(payload, config.response.status) : undefined,
        config.states
      )
      return {
        ...none,
        status,
        progress: progressOf(
          config.response.progress ? readPath(payload, config.response.progress) : undefined
        ),
        resultUrl: safeResultUrl(
          config.response.resultUrl ? readPath(payload, config.response.resultUrl) : undefined
        ),
        error: asString(
          config.response.error ? readPath(payload, config.response.error) : undefined
        )
      }
    }
  }
}

/** Status payloads sometimes surface a failed state without a message. */
export function describeUpstreamState(status: VideoUpstreamStatus): string | null {
  if (status === 'failed') return 'The upstream service reported a failure'
  return null
}
