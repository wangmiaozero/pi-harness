import {
  VIDEO_PARAMETER_NAMES,
  DEFAULT_VIDEO_DURATION_MAX,
  DEFAULT_VIDEO_DURATION_MIN,
  type VideoCapabilities,
  type VideoMode,
  type VideoParameterConstraints,
  type VideoParameterDefaults,
  type VideoParameterName,
  type VideoParameterOverrides,
  type VideoParameterValue,
  type VideoProtocolId
} from '@shared/video/types'
import { durationBounds, isParameterAllowed } from '@shared/video/model-config'

export type VideoParameterSource = 'default' | 'model' | 'call'

export interface ResolvedVideoParameters {
  values: Partial<Record<VideoParameterName, VideoParameterValue>>
  sources: Partial<Record<VideoParameterName, VideoParameterSource>>
  omitted: VideoParameterName[]
}

export interface ParameterResolution {
  resolution: ResolvedVideoParameters
  errors: string[]
}

const VALUE_SCHEMAS: Record<VideoParameterName, (value: VideoParameterValue) => string | null> = {
  size: (value) =>
    typeof value === 'string' && /^(?:\d{2,5}x\d{2,5}|\d{1,2}:\d{1,2})$/.test(value)
      ? null
      : 'size must be a dimension (1280x720) or a ratio (16:9)',
  resolution: (value) =>
    typeof value === 'string' && /^(?:\d{3,4}p|[248]k|\d{3,4}x\d{3,4})$/i.test(value)
      ? null
      : 'resolution must look like 720p, 2K or 1920x1080',
  aspectRatio: (value) =>
    typeof value === 'string' && /^\d{1,2}:\d{1,2}$/.test(value)
      ? null
      : 'aspect ratio must look like 16:9',
  duration: (value) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= DEFAULT_VIDEO_DURATION_MIN &&
    value <= DEFAULT_VIDEO_DURATION_MAX
      ? null
      : `duration must be a whole number of seconds between ${DEFAULT_VIDEO_DURATION_MIN} and ${DEFAULT_VIDEO_DURATION_MAX}`,
  generateAudio: (value) => (typeof value === 'boolean' ? null : 'generateAudio must be a boolean'),
  seed: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0
      ? null
      : 'seed must be a non-negative integer'
}

/**
 * What one model accepts. The message names the model's own values, so a
 * vendor that only takes 30 seconds says so instead of repeating a shared
 * default the model does not follow.
 */
function constraintError(
  name: VideoParameterName,
  value: VideoParameterValue,
  constraints: VideoParameterConstraints
): string | null {
  if (name === 'duration') {
    if (typeof value !== 'number' || isParameterAllowed('duration', value, constraints)) return null
    const bounds = durationBounds(constraints.duration)
    return bounds.values.length
      ? `duration must be one of ${bounds.values.join(', ')} for this model`
      : `duration must be between ${bounds.min} and ${bounds.max} for this model`
  }
  if (name !== 'aspectRatio' && name !== 'resolution' && name !== 'size') return null
  if (typeof value !== 'string' || isParameterAllowed(name, value, constraints)) return null
  const values = constraints[name]?.values ?? []
  return values.length
    ? `${name} must be one of ${values.join(', ')} for this model`
    : null
}

/**
 * Priority: model defaults ← model overrides ← call arguments.
 * A call argument can never undo an explicit `omit`; that is a configuration
 * error the user must see instead of silently sending a rejected parameter.
 */
export function resolveVideoParameters(input: {
  defaults?: VideoParameterDefaults
  overrides?: VideoParameterOverrides
  call: Partial<Record<VideoParameterName, VideoParameterValue | undefined>>
}): ParameterResolution {
  const values: ResolvedVideoParameters['values'] = {}
  const sources: ResolvedVideoParameters['sources'] = {}
  const omitted: VideoParameterName[] = []
  const errors: string[] = []

  for (const name of VIDEO_PARAMETER_NAMES) {
    const override = input.overrides?.[name]
    if (override?.mode === 'omit') {
      omitted.push(name)
      continue
    }
    if (override?.mode === 'override') {
      values[name] = override.value
      sources[name] = 'model'
      continue
    }
    const fallback = input.defaults?.[name]
    if (fallback !== undefined) {
      values[name] = fallback
      sources[name] = 'default'
    }
  }

  for (const name of VIDEO_PARAMETER_NAMES) {
    const value = input.call[name]
    if (value === undefined) continue
    if (omitted.includes(name)) {
      // Asking for silence is exactly what omitting the parameter sends, so a
      // composer that always states its switch must not fail on such a model.
      if (name === 'generateAudio' && value === false) continue
      errors.push(`${name} is disabled for this model`)
      continue
    }
    values[name] = value
    sources[name] = 'call'
  }

  if (values.size !== undefined && (values.resolution !== undefined || values.aspectRatio !== undefined)) {
    errors.push('size is exclusive with resolution and aspectRatio')
  }

  for (const name of VIDEO_PARAMETER_NAMES) {
    const value = values[name]
    if (value === undefined) continue
    const problem = VALUE_SCHEMAS[name](value)
    if (problem) errors.push(problem)
  }

  return { resolution: { values, sources, omitted }, errors }
}

/**
 * Protocol-level constraints. Capability flags cannot make a protocol accept a
 * request it does not implement — the message names the actual limit.
 *
 * The protocol is the only routing choice: there is no separate request format,
 * so every rule below is a property of the vendor API itself.
 */
export function validateVideoParameters(input: {
  protocol: VideoProtocolId
  mode: VideoMode
  capabilities: VideoCapabilities
  values: Partial<Record<VideoParameterName, VideoParameterValue>>
  /** Accepted values declared by this model; absent means "no restriction". */
  constraints?: VideoParameterConstraints
}): string[] {
  const errors: string[] = []
  const { protocol, mode, capabilities, constraints } = input

  if (constraints) {
    for (const name of VIDEO_PARAMETER_NAMES) {
      const value = input.values[name]
      if (value === undefined) continue
      const problem = constraintError(name, value, constraints)
      if (problem) errors.push(problem)
    }
  }

  if (mode === 'i2v' && !capabilities.i2v)
    errors.push('This model is declared text-to-video only; enable image-to-video in its media settings.')
  if (mode === 't2v' && !capabilities.t2v)
    errors.push('This model is declared image-to-video only; text-to-video is disabled.')

  // Stability's video API only animates a supplied frame; there is no
  // text-to-video endpoint to fall back to.
  if (protocol === 'stability' && mode === 't2v')
    errors.push('The Stability video API only animates a source image; text-to-video is unavailable.')

  return errors
}
