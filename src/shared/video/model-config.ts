/**
 * A model's video configuration.
 *
 * The configuration lives in Pi's own `models.json`, on the model entry it
 * belongs to (`models[].video`), so a relay model that the provider's model
 * list never returns is configured exactly like an imported one. Older builds
 * kept the same block in Pi-Harness metadata; that copy is still read when
 * models.json has no `video` block yet, and is left untouched otherwise.
 *
 * Nothing here is per-vendor: every rule comes from the model's own block, and
 * an absent block falls back to a shared default.
 */

import {
  DEFAULT_VIDEO_DURATION_MAX,
  DEFAULT_VIDEO_DURATION_MIN,
  type VideoModelConfig,
  type VideoModelMedia,
  type VideoNumberConstraint,
  type VideoParameterConstraints,
  type VideoStringConstraint
} from './types'

type LegacyVideoSource =
  | {
      media?: VideoModelMedia
      t2v?: boolean
      i2v?: boolean
    }
  | undefined
  | null

/** models.json wins; the legacy metadata copy only fills what it has. */
export function mergeVideoModelConfig(
  fromConfig: VideoModelConfig | null | undefined,
  legacy?: LegacyVideoSource
): VideoModelConfig | undefined {
  const base = legacy?.media ?? undefined
  const capabilities = {
    ...(legacy?.t2v === undefined ? {} : { t2v: legacy.t2v }),
    ...(legacy?.i2v === undefined ? {} : { i2v: legacy.i2v })
  }
  if (!fromConfig && !base && !Object.keys(capabilities).length) return undefined
  return {
    ...capabilities,
    ...(base ?? {}),
    ...(fromConfig ?? {})
  }
}

/** Reads back only what the writer manages; the rest of the block is preserved. */
const MEDIA_KEYS = [
  'protocol',
  'timeoutMs',
  'maxPromptLength',
  'generationDefaults',
  'overrides',
  'customJson',
  'openaiReference',
  'constraints'
] as const

export function videoMediaFromConfig(config: VideoModelConfig | undefined): VideoModelMedia {
  const media: VideoModelMedia = {}
  if (!config) return media
  for (const key of MEDIA_KEYS) {
    const value = config[key]
    if (value !== undefined) (media as Record<string, unknown>)[key] = value
  }
  return media
}

/**
 * The capabilities a model declares for itself. `undefined` means "not
 * declared", which lets the catalog-name heuristic decide; a declared pair is
 * authoritative even when both modes are off.
 */
export function declaredVideoCapabilities(
  config: VideoModelConfig | undefined
): { t2v: boolean; i2v: boolean } | undefined {
  if (!config) return undefined
  if (config.t2v === undefined && config.i2v === undefined) return undefined
  return { t2v: config.t2v === true, i2v: config.i2v === true }
}

export interface DurationBounds {
  min: number
  max: number
  /** Exact accepted values when the model lists them. */
  values: number[]
}

export function durationBounds(constraint: VideoNumberConstraint | undefined): DurationBounds {
  const values = (constraint?.values ?? []).filter(
    (value) => Number.isInteger(value) && value > 0
  )
  const min = constraint?.min ?? (values.length ? Math.min(...values) : DEFAULT_VIDEO_DURATION_MIN)
  const max = constraint?.max ?? (values.length ? Math.max(...values) : DEFAULT_VIDEO_DURATION_MAX)
  return { min, max, values }
}

/**
 * Whether this model takes that many seconds. A model with an explicit value
 * list accepts only those values; otherwise the declared range decides.
 */
export function isDurationAllowed(value: number, constraint: VideoNumberConstraint | undefined): boolean {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) return false
  const { min, max, values } = durationBounds(constraint)
  if (values.length) return values.includes(value)
  return value >= min && value <= max
}

/** Case-insensitive membership for string values such as `16:9` or `720p`. */
export function isValueAllowed(
  value: string,
  constraint: VideoStringConstraint | undefined
): boolean {
  const values = constraint?.values ?? []
  if (!values.length) return true
  const needle = value.trim().toLowerCase()
  return values.some((candidate) => candidate.trim().toLowerCase() === needle)
}

/**
 * The same rule for any parameter name. A parameter the model does not
 * constrain accepts what the shared value schema accepts.
 */
export function isParameterAllowed(
  name: 'duration' | 'aspectRatio' | 'resolution' | 'size',
  value: string | number,
  constraints: VideoParameterConstraints | undefined
): boolean {
  if (!constraints) return true
  if (name === 'duration')
    return typeof value === 'number' && isDurationAllowed(value, constraints.duration)
  return typeof value === 'string' && isValueAllowed(value, constraints[name])
}
