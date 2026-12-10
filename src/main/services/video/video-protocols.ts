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
  OpenAiVideoReferenceForm,
  VideoCustomJsonConfig,
  VideoParameterName,
  VideoParameterValue,
  VideoProtocolId,
  VideoSubmitShape,
  VideoUpstreamStatus
} from '@shared/video/types'

export interface VideoRoute {
  protocol: VideoProtocolId
  /** API version root, no trailing slash. */
  baseUrl: string
  modelId: string
  apiKey: string | null
  /** Provider headers (fixed, user-visible). */
  headers: Record<string, string>
  authHeader: boolean
  /** The provider is meant to run without a credential (local endpoints). */
  localNoAuth?: boolean
  /** Resolved paid-request timeout (create/status); set by VideoService. */
  timeoutMs?: number
  customJson?: VideoCustomJsonConfig
  /** How `openai-videos` carries the reference image; absent means `multipart`. */
  openaiReference?: OpenAiVideoReferenceForm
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
  /** Multipart vendors (Sora 2 image-to-video, Stability) need a `FormData` body. */
  body?: string | FormData
  /**
   * The response body is the artifact itself (Stability), so it must not be
   * parsed as a status document; only the HTTP status is meaningful.
   */
  binaryResult?: boolean
}

export interface VideoSubmitOutcome {
  taskId: string | null
  status: VideoUpstreamStatus
}

/**
 * Field names a create request carried, for the task record.
 *
 * Only names are returned: a body holds the base64 reference image and the
 * prompt, and a record is persisted to disk under the user's profile.
 */
export function describeVideoSubmit(plan: VideoRequestPlan): VideoSubmitShape {
  const body = plan.body
  if (body instanceof FormData) {
    return { form: 'multipart', fields: [...new Set([...body.keys()])] }
  }
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { form: 'json', fields: Object.keys(parsed) }
      }
    } catch {
      /* a body that is not JSON carries no field names to report */
    }
  }
  return { form: 'json', fields: [] }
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

/** Runway rejects a request that does not pin an API version. */
const RUNWAY_API_VERSION = '2024-11-06'

/**
 * Only Vidu names its own scheme: it takes `Authorization: Token <key>` while
 * every other protocol here takes a bearer token.
 */
const AUTH_SCHEMES: Partial<Record<VideoProtocolId, string>> = { vidu: 'Token' }

export function authorizationHeader(route: VideoRoute): Record<string, string> {
  if (!route.apiKey || !route.authHeader) return {}
  const scheme = AUTH_SCHEMES[route.protocol] ?? 'Bearer'
  return { Authorization: `${scheme} ${route.apiKey}` }
}

function authHeaders(route: VideoRoute): Record<string, string> {
  const headers: Record<string, string> = { ...route.headers }
  if (!hasHeader(headers, 'authorization')) Object.assign(headers, authorizationHeader(route))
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

/** MiniMax H3 requires all three; these are the cheapest values every H3 model accepts. */
const MINIMAX_DEFAULT_RESOLUTION = '768P'
const MINIMAX_DEFAULT_DURATION = 6
const MINIMAX_DEFAULT_RATIO = '16:9'

const GENERIC_STATES: Record<Exclude<VideoUpstreamStatus, 'unknown'>, readonly string[]> = {
  queued: ['queued', 'pending', 'submitted', 'created', 'queueing'],
  running: ['running', 'in_progress', 'processing', 'in-progress', 'generating'],
  completed: ['completed', 'succeeded', 'success', 'succeed', 'done', 'finished'],
  failed: ['failed', 'failure', 'fail', 'error', 'rejected'],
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

/**
 * Decode a `data:<mime>;base64,<payload>` URL into bytes a multipart part can
 * carry. Returns null for anything else, so a plain URL is never uploaded.
 */
function splitDataUrl(
  value: string
): { mimeType: string; bytes: Uint8Array<ArrayBuffer>; fileName: string } | null {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(value)
  if (!match) return null
  const mimeType = match[1]!.trim()
  const bytes = Uint8Array.from(Buffer.from(match[2]!, 'base64'))
  if (!bytes.byteLength) return null
  const extension = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png'
  return { mimeType, bytes, fileName: `reference.${extension}` }
}

/**
 * wan2.x and earlier take one image as `input.img_url`. wan3, Kling and Vidu
 * take the DashScope multimodal `input.media[]` list with a frame role.
 */
function dashscopeLegacyImage(modelId: string): boolean {
  return /wanx|wan2/i.test(modelId)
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

function ratioOf(
  parameters: Partial<Record<VideoParameterName, VideoParameterValue>>
): string | undefined {
  if (typeof parameters.aspectRatio === 'string') return parameters.aspectRatio
  if (typeof parameters.size === 'string' && /^\d{1,2}:\d{1,2}$/.test(parameters.size))
    return parameters.size
  return undefined
}

/** A `1280x720` size, or a resolution that is already written as pixels. */
function dimensionOf(
  parameters: Partial<Record<VideoParameterName, VideoParameterValue>>
): string | undefined {
  if (typeof parameters.size === 'string' && /^\d{2,5}x\d{2,5}$/.test(parameters.size))
    return parameters.size
  if (typeof parameters.resolution === 'string' && /^\d{3,4}x\d{3,4}$/.test(parameters.resolution))
    return parameters.resolution
  return undefined
}

/**
 * Runway's `ratio` is a pixel ratio, not an aspect ratio, so a width:height
 * hint has to be translated before it can be sent.
 */
const RUNWAY_RATIOS: Record<string, string> = {
  '16:9': '1280:720',
  '9:16': '720:1280',
  '1:1': '960:960',
  '4:3': '1104:832',
  '3:4': '832:1104',
  '21:9': '1584:672'
}

function runwayRatio(
  parameters: Partial<Record<VideoParameterName, VideoParameterValue>>
): string {
  const size = typeof parameters.size === 'string' ? parameters.size : undefined
  if (size && /^\d{2,5}x\d{2,5}$/.test(size)) return size.replace('x', ':')
  const ratio = ratioOf(parameters)
  if (ratio && RUNWAY_RATIOS[ratio]) return RUNWAY_RATIOS[ratio]!
  return '1280:720'
}

/** Headers for a multipart body: the runtime must own the boundary. */
function withoutContentType(headers: Record<string, string>): Record<string, string> {
  const next = { ...headers }
  for (const name of Object.keys(next)) {
    if (name.toLowerCase() === 'content-type') delete next[name]
  }
  return next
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
      const fields: Record<string, string> = {
        model: route.modelId,
        prompt: input.prompt
      }
      if (typeof p.duration === 'number') fields.seconds = String(p.duration)
      if (size) fields.size = size
      if (typeof p.seed === 'number') fields.seed = String(p.seed)
      // A relay that proxies Kling/Vidu behind `/v1/videos` may only accept the
      // image as a JSON string, so the shape is a model setting, not a guess.
      if (input.sourceImageDataUrl && route.openaiReference === 'json') {
        fields.input_reference = input.sourceImageDataUrl
        return {
          url: root(route, '/videos'),
          method: 'POST',
          headers,
          body: JSON.stringify(fields)
        }
      }
      const reference = input.sourceImageDataUrl ? splitDataUrl(input.sourceImageDataUrl) : null
      // A local frame cannot be a JSON string here: `/v1/videos` takes
      // `input_reference` as an uploaded file part, so the whole body becomes
      // multipart and the boundary-carrying Content-Type must stay unset.
      if (reference) {
        const form = new FormData()
        for (const [name, value] of Object.entries(fields)) form.set(name, value)
        form.set(
          'input_reference',
          new Blob([reference.bytes], { type: reference.mimeType }),
          reference.fileName
        )
        const uploadHeaders = { ...headers }
        for (const name of Object.keys(uploadHeaders)) {
          if (name.toLowerCase() === 'content-type') delete uploadHeaders[name]
        }
        return { url: root(route, '/videos'), method: 'POST', headers: uploadHeaders, body: form }
      }
      return {
        url: root(route, '/videos'),
        method: 'POST',
        headers,
        body: JSON.stringify(fields)
      }
    }

    case 'dashscope': {
      // One async task family covers wan, kling and the hosted Vidu models, so
      // every parameter the caller set is forwarded and the model decides which
      // of them it accepts. Nothing here is inferred from a request format.
      const parameters: Record<string, unknown> = {}
      if (p.size !== undefined) parameters.size = p.size
      if (p.resolution !== undefined) parameters.resolution = p.resolution
      if (p.aspectRatio !== undefined) parameters.ratio = p.aspectRatio
      if (p.duration !== undefined) parameters.duration = p.duration
      if (p.generateAudio !== undefined) parameters.audio = p.generateAudio
      if (p.seed !== undefined) parameters.seed = p.seed
      const media = input.sourceImageDataUrl
        ? dashscopeLegacyImage(route.modelId)
          ? { img_url: input.sourceImageDataUrl }
          : { media: [{ type: 'first_frame', url: input.sourceImageDataUrl }] }
        : {}
      const body = {
        model: route.modelId,
        input: { prompt: input.prompt, ...media },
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
      // The vendor folds its options into the prompt text as CLI-style flags.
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
      if (ratio) flags.push(`--ratio ${ratio}`)
      // A pixel size has its own flag; folding it into --ratio is what the
      // vendor rejects, so it is never used as a ratio fallback.
      if (dimensionSize) flags.push(`--rs ${dimensionSize}`)
      if (resolution) flags.push(`--resolution ${resolution.toLowerCase()}`)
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

    case 'vidu': {
      // Vidu V2 takes a plain JSON task body; the source image is an array.
      const body: Record<string, unknown> = {
        model: route.modelId,
        prompt: input.prompt
      }
      if (typeof p.duration === 'number') body.duration = String(p.duration)
      if (typeof p.seed === 'number') body.seed = String(p.seed)
      if (typeof p.resolution === 'string') body.resolution = p.resolution
      if (input.sourceImageDataUrl) {
        body.images = [input.sourceImageDataUrl]
      } else {
        const ratio = ratioOf(p)
        if (ratio) body.aspect_ratio = ratio
      }
      return {
        url: root(route, input.sourceImageDataUrl ? '/ent/v2/img2video' : '/ent/v2/text2video'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'runway': {
      // gen4_turbo splits text-to-video and image-to-video into two endpoints
      // and pins an API version header.
      const submitHeaders = { ...headers }
      if (!hasHeader(submitHeaders, 'x-runway-version'))
        submitHeaders['X-Runway-Version'] = RUNWAY_API_VERSION
      const body: Record<string, unknown> = {
        model: route.modelId,
        ratio: runwayRatio(p),
        ...(typeof p.duration === 'number' ? { duration: p.duration } : {})
      }
      if (input.sourceImageDataUrl) {
        body.promptImage = input.sourceImageDataUrl
        body.promptText = input.prompt
      } else body.promptText = input.prompt
      return {
        url: root(route, input.sourceImageDataUrl ? '/image_to_video' : '/text_to_video'),
        method: 'POST',
        headers: submitHeaders,
        body: JSON.stringify(body)
      }
    }

    case 'luma': {
      // Luma takes keyframes for image-to-video and a `5s` duration string.
      const body: Record<string, unknown> = { model: route.modelId, prompt: input.prompt }
      if (typeof p.resolution === 'string') body.resolution = p.resolution
      if (typeof p.duration === 'number') body.duration = `${p.duration}s`
      const ratio = ratioOf(p)
      if (ratio) body.aspect_ratio = ratio
      if (input.sourceImageDataUrl) {
        body.keyframes = { frame0: { type: 'image', url: input.sourceImageDataUrl } }
      }
      return {
        url: root(route, '/generations'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'zhipu': {
      // CogVideoX: one generation endpoint, async result read by id.
      const body: Record<string, unknown> = { model: route.modelId, prompt: input.prompt }
      if (input.sourceImageDataUrl) body.image_url = input.sourceImageDataUrl
      if (typeof p.generateAudio === 'boolean') body.with_audio = p.generateAudio
      const size = dimensionOf(p)
      if (size) body.size = size
      return {
        url: root(route, '/video/generations'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'siliconflow': {
      // One submit endpoint for both modes; the source image turns it into i2v.
      const body: Record<string, unknown> = { model: route.modelId, prompt: input.prompt }
      const size = dimensionOf(p)
      if (size) body.image_size = size
      if (typeof p.seed === 'number') body.seed = p.seed
      if (input.sourceImageDataUrl) body.image = input.sourceImageDataUrl
      return {
        url: root(route, '/video/submit'),
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      }
    }

    case 'stability': {
      // The frame is uploaded as a file part, so the body is multipart and the
      // boundary-carrying Content-Type must stay unset.
      const reference = input.sourceImageDataUrl ? splitDataUrl(input.sourceImageDataUrl) : null
      if (!reference) throw new Error('The Stability video API needs a source image')
      const form = new FormData()
      form.set('image', new Blob([reference.bytes], { type: reference.mimeType }), reference.fileName)
      if (typeof p.seed === 'number') form.set('seed', String(p.seed))
      return {
        url: root(route, '/image-to-video'),
        method: 'POST',
        headers: withoutContentType(headers),
        body: form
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
 * Body-level codes that mean "this task does not exist".
 *
 * A vendor answering one of these has already accepted the credential, so the
 * answer proves the route is reachable. Anything else proves nothing.
 */
function notFoundCodes(route: VideoRoute): string[] {
  return [
    ...GENERIC_STATES.failed,
    'not_found',
    'task_not_found',
    'task_not_exist',
    'invalid_task_id',
    ...(route.customJson?.states?.failed ?? [])
  ]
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
  // A gateway built on New API answers a missing task with 400 and
  // `{"code":"task_not_exist"}` instead of a 404, so only that body code — not
  // the status code alone — is allowed to prove the credential was accepted.
  if (httpStatus !== 200) {
    if (route.protocol !== 'openai-videos' || httpStatus !== 400) return 'unreadable'
  }
  // Some vendors answer an unknown task id with a body-level code.
  const config = route.customJson
  const code = asString(
    readPath(payload, 'error.code') ??
      readPath(payload, 'code') ??
      readPath(payload, 'status_code') ??
      (config?.response.error ? readPath(payload, config.response.error) : undefined)
  )
  if (!code) return 'unreadable'
  return notFoundCodes(route).some((entry) => entry.toLowerCase() === code.toLowerCase())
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
    case 'minimax':
      return {
        url: root(route, `/query/video_generation/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'vidu':
      // Vidu answers with the creation list, not a single result object.
      return {
        url: root(route, `/ent/v2/tasks/${encodeURIComponent(taskId)}/creations`),
        method: 'GET',
        headers
      }
    case 'runway': {
      const runwayHeaders = { ...headers }
      if (!hasHeader(runwayHeaders, 'x-runway-version'))
        runwayHeaders['X-Runway-Version'] = RUNWAY_API_VERSION
      return {
        url: root(route, `/tasks/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers: runwayHeaders
      }
    }
    case 'luma':
      return {
        url: root(route, `/generations/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'zhipu':
      return {
        url: root(route, `/async-result/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers
      }
    case 'siliconflow': {
      // SiliconFlow reads a task with a POST body, never a path segment.
      const statusHeaders = jsonHeaders(route)
      return {
        url: root(route, '/video/status'),
        method: 'POST',
        headers: statusHeaders,
        body: JSON.stringify({ requestId: taskId })
      }
    }
    case 'stability': {
      // 202 means "still rendering", 200 returns the video itself, so the body
      // must never be parsed as JSON.
      const resultHeaders = { ...headers, Accept: 'video/*' }
      return {
        url: root(route, `/image-to-video/result/${encodeURIComponent(taskId)}`),
        method: 'GET',
        headers: resultHeaders,
        binaryResult: true
      }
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
    case 'minimax':
      // The create answer carries the task id only; the first status read
      // reports the real state.
      return {
        taskId: asString(
          readPath(payload, 'task_id') ?? readPath(payload, 'task.id') ?? readPath(payload, 'id')
        ),
        status: CREATED
      }
    case 'vidu':
      return {
        taskId: asString(readPath(payload, 'task_id') ?? readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'state') ?? readPath(payload, 'status'))
      }
    case 'runway':
      return {
        taskId: asString(readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'status'))
      }
    case 'luma':
      return {
        taskId: asString(readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'state'))
      }
    case 'zhipu':
      return {
        taskId: asString(readPath(payload, 'id')),
        status: normalizeVideoStatus(readPath(payload, 'task_status'))
      }
    case 'siliconflow':
      // The submit answer carries the request id only.
      return { taskId: asString(readPath(payload, 'requestId') ?? readPath(payload, 'id')), status: CREATED }
    case 'stability':
      // Creating a generation returns a plain id; the status read decides.
      return { taskId: asString(readPath(payload, 'id')), status: CREATED }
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

/** Extra transport facts a status read needs; both are absent for custom-json. */
export interface VideoQueryContext {
  httpStatus?: number
  taskId?: string
}

/** Parse a status response; never invents a completed status. */
export function parseVideoQuery(
  route: VideoRoute,
  payload: unknown,
  context: VideoQueryContext = {}
): VideoQueryOutcome {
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
    case 'vidu': {
      // `state` is the task state; the finished asset is the first creation.
      const status = normalizeVideoStatus(readPath(payload, 'state'))
      return {
        ...none,
        status,
        resultUrl: safeResultUrl(readPath(payload, 'creations.0.url')),
        error: asString(readPath(payload, 'err_code') ?? readPath(payload, 'message'))
      }
    }
    case 'runway': {
      const status = normalizeVideoStatus(readPath(payload, 'status'))
      return {
        ...none,
        status,
        // Runway reports the artifact as a list of output URLs.
        resultUrl: safeResultUrl(readPath(payload, 'output.0')),
        error: asString(readPath(payload, 'failure') ?? readPath(payload, 'error'))
      }
    }
    case 'luma': {
      // Luma calls a running task `dreaming` and a deleted one terminal.
      const raw = readPath(payload, 'state')
      const normalized = normalizeVideoStatus(raw)
      const status: VideoUpstreamStatus =
        typeof raw === 'string' && raw.toLowerCase() === 'dreaming'
          ? 'running'
          : typeof raw === 'string' && raw.toLowerCase() === 'deleted'
            ? 'cancelled'
            : normalized
      return {
        ...none,
        status,
        resultUrl: safeResultUrl(readPath(payload, 'assets.video')),
        error: asString(readPath(payload, 'failure_reason'))
      }
    }
    case 'zhipu': {
      // CogVideoX reports PROCESSING / SUCCESS / FAIL and a result list.
      const status = normalizeVideoStatus(readPath(payload, 'task_status'))
      return {
        ...none,
        status,
        resultUrl: safeResultUrl(readPath(payload, 'video_result.0.url')),
        error: asString(readPath(payload, 'error.message') ?? readPath(payload, 'error.code'))
      }
    }
    case 'siliconflow': {
      const status = normalizeVideoStatus(readPath(payload, 'status'))
      return {
        ...none,
        status,
        resultUrl: safeResultUrl(readPath(payload, 'results.videos.0.url')),
        error: asString(readPath(payload, 'reason') ?? readPath(payload, 'message'))
      }
    }
    case 'stability': {
      // 202 carries a status document; 200 returns the video bytes at this URL.
      if (context.httpStatus === 200) {
        return {
          ...none,
          status: 'completed',
          resultUrl: context.taskId
            ? root(route, `/image-to-video/result/${encodeURIComponent(context.taskId)}`)
            : null,
          resultRequiresAuth: Boolean(context.taskId)
        }
      }
      if (context.httpStatus === 202 || context.httpStatus === undefined) {
        const declared = normalizeVideoStatus(readPath(payload, 'status'))
        return { ...none, status: declared === 'unknown' ? 'running' : declared }
      }
      return {
        ...none,
        status: 'failed',
        error: asString(readPath(payload, 'errors.0') ?? readPath(payload, 'name'))
      }
    }
    case 'custom-json': {
      const config = route.customJson
      if (!config) throw new Error('custom-json protocol requires a mapping')
      const status = normalizeVideoStatus(
        config.response.status ? readPath(payload, config.response.status) : undefined,
        config.states
      )
      const direct = safeResultUrl(
        config.response.resultUrl ? readPath(payload, config.response.resultUrl) : undefined
      )
      // A relay may hand back only the task, never an artifact URL, and serve
      // the bytes from its own endpoint. That endpoint still needs the key.
      const taskId =
        context.taskId ?? asString(readPath(payload, config.response.taskId))
      const contentUrl =
        status === 'completed' && !direct && taskId && config.contentPath
          ? root(route, config.contentPath.replace('{taskId}', encodeURIComponent(taskId)))
          : null
      return {
        ...none,
        status,
        progress: progressOf(
          config.response.progress ? readPath(payload, config.response.progress) : undefined
        ),
        resultUrl: direct ?? contentUrl,
        resultRequiresAuth: Boolean(contentUrl),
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
