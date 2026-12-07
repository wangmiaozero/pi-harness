import {
  VIDEO_PARAMETER_NAMES,
  type VideoCapabilities,
  type VideoMode,
  type VideoParameterDefaults,
  type VideoParameterFormat,
  type VideoParameterName,
  type VideoParameterOverrides,
  type VideoParameterValue
} from '@shared/video/types'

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
    typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 30
      ? null
      : 'duration must be a whole number of seconds between 2 and 30',
  generateAudio: (value) => (typeof value === 'boolean' ? null : 'generateAudio must be a boolean'),
  seed: (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0
      ? null
      : 'seed must be a non-negative integer'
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
 * parameter it does not implement — the message names the actual limit.
 */
export function validateVideoParameters(input: {
  format: VideoParameterFormat
  mode: VideoMode
  capabilities: VideoCapabilities
  values: Partial<Record<VideoParameterName, VideoParameterValue>>
}): string[] {
  const errors: string[] = []
  const { format, mode, capabilities, values } = input

  if (mode === 'i2v' && !capabilities.i2v)
    errors.push('This model is declared text-to-video only; enable image-to-video in its media settings.')
  if (mode === 't2v' && !capabilities.t2v)
    errors.push('This model is declared image-to-video only; text-to-video is disabled.')

  if (format === 'wan') {
    if (mode === 'i2v') errors.push('The DashScope wan format does not accept a local source image.')
    if (values.generateAudio !== undefined)
      errors.push('The DashScope wan format does not generate audio.')
    if (values.resolution !== undefined || values.aspectRatio !== undefined)
      errors.push('The DashScope wan format takes size (ratio or resolution), not resolution/aspectRatio.')
  }

  if (format === 'seedance') {
    if (mode === 'i2v') errors.push('The seedance format does not accept a local source image.')
    const size = values.size
    if (typeof size === 'string' && !/^(?:\d{3,4}p|\d{3,4}x\d{3,4})$/i.test(size))
      errors.push('The seedance format needs size as a resolution (e.g. 1080p).')
  }

  return errors
}
