import { z } from 'zod'
import {
  OPENAI_VIDEO_REFERENCE_FORMS,
  VIDEO_FIELD_NAMES,
  VIDEO_MODES,
  VIDEO_PARAMETER_NAMES,
  VIDEO_PROTOCOL_IDS,
  type VideoModelConfig
} from '../video/types'
import { providerKeySchema } from './common'
import { MAX_MEDIA_TIMEOUT_MS, MIN_MEDIA_TIMEOUT_MS } from '../media/timeout'
import { MAX_VIDEO_PROMPT_LIMIT, MIN_VIDEO_PROMPT_LIMIT } from '../video/prompt-limit'

export const mediaTimeoutSchema = z
  .number()
  .int()
  .min(MIN_MEDIA_TIMEOUT_MS)
  .max(MAX_MEDIA_TIMEOUT_MS)

export const videoPromptLimitSchema = z
  .number()
  .int()
  .min(MIN_VIDEO_PROMPT_LIMIT)
  .max(MAX_VIDEO_PROMPT_LIMIT)

const MAX_PROMPT = 8_000
const MAX_SOURCE_IMAGE_BASE64 = 28_000_000
const MAX_PATH = 512

const CREDENTIAL_KEY = /api[-_]?key|authorization|token|secret|password|cookie/i
/** Literal bodies must not freeze the inputs the router owns. */
const ROUTED_PARAMETER_KEY =
  /^(model|prompt|duration|resolution|ratio|aspect_?ratio|generate_?audio|seed|size|image|img_?url|input_?reference|source_?image|first_?frame)$/i

export const videoProtocolIdSchema = z.enum(VIDEO_PROTOCOL_IDS)
export const openaiVideoReferenceSchema = z.enum(OPENAI_VIDEO_REFERENCE_FORMS)
export const videoModeSchema = z.enum(VIDEO_MODES)

/**
 * One query segment: `key` or `key=value`. The value uses an allowlist rather
 * than a blocklist, so no fragment, separator or control character can reach
 * the URL; `{taskId}` stays available for the task-id substitution.
 */
const QUERY_SEGMENT = /^[A-Za-z0-9_.-]+(?:=[A-Za-z0-9_.\-~%:/?@+$,;!*'(){}]*)?$/

/**
 * Same-origin relative path, optionally followed by a query string. Vendors
 * that key their polling endpoint off a query parameter (`?requestId={taskId}`)
 * need this. The router builds the URL by concatenating onto the provider base
 * URL, so neither the path nor the query can move the request to another origin.
 */
const sameOriginPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PATH)
  .superRefine((value, context) => {
    const queryAt = value.indexOf('?')
    const path = queryAt === -1 ? value : value.slice(0, queryAt)
    if (!path.startsWith('/')) {
      context.addIssue({ code: 'custom', message: 'path must start with /' })
      return
    }
    if (/[#\\]/.test(value)) context.addIssue({ code: 'custom', message: 'path must not contain # or \\' })
    if (value.includes('..')) context.addIssue({ code: 'custom', message: 'path must not contain ..' })
    if (/^[a-z][a-z0-9+.-]*:/i.test(value))
      context.addIssue({ code: 'custom', message: 'path must not carry a protocol' })
    if (/%2e|%2f|%5c/i.test(value))
      context.addIssue({ code: 'custom', message: 'path must not use encoded separators' })
    if (queryAt === -1) return
    const query = value.slice(queryAt + 1)
    if (!query) {
      context.addIssue({ code: 'custom', message: 'query string must not be empty' })
      return
    }
    for (const segment of query.split('&')) {
      if (!QUERY_SEGMENT.test(segment)) {
        context.addIssue({ code: 'custom', message: `invalid query parameter: ${segment}` })
        return
      }
    }
  })

const headerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9-]+$/, 'invalid header name')

const fixedHeadersSchema = z
  .record(headerNameSchema, z.string().max(2_048))
  .superRefine((value, context) => {
    for (const name of Object.keys(value)) {
      if (CREDENTIAL_KEY.test(name)) {
        context.addIssue({ code: 'custom', message: `fixed header ${name} must not carry credentials` })
      }
    }
  })

function scanForSecrets(value: unknown, path: string, context: z.RefinementCtx): void {
  if (typeof value === 'string') {
    if (/bearer\s+[\w.-]+/i.test(value) || /\bsk-[A-Za-z0-9]{8,}/.test(value))
      context.addIssue({ code: 'custom', path: [path], message: 'literal body must not contain credentials' })
    return
  }
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanForSecrets(entry, `${path}.${index}`, context))
    return
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (CREDENTIAL_KEY.test(key))
      context.addIssue({ code: 'custom', path: [path], message: 'literal body must not contain credentials' })
    else if (ROUTED_PARAMETER_KEY.test(key))
      context.addIssue({
        code: 'custom',
        path: [path],
        message: `literal body must not freeze ${key}; route it through fields`
      })
    else scanForSecrets(entry, `${path}.${key}`, context)
  }
}

const fixedBodySchema = z
  .record(z.string().min(1).max(128), z.unknown())
  .superRefine((value, context) => {
    if (JSON.stringify(value).length > 32 * 1024)
      context.addIssue({ code: 'custom', message: 'literal body is too large' })
    scanForSecrets(value, 'fixedBody', context)
  })

const fieldPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/, 'invalid JSON path')

/**
 * Response paths may index arrays (`data.results.videos.0.url`) because
 * `readPath` walks them. Request bodies may not: the writer only ever creates
 * objects, so an index there would silently produce `{"videos":{"0":…}}`.
 */
const responsePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d{1,4}))*$/, 'invalid JSON path')

export const videoCustomJsonSchema = z
  .object({
    createPath: sameOriginPathSchema,
    queryPath: sameOriginPathSchema.refine(
      (value) => value.includes('{taskId}'),
      'queryPath must contain {taskId}'
    ),
    contentPath: sameOriginPathSchema
      .refine((value) => value.includes('{taskId}'), 'contentPath must contain {taskId}')
      .optional(),
    auth: z.enum(['bearer', 'header', 'query']).optional(),
    authName: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional(),
    fixedHeaders: fixedHeadersSchema.optional(),
    fixedBody: fixedBodySchema.optional(),
    fields: z
      .partialRecord(z.enum(VIDEO_FIELD_NAMES), fieldPathSchema)
      .refine(
        (value) => {
          const paths = Object.values(value)
          return !paths.some((path) => paths.some((other) => other !== path && other.startsWith(`${path}.`)))
        },
        { message: 'field paths must not prefix each other' }
      )
      .optional(),
    response: z
      .object({
        taskId: responsePathSchema,
        status: responsePathSchema.optional(),
        progress: responsePathSchema.optional(),
        resultUrl: responsePathSchema.optional(),
        error: responsePathSchema.optional()
      })
      .strict(),
    states: z
      .object({
        queued: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        running: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        completed: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        failed: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        cancelled: z.array(z.string().trim().min(1).max(64)).max(32).optional()
      })
      .strict()
      .superRefine((value, context) => {
        const seen = new Set<string>()
        for (const [state, values] of Object.entries(value)) {
          for (const entry of values ?? []) {
            const key = entry.toLowerCase()
            if (seen.has(key)) {
              context.addIssue({ code: 'custom', message: `state value ${entry} is declared twice` })
              return
            }
            seen.add(key)
            void state
          }
        }
      })
      .optional()
  })
  .strict()

const videoParameterValueSchema = z.union([z.string().max(64), z.number().finite(), z.boolean()])

/**
 * Zod 4 makes `z.record` exhaustive over an enum key, which would force every
 * model to declare all six parameters. A model only sets the ones it needs.
 */
const videoParameterDefaultsSchema = z.partialRecord(
  z.enum(VIDEO_PARAMETER_NAMES),
  videoParameterValueSchema
)

const videoParameterOverridesSchema = z
  .partialRecord(
    z.enum(VIDEO_PARAMETER_NAMES),
    z
      .object({
        mode: z.enum(['inherit', 'override', 'omit']),
        value: videoParameterValueSchema.optional()
      })
      .strict()
      .superRefine((value, context) => {
        if (value.mode === 'override' && value.value === undefined)
          context.addIssue({ code: 'custom', message: 'override requires a value' })
        if (value.mode !== 'override' && value.value !== undefined)
          context.addIssue({ code: 'custom', message: 'value is only valid with mode=override' })
      })
  )
  .optional()

export const videoCapabilitySchema = z
  .object({ t2v: z.boolean(), i2v: z.boolean() })
  .strict()

/**
 * What one model accepts for a parameter. `values` lists the exact accepted
 * values; `min`/`max` describe a range. Nothing here names a vendor: the
 * model's own block decides, and an absent block keeps the shared default.
 */
export const videoNumberConstraintSchema = z
  .object({
    values: z.array(z.number().int().min(1).max(600)).max(64).optional(),
    min: z.number().int().min(1).max(600).optional(),
    max: z.number().int().min(1).max(600).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.min !== undefined && value.max !== undefined && value.min > value.max)
      context.addIssue({ code: 'custom', message: 'min must not exceed max' })
  })

export const videoStringConstraintSchema = z
  .object({
    values: z.array(z.string().trim().min(1).max(32)).max(32).optional()
  })
  .strict()

export const videoConstraintsSchema = z
  .object({
    duration: videoNumberConstraintSchema.optional(),
    aspectRatio: videoStringConstraintSchema.optional(),
    resolution: videoStringConstraintSchema.optional(),
    size: videoStringConstraintSchema.optional()
  })
  .strict()

/** Model form fields that describe media generation (Pi-Harness metadata only). */
export const modelMediaFormSchema = z
  .object({
    image: z.boolean().optional(),
    video: videoCapabilitySchema.nullable().optional(),
    protocol: videoProtocolIdSchema.nullable().optional(),
    /** Paid request timeout for this model's image/video calls; null uses the default. */
    timeoutMs: mediaTimeoutSchema.nullable().optional(),
    /** Video prompt ceiling for this model; null uses the default limit. */
    maxPromptLength: videoPromptLimitSchema.nullable().optional(),
    /** Model-level parameter defaults; null clears them. */
    generationDefaults: videoParameterDefaultsSchema.nullable().optional(),
    /** Per-parameter override/omit rules; null clears them. */
    overrides: videoParameterOverridesSchema.nullable().optional(),
    /** Required when `protocol` is custom-json; null clears it. */
    customJson: videoCustomJsonSchema.nullable().optional(),
    /** How `openai-videos` carries the reference image; null uses `multipart`. */
    openaiReference: openaiVideoReferenceSchema.nullable().optional(),
    /** Accepted values for the routed parameters; null clears them. */
    constraints: videoConstraintsSchema.nullable().optional()
  })
  .strict()

export const videoModelMediaSchema = z
  .object({
    protocol: videoProtocolIdSchema.optional(),
    timeoutMs: mediaTimeoutSchema.optional(),
    maxPromptLength: videoPromptLimitSchema.optional(),
    generationDefaults: videoParameterDefaultsSchema.optional(),
    overrides: videoParameterOverridesSchema,
    customJson: videoCustomJsonSchema.optional(),
    openaiReference: openaiVideoReferenceSchema.optional(),
    constraints: videoConstraintsSchema.optional()
  })
  .strict()

/**
 * `models[].video` in Pi's models.json. It is Pi-Harness's own block inside a
 * Pi file, so unknown keys are preserved instead of rejected: an older or newer
 * build may have written fields this one does not read.
 */
export const videoModelConfigSchema = z.looseObject({
  t2v: z.boolean().optional(),
  i2v: z.boolean().optional(),
  protocol: videoProtocolIdSchema.optional(),
  timeoutMs: mediaTimeoutSchema.optional(),
  maxPromptLength: videoPromptLimitSchema.optional(),
  generationDefaults: videoParameterDefaultsSchema.optional(),
  overrides: videoParameterOverridesSchema,
  customJson: videoCustomJsonSchema.optional(),
  openaiReference: openaiVideoReferenceSchema.optional(),
  constraints: videoConstraintsSchema.optional()
})

/**
 * Reads a models.json `video` block. A malformed block is ignored rather than
 * failing the whole file: Pi must still start, and the model simply behaves as
 * if it had no video configuration.
 */
export function parseVideoModelConfig(raw: unknown): VideoModelConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const parsed = videoModelConfigSchema.safeParse(raw)
  return parsed.success ? (parsed.data as VideoModelConfig) : undefined
}

const sourceImageSchema = z
  .object({
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
    base64: z.string().min(1).max(MAX_SOURCE_IMAGE_BASE64),
    fileName: z.string().trim().min(1).max(255)
  })
  .strict()

const aspectRatioSchema = z
  .string()
  .trim()
  .max(16)
  .regex(/^\d{1,2}:\d{1,2}$/, 'aspect ratio must look like 16:9')
/** `2K` is MiniMax H3's tier name; the rest are progressive-scan heights. */
const resolutionSchema = z
  .string()
  .trim()
  .max(16)
  .regex(/^(?:\d{3,4}p|[248]k|\d{3,4}x\d{3,4})$/i, 'invalid resolution')
const sizeSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^(?:\d{2,5}x\d{2,5}|\d{1,2}:\d{1,2})$/, 'size must be a dimension or ratio')

const outputTargetSchema = z
  .object({
    scope: z.enum(['session', 'project']),
    /** Absolute path; Main only accepts folders it already knows as projects. */
    projectRoot: z.string().trim().min(1).max(4_096).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.scope === 'project' && !value.projectRoot)
      context.addIssue({
        code: 'custom',
        path: ['projectRoot'],
        message: 'a project output needs a project root'
      })
    if (value.scope === 'session' && value.projectRoot)
      context.addIssue({
        code: 'custom',
        path: ['projectRoot'],
        message: 'a session output must not name a project root'
      })
  })

export const videoSessionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'invalid media session id')

export const videoGenerationRequestSchema = z
  .object({
    providerKey: providerKeySchema,
    modelId: z.string().trim().min(1).max(256),
    mode: videoModeSchema,
    prompt: z.string().trim().min(1).max(MAX_PROMPT),
    sourceImage: sourceImageSchema.optional(),
    size: sizeSchema.optional(),
    resolution: resolutionSchema.optional(),
    aspectRatio: aspectRatioSchema.optional(),
    duration: z.number().int().min(2).max(30).optional(),
    generateAudio: z.boolean().optional(),
    seed: z.number().int().min(0).max(4_294_967_295).optional(),
    resubmit: z.boolean().optional(),
    sessionId: videoSessionIdSchema.optional(),
    target: outputTargetSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.mode === 'i2v' && !value.sourceImage)
      context.addIssue({ code: 'custom', path: ['sourceImage'], message: 'image-to-video needs a source image' })
    if (value.mode === 't2v' && value.sourceImage)
      context.addIssue({ code: 'custom', path: ['sourceImage'], message: 'text-to-video must not carry a source image' })
    if (value.size && (value.resolution || value.aspectRatio))
      context.addIssue({ code: 'custom', path: ['size'], message: 'size is exclusive with resolution and aspectRatio' })
  })

export const videoOperationIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, 'invalid operation id')

export const videoTaskQuerySchema = z.object({ operationId: videoOperationIdSchema }).strict()

export const videoTaskListSchema = z
  .object({ limit: z.number().int().min(1).max(200).optional() })
  .strict()
  .optional()

/** A reference image a turn keeps: small, image-only, never a filesystem path. */
export const videoTurnImageSchema = z
  .object({
    operationId: videoOperationIdSchema,
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    base64: z.string().min(1).max(1_400_000)
  })
  .strict()

export type VideoGenerationInput = z.infer<typeof videoGenerationRequestSchema>
