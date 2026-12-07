/**
 * VideoService — one paid submission, then read-only polling.
 *
 * Discipline (mirrors the reference media plugin):
 *  - a create POST is sent at most once per fingerprint; it is never retried
 *  - timeouts, aborts and unknown responses end as `pending` /
 *    `submission_unknown`, never as a silent second submit
 *  - status polling is read-only and may be retried with backoff
 *  - only a completed task with a valid http(s) result is downloaded and saved
 */

import { createHash, randomUUID } from 'node:crypto'
import { promises as fs, realpathSync } from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import type { AppSettings } from '@shared/ipc/api-types'
import type { ProviderTransport } from '@shared/providers/connection-diagnostics'
import type { AppMetadata } from '../metadata-store'
import type { JsonStore } from '../storage'
import type { FileAccessService } from '../../files/file-access-service'
import type { ProviderService } from '../provider-service'
import { NotFoundError, ValidationError } from '../errors'
import { userDataDir } from '../app-paths'
import { videoGenerationRequestSchema } from '@shared/schemas/video'
import {
  inferVideoProtocol,
  isVideoProtocolId,
  resolveVideoCapabilities
} from '@shared/models/video-model'
import {
  VIDEO_PARAMETER_NAMES,
  type VideoGenerationResult,
  type VideoOutputTarget,
  type VideoParameterName,
  type VideoParameterValue,
  type VideoProtocolId,
  type VideoTaskView
} from '@shared/video/types'
import {
  authorizationHeader,
  buildVideoProbe,
  buildVideoQuery,
  buildVideoSubmit,
  describeUpstreamState,
  parseVideoProbeResponse,
  parseVideoQuery,
  parseVideoSubmit,
  type VideoProbeReadback,
  type VideoRequestPlan,
  type VideoRoute
} from './video-protocols'
import { resolveVideoParameters, validateVideoParameters } from './video-parameters'
import type { VideoTaskRecord, VideoTaskStore } from './video-task-store'

const DEFAULT_POLL_INTERVAL_MS = 12_000
const MIN_POLL_INTERVAL_MS = 10_000
const DEFAULT_WAIT_TIMEOUT_MS = 600_000
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024
const MAX_SOURCE_IMAGE_BYTES = 200 * 1024 * 1024
const MAX_REDIRECTS = 5
/** Task id used only to read back a task the account cannot own. */
const PROBE_TASK_ID = 'pi-harness-connection-probe'
const PROBE_TIMEOUT_MS = 30_000
/** Generated media always lands in a known sub-directory, never at the project root. */
export const GENERATED_MEDIA_DIRECTORY = 'generate'

export interface VideoServiceOptions {
  providers: Pick<ProviderService, 'get' | 'resolveProviderCredential'>
  metadata: JsonStore<AppMetadata>
  store: VideoTaskStore
  settings: JsonStore<AppSettings>
  access: FileAccessService
  /** Every folder the app knows as a media project; the only writable media destination. */
  projects: { listProjectRoots: () => string[] }
  /** App profile folder; a session artifact is written under it. */
  userData?: string
  fetchImpl?: typeof fetch
  pollIntervalMs?: number
  waitTimeoutMs?: number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

export class VideoService {
  private readonly fetchImpl: typeof fetch
  private readonly pollIntervalMs: number
  private readonly waitTimeoutMs: number
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>

  constructor(private readonly options: VideoServiceOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.pollIntervalMs = Math.max(MIN_POLL_INTERVAL_MS, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS)
    this.waitTimeoutMs = options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS
    this.sleep = options.sleep ?? abortableSleep
  }

  async generate(raw: unknown, cancellation?: AbortSignal): Promise<VideoGenerationResult> {
    const parsed = videoGenerationRequestSchema.safeParse(raw)
    if (!parsed.success)
      throw new ValidationError('Invalid video request', { issues: parsed.error.issues })
    const input = parsed.data
    const provider = await this.options.providers.get(input.providerKey)
    if (!provider) throw new NotFoundError(`Provider not found: ${input.providerKey}`)

    const meta = (await this.options.metadata.read()).models[`${input.providerKey}::${input.modelId}`]
    const capabilities = resolveVideoCapabilities({
      modelId: input.modelId,
      capabilities: { video: meta?.capabilities?.video }
    })
    if (input.mode === 't2v' && !capabilities.t2v)
      throw new ValidationError('This model is not declared text-to-video capable')
    if (input.mode === 'i2v' && !capabilities.i2v)
      throw new ValidationError('This model is not declared image-to-video capable')

    const media = meta?.media ?? {}
    const protocol = requireVideoProtocol(media.protocol, provider.baseUrl)
    if (protocol === 'custom-json' && !media.customJson)
      throw new ValidationError(
        'The custom-json video protocol needs a JSON mapping in the model media settings'
      )

    const call: Partial<Record<VideoParameterName, VideoParameterValue | undefined>> = {
      size: input.size,
      resolution: input.resolution,
      aspectRatio: input.aspectRatio,
      duration: input.duration,
      generateAudio: input.generateAudio,
      seed: input.seed
    }
    const { resolution, errors } = resolveVideoParameters({
      defaults: media.generationDefaults,
      overrides: media.overrides,
      call
    })
    const parameterErrors = [
      ...errors,
      ...validateVideoParameters({
        protocol,
        mode: input.mode,
        capabilities,
        values: resolution.values
      })
    ]
    if (parameterErrors.length)
      throw new ValidationError(parameterErrors.join('; '), { errors: parameterErrors })

    const source = input.mode === 'i2v' ? decodeSourceImage(input.sourceImage!) : null
    if (source && protocol === 'custom-json' && !media.customJson?.fields?.sourceImage)
      throw new ValidationError(
        'The custom-json mapping has no sourceImage field; image-to-video cannot be sent'
      )

    const apiKey = await this.options.providers.resolveProviderCredential(provider)
    if (!apiKey && !provider.localNoAuth && !isLoopbackBaseUrl(provider.baseUrl))
      throw new ValidationError('No API key resolved for this provider. Re-enter the key and save.')

    const route: VideoRoute = {
      protocol,
      baseUrl: normalizeRoot(provider.baseUrl),
      modelId: input.modelId,
      apiKey,
      headers: { ...provider.headers },
      authHeader: provider.authHeader,
      ...(media.customJson ? { customJson: media.customJson } : {})
    }

    const fingerprint = sha256(
      JSON.stringify({
        providerKey: input.providerKey,
        baseUrl: route.baseUrl,
        protocol,
        modelId: input.modelId,
        mode: input.mode,
        parameters: resolution.values,
        prompt: input.prompt,
        source: source?.hash ?? null,
        resubmit: input.resubmit === true ? randomUUID() : null
      })
    )

    const { created, record } = await this.options.store.createIfAbsent({
      fingerprint,
      providerKey: input.providerKey,
      modelId: input.modelId,
      mode: input.mode,
      route: {
        protocol,
        ...(media.customJson ? { customJson: media.customJson } : {})
      },
      taskId: null,
      submitted: false,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      status: 'pending',
      lastKnownStatus: 'unknown',
      progress: null,
      failedStage: null,
      message: null,
      error: null,
      nextAction: 'query_video_task',
      savedTo: null,
      bytes: null,
      mediaUrl: null,
      ...(input.target ? { target: input.target } : {})
    })

    const resolvedView = {
      protocol,
      values: resolution.values,
      sources: resolution.sources as Record<string, 'default' | 'model' | 'call'>,
      omitted: resolution.omitted
    }

    // Same fingerprint: never pay twice. If the upstream task exists, resume it.
    if (!created) {
      const resumed = record.taskId ? await this.poll(record, route, cancellation) : record
      return { task: toView(resumed, input.prompt), resolved: resolvedView }
    }

    const submitPlan = buildVideoSubmit(route, {
      prompt: input.prompt,
      parameters: resolution.values,
      ...(source ? { sourceImageDataUrl: source.dataUrl } : {})
    })

    let payload: unknown
    try {
      payload = (await this.requestJson(submitPlan, cancellation, 120_000)).payload
    } catch (failure) {
      return {
        task: toView(
          await this.options.store.update(record.operationId, {
            submitted: true,
            status: 'submission_unknown',
            failedStage: 'submit',
            error: sanitizeError(failure),
            nextAction: 'check_usage_logs',
            message:
              'The create request did not return a usable answer. Do not resubmit until the usage log is checked.'
          })
        ),
        resolved: resolvedView
      }
    }

    const outcome = parseVideoSubmit(route, payload)
    if (!outcome.taskId) {
      return {
        task: toView(
          await this.options.store.update(record.operationId, {
            submitted: true,
            status: 'submission_unknown',
            failedStage: 'submit',
            error: sanitizeError(payload),
            nextAction: 'check_usage_logs',
            message:
              'The provider accepted the request without a task id. Check the usage log before generating again.'
          })
        ),
        resolved: resolvedView
      }
    }

    const submitted = await this.options.store.update(record.operationId, {
      submitted: true,
      taskId: outcome.taskId,
      status: outcome.status === 'completed' ? 'download_pending' : 'running',
      lastKnownStatus: outcome.status,
      nextAction: 'query_video_task'
    })

    return {
      task: toView(await this.poll(submitted, route, cancellation), input.prompt),
      resolved: resolvedView
    }
  }

  /** Read-only resume: poll the recorded task, optionally recover the download. */
  async query(operationId: string): Promise<VideoGenerationResult> {
    const record = await this.options.store.get(operationId)
    if (!record) throw new NotFoundError(`Video task not found: ${operationId}`)
    if (isTerminal(record.status) && record.status !== 'download_pending')
      return {
        task: toView(record),
        resolved: emptyResolved(record)
      }

    const provider = await this.options.providers.get(record.providerKey)
    if (!provider) throw new NotFoundError(`Provider not found: ${record.providerKey}`)
    const apiKey = await this.options.providers.resolveProviderCredential(provider)
    const route: VideoRoute = {
      protocol: record.route.protocol,
      baseUrl: normalizeRoot(provider.baseUrl),
      modelId: record.modelId,
      apiKey,
      headers: { ...provider.headers },
      authHeader: provider.authHeader,
      ...(record.route.customJson ? { customJson: record.route.customJson } : {})
    }
    if (!record.taskId) return { task: toView(record), resolved: emptyResolved(record) }
    const resumed = await this.poll(record, route)
    return { task: toView(resumed), resolved: emptyResolved(resumed) }
  }

  async list(limit?: number): Promise<VideoTaskView[]> {
    const records = await this.options.store.list(limit ?? 50)
    return records.map((record) => toView(record))
  }

  /**
   * Connection test for a video model: send one read-only status request for a
   * task id this account cannot own and classify the answer. The create POST is
   * never sent here, so a test can never start a paid generation.
   */
  async test(
    input: { providerKey?: string; modelId?: string },
    cancellation?: AbortSignal
  ): Promise<{
    rejection: VideoProbeReadback
    httpStatus: number
    /** Sanitized status endpoint; never carries a credential. */
    endpoint: string
    transport: ProviderTransport
  }> {
    const providerKey = input.providerKey?.trim() ?? ''
    const modelId = input.modelId?.trim() ?? ''
    if (!providerKey || !modelId)
      throw new ValidationError('A video test needs a provider and a model')
    const provider = await this.options.providers.get(providerKey)
    if (!provider) throw new NotFoundError(`Provider not found: ${providerKey}`)
    const meta = (await this.options.metadata.read()).models[`${providerKey}::${modelId}`]
    const media = meta?.media ?? {}
    const protocol = requireVideoProtocol(media.protocol, provider.baseUrl)
    if (protocol === 'custom-json' && !media.customJson)
      throw new ValidationError(
        'The custom-json video protocol needs a JSON mapping in the model media settings'
      )
    const apiKey = await this.options.providers.resolveProviderCredential(provider)
    const route: VideoRoute = {
      protocol,
      baseUrl: normalizeRoot(provider.baseUrl),
      modelId,
      apiKey,
      headers: { ...provider.headers },
      authHeader: provider.authHeader,
      localNoAuth: provider.localNoAuth || (!apiKey && isLoopbackBaseUrl(provider.baseUrl)),
      ...(media.customJson ? { customJson: media.customJson } : {})
    }
    const plan = buildVideoProbe(route, PROBE_TASK_ID)
    const endpoint = stripCredentialQuery(plan.url)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    const unbind = bindSignal(controller, cancellation)
    try {
      const response = await this.fetchImpl(plan.url, {
        method: plan.method,
        headers: plan.headers,
        body: plan.body,
        signal: controller.signal,
        redirect: 'error'
      })
      const credentialSent = Boolean(
        route.apiKey &&
          route.authHeader &&
          Object.keys(plan.headers).some((name) => name.toLowerCase() === 'authorization')
      )
      let payload: unknown
      if (response.status === 200 && !plan.binaryResult) {
        const text = await response.text()
        payload = text.length <= 64 * 1024 ? parseJson(text) : undefined
      } else await response.body?.cancel().catch(() => undefined)
      return {
        rejection: parseVideoProbeResponse(route, response.status, payload, credentialSent),
        httpStatus: response.status,
        endpoint,
        transport: 'node_fetch'
      }
    } finally {
      clearTimeout(timer)
      unbind()
    }
  }

  /** Serve a saved artifact by operation id; never by caller-supplied path. */
  async savedFile(operationId: string): Promise<{ file: string; bytes: number } | null> {
    const record = await this.options.store.get(operationId)
    if (!record?.savedTo) return null
    return { file: record.savedTo, bytes: record.bytes ?? 0 }
  }

  private async poll(
    record: VideoTaskRecord,
    route: VideoRoute,
    cancellation?: AbortSignal
  ): Promise<VideoTaskRecord> {
    if (!record.taskId) return record
    if (record.status === 'download_pending') {
      // Recovery never regenerates: read the upstream task again for a fresh
      // result URL (signed URLs may have expired), then retry the download only.
      const response = await this.requestJson(
        buildVideoQuery(route, record.taskId),
        cancellation,
        60_000
      ).catch(() => null)
      const outcome = response
        ? parseVideoQuery(route, response.payload, {
            httpStatus: response.status,
            taskId: record.taskId
          })
        : null
      if (outcome?.resultUrl)
        return this.download(record, route, cancellation, {
          url: outcome.resultUrl,
          requiresAuth: outcome.resultRequiresAuth
        })
      return this.options.store.update(record.operationId, {
        status: 'download_pending',
        failedStage: 'download',
        error: outcome?.error ?? 'The provider has no fresh result URL yet',
        message: 'The video exists upstream; retry the download later.',
        nextAction: 'retry_download'
      })
    }

    const deadline = Date.now() + this.waitTimeoutMs
    let delay = this.pollIntervalMs
    let latest = record

    while (Date.now() < deadline) {
      if (cancellation?.aborted) break
      await this.sleep(delay, cancellation).catch(() => undefined)
      if (cancellation?.aborted) break

      let outcome
      try {
        const response = await this.requestJson(
          buildVideoQuery(route, record.taskId),
          cancellation,
          60_000
        )
        outcome = parseVideoQuery(route, response.payload, {
          httpStatus: response.status,
          taskId: record.taskId
        })
      } catch (failure) {
        latest = await this.options.store.update(record.operationId, {
          status: 'pending',
          message: 'Status check failed; the task keeps running upstream.',
          error: sanitizeError(failure),
          nextAction: 'query_video_task'
        })
        // Status reads may retry with backoff; the create POST never does.
        delay = Math.min(Math.max(60_000, delay * 2), 240_000)
        continue
      }

      const status = outcome.status
      if (status === 'completed') {
        const pending = await this.options.store.update(record.operationId, {
          status: 'download_pending',
          lastKnownStatus: status,
          progress: 100,
          message: outcome.resultUrl ? 'Generation completed; saving the video.' : 'Generation completed without a result URL.',
          error: outcome.resultUrl ? null : 'The provider reported completion without a result URL',
          nextAction: outcome.resultUrl ? 'retry_download' : 'query_video_task'
        })
        if (!outcome.resultUrl) return pending
        return this.download(pending, route, cancellation, {
          url: outcome.resultUrl,
          requiresAuth: outcome.resultRequiresAuth
        })
      }

      if (status === 'failed' || status === 'cancelled') {
        return this.options.store.update(record.operationId, {
          status,
          lastKnownStatus: status,
          failedStage: 'poll',
          error: outcome.error,
          message: outcome.error ?? describeUpstreamState(status),
          nextAction: 'none'
        })
      }

      const nextStatus = status === 'unknown' ? 'running' : status
      latest = await this.options.store.update(record.operationId, {
        status: nextStatus === 'queued' ? 'pending' : 'running',
        lastKnownStatus: status,
        progress: outcome.progress,
        nextAction: 'query_video_task'
      })
      // Keep the poll cadence predictable; backoff only applies to errors.
      delay = this.pollIntervalMs
    }

    if (cancellation?.aborted)
      return this.options.store.update(latest.operationId, {
        status: 'pending',
        message: 'Stopped waiting. The task keeps running upstream.',
        nextAction: 'query_video_task'
      })

    return this.options.store.update(latest.operationId, {
      status: 'pending',
      message: 'Still generating upstream. Query this task again to resume.',
      nextAction: 'query_video_task'
    })
  }

  private async download(
    record: VideoTaskRecord,
    route: VideoRoute,
    cancellation: AbortSignal | undefined,
    result: { url: string; requiresAuth: boolean }
  ): Promise<VideoTaskRecord> {
    try {
      const bytes = await this.fetchBytes(
        result.url,
        result.requiresAuth
          ? {
              ...route.headers,
              ...authHeader(route),
              // Stability serves the video from the result endpoint, which only
              // returns it for a video accept header.
              ...(route.protocol === 'stability' ? { Accept: 'video/*' } : {})
            }
          : {},
        cancellation
      )
      const destination = await this.saveArtifact(record.operationId, bytes, record.target)
      return this.options.store.update(record.operationId, {
        status: 'completed',
        failedStage: null,
        savedTo: destination,
        bytes: bytes.byteLength,
        mediaUrl: `pi-media://video/${record.operationId}`,
        message: null,
        error: null,
        nextAction: 'none'
      })
    } catch (failure) {
      return this.options.store.update(record.operationId, {
        status: 'download_pending',
        failedStage: 'download',
        error: sanitizeError(failure),
        message: 'The video is generated but was not saved. Retry the download; do not regenerate.',
        nextAction: 'retry_download'
      })
    }
  }

  private async requestJson(
    plan: VideoRequestPlan,
    cancellation: AbortSignal | undefined,
    timeoutMs: number
  ): Promise<{ status: number; payload: unknown }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const unbind = bindSignal(controller, cancellation)
    try {
      const response = await this.fetchImpl(plan.url, {
        method: plan.method,
        headers: plan.headers,
        body: plan.body,
        signal: controller.signal,
        redirect: 'follow'
      })
      // A binary result endpoint answers with the artifact; only the status is
      // meaningful, and reading it as text would buffer a whole video.
      if (plan.binaryResult && response.ok) {
        await response.body?.cancel().catch(() => undefined)
        return { status: response.status, payload: undefined }
      }
      const text = await response.text()
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${sanitizeError(text)}`)
      if (text.length > 4_000_000) throw new Error('The provider returned an oversized answer')
      if (!text) return { status: response.status, payload: {} }
      try {
        return { status: response.status, payload: JSON.parse(text) as unknown }
      } catch {
        throw new Error('The provider returned a non-JSON answer')
      }
    } finally {
      clearTimeout(timer)
      unbind()
    }
  }

  private async fetchBytes(
    url: string,
    headers: Record<string, string>,
    cancellation?: AbortSignal
  ): Promise<Buffer> {
    let current = url
    let currentHeaders = { ...headers }
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10 * 60_000)
      const unbind = bindSignal(controller, cancellation)
      try {
        const response = await this.fetchImpl(current, {
          headers: currentHeaders,
          signal: controller.signal,
          redirect: 'manual'
        })
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location')
          if (!location) throw new Error('Download redirect without a location')
          const next = new URL(location, current)
          const previous = new URL(current)
          // Never forward credentials to another origin.
          if (next.origin !== previous.origin) currentHeaders = {}
          if (next.username || next.password) next.username = next.password = ''
          current = next.toString()
          continue
        }
        if (!response.ok) throw new Error(`Download failed with HTTP ${response.status}`)
        const length = Number(response.headers.get('content-length') ?? '0')
        if (length > MAX_DOWNLOAD_BYTES) throw new Error('Video exceeds the download size limit')
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error('Video exceeds the download size limit')
        return buffer
      } finally {
        clearTimeout(timer)
        unbind()
      }
    }
    throw new Error('Too many download redirects')
  }

  private async saveArtifact(
    operationId: string,
    bytes: Buffer,
    outputTarget?: VideoOutputTarget
  ): Promise<string> {
    const root = await this.resolveOutputRoot(outputTarget)
    const target = path.join(root, `${operationId}.mp4`)
    const tmp = path.join(root, `.${operationId}.${randomUUID()}.tmp`)
    await fs.writeFile(tmp, bytes, { mode: 0o600 })
    await fs.rename(tmp, target)
    const [realRoot, realTarget] = await Promise.all([fs.realpath(root), fs.realpath(target)])
    if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`))
      throw new Error('Resolved video path left the configured folder')
    return realTarget
  }

  private async resolveOutputRoot(outputTarget?: VideoOutputTarget): Promise<string> {
    // A project picked on the media page wins: the artifact belongs to that
    // project, so it is written next to it, never to the session folder.
    if (outputTarget?.scope === 'project' && outputTarget.projectRoot)
      return this.resolveProjectOutputRoot(outputTarget.projectRoot)
    const settings = await this.options.settings.read()
    const configured = (settings.media?.videoFolder ?? '').trim()
    const appRoot = this.appRoot()
    let directory: string
    if (!configured) {
      // A plain session belongs to the app profile, not to the project Home has
      // open: `<userData>/generate/video`.
      directory = path.join(appRoot, GENERATED_MEDIA_DIRECTORY, 'video')
    } else {
      const expanded = configured.startsWith('~')
        ? path.join(homedir(), configured.slice(1))
        : configured
      if (path.isAbsolute(expanded)) directory = expanded
      else directory = path.join(appRoot, expanded)
    }
    const allowed = await this.options.access.assertMediaWritable(directory)
    await fs.mkdir(allowed, { recursive: true })
    return allowed
  }

  private appRoot(): string {
    return this.options.userData?.trim() || userDataDir()
  }

  /**
   * Only a folder the media page registered may receive media, so a crafted IPC
   * payload cannot turn generation into an arbitrary file write. The app
   * profile is reserved for session output.
   */
  private async resolveProjectOutputRoot(projectRoot: string): Promise<string> {
    let root: string
    try {
      root = await fs.realpath(projectRoot)
    } catch {
      throw new ValidationError('The selected project folder no longer exists')
    }
    if (isWithin(resolveReal(root), resolveReal(this.appRoot())))
      throw new ValidationError('The app profile folder cannot be used as a media project')
    const known = this.options.projects.listProjectRoots()
    if (!known.some((candidate) => samePath(candidate, root) || samePath(candidate, projectRoot)))
      throw new ValidationError('Media can only be saved into a known project folder')
    const directory = path.join(root, GENERATED_MEDIA_DIRECTORY, 'video')
    const allowed = await this.options.access.assertMediaWritable(directory)
    await fs.mkdir(allowed, { recursive: true })
    return allowed
  }
}

function samePath(left: string, right: string): boolean {
  return resolveReal(left) === resolveReal(right)
}

function resolveReal(value: string, depth = 0): string {
  let next = path.resolve(value)
  try {
    next = realpathSync(next)
  } catch {
    // A missing leaf keeps its parent's real location (the parent may be a link).
    if (depth < 8 && path.dirname(next) !== next) {
      next = path.join(resolveReal(path.dirname(next), depth + 1), path.basename(next))
    }
  }
  return process.platform === 'win32' ? next.toLowerCase() : next
}

function isWithin(target: string, root: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`)
}

function decodeSourceImage(image: {
  mimeType: string
  base64: string
  fileName: string
}): { dataUrl: string; hash: string } {
  const buffer = Buffer.from(image.base64, 'base64')
  if (!buffer.byteLength) throw new ValidationError('The source image is empty')
  if (buffer.byteLength > MAX_SOURCE_IMAGE_BYTES)
    throw new ValidationError('The source image is larger than 200 MB')
  return {
    dataUrl: `data:${image.mimeType};base64,${image.base64}`,
    hash: sha256(buffer)
  }
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

/**
 * A stored protocol can name one an older build offered and this one does not.
 * Falling back to inference would silently POST to an endpoint the model was
 * never configured for, so the stale value is a configuration error that names
 * the protocol and points at the settings.
 */
function requireVideoProtocol(declared: string | undefined, baseUrl: string | null): VideoProtocolId {
  if (declared === undefined) return inferVideoProtocol(baseUrl)
  if (isVideoProtocolId(declared)) return declared
  throw new ValidationError(
    `This model is set to the "${declared}" video protocol, which this build no longer provides. Choose a video protocol in its media settings.`
  )
}

function normalizeRoot(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    // The probe only classifies; a non-JSON body is simply unreadable.
    return undefined
  }
}

/** Diagnostics show the status endpoint, never a credential carried in the query. */
function stripCredentialQuery(raw: string): string {
  try {
    const url = new URL(raw)
    for (const name of [...url.searchParams.keys()])
      if (/key|token|secret|password|signature|auth/i.test(name)) url.searchParams.delete(name)
    return url.toString()
  } catch {
    return raw.replace(/\?.*$/, '')
  }
}

/** A loopback fixture endpoint cannot leak a credential; it may run keyless. */
function isLoopbackBaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname)
  } catch {
    return false
  }
}

function authHeader(route: VideoRoute): Record<string, string> {
  return authorizationHeader(route)
}

export function sanitizeError(failure: unknown): string {
  const raw =
    failure instanceof Error
      ? failure.message
      : typeof failure === 'string'
        ? failure
        : JSON.stringify(failure ?? {})
  return raw
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9]{8,}/g, '[redacted]')
    .replace(/api[-_]?key["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, 'apiKey=[redacted]')
    .slice(0, 800)
}

function isTerminal(status: VideoTaskRecord['status']): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

export function toView(record: VideoTaskRecord, prompt = ''): VideoTaskView {
  const { createdAt, updatedAt, ...rest } = record
  return {
    operationId: rest.operationId,
    fingerprint: rest.fingerprint,
    sessionId: rest.sessionId ?? null,
    providerKey: rest.providerKey,
    modelId: rest.modelId,
    mode: rest.mode,
    prompt,
    protocol: rest.route.protocol,
    status: rest.status,
    lastKnownStatus: rest.lastKnownStatus,
    progress: rest.progress,
    taskId: rest.taskId,
    failedStage: rest.failedStage,
    message: rest.message,
    error: rest.error,
    nextAction: rest.nextAction,
    mediaUrl: rest.mediaUrl,
    savedTo: rest.savedTo,
    bytes: rest.bytes,
    createdAt,
    updatedAt
  }
}

function emptyResolved(record: VideoTaskRecord): VideoGenerationResult['resolved'] {
  return {
    protocol: record.route.protocol,
    values: Object.fromEntries(VIDEO_PARAMETER_NAMES.map((name) => [name, undefined])),
    sources: {},
    omitted: []
  }
}

function bindSignal(controller: AbortController, parent?: AbortSignal): () => void {
  if (!parent) return () => undefined
  if (parent.aborted) {
    controller.abort()
    return () => undefined
  }
  const onAbort = () => controller.abort()
  parent.addEventListener('abort', onAbort, { once: true })
  return () => parent.removeEventListener('abort', onAbort)
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms)
    function finish(): void {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    signal?.addEventListener('abort', finish, { once: true })
  })
}
