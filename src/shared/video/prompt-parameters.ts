/**
 * Derive video parameters from the prompt text.
 *
 * The video composer no longer exposes aspect ratio / resolution / duration
 * controls: the user describes what they want, and this parser pulls out the
 * explicit hints ("16:9", "1080p", "8 秒", "竖屏", "1280x720"). Anything it
 * cannot find stays unset and inherits the model's own defaults.
 *
 * A hint the model does not accept is dropped rather than sent: the model's
 * declared values (`models[].video.constraints` in models.json) decide, so a
 * vendor that only takes 30 seconds or 16:9 / 9:16 is never sent something else.
 */

import { isDurationAllowed, isValueAllowed } from './model-config'
import type { VideoParameterConstraints } from './types'

export interface ParsedVideoParameters {
  aspectRatio?: string
  resolution?: string
  /** Explicit width×height wins over aspectRatio/resolution (they are exclusive). */
  size?: string
  duration?: number
}

export interface VideoPromptMatch {
  key: keyof ParsedVideoParameters
  value: string
}

const ASPECT_WORDS: Array<{ pattern: RegExp; value: string }> = [
  { pattern: /竖屏|竖向|竖版|手机竖|portrait|vertical/i, value: '9:16' },
  { pattern: /横屏|横向|横版|宽屏|宽银幕|宽画幅|landscape|horizontal|widescreen|ultrawide/i, value: '16:9' },
  { pattern: /方形|正方形|square/i, value: '1:1' },
  { pattern: /超宽|超宽银幕|cinematic/i, value: '21:9' },
  { pattern: /经典比例|classic/i, value: '4:3' }
]

/** `4k` is a marketing size; the APIs speak in progressive scan heights. */
const RESOLUTION_WORDS: Array<{ pattern: RegExp; value: string }> = [
  { pattern: /\b8\s*k\b/i, value: '4320p' },
  { pattern: /\b4\s*k\b/i, value: '2160p' },
  { pattern: /\b2\s*k\b/i, value: '1440p' }
]

function clampDuration(value: number, constraints: VideoParameterConstraints | undefined): number | undefined {
  if (!Number.isFinite(value)) return undefined
  const rounded = Math.round(value)
  return isDurationAllowed(rounded, constraints?.duration) ? rounded : undefined
}

function parseDuration(
  text: string,
  constraints: VideoParameterConstraints | undefined
): number | undefined {
  // "8s", "8 sec", "8 seconds", "8 秒", "8秒钟", "时长 8 秒"
  const english = /\b(\d{1,2}(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/i.exec(text)
  if (english) {
    const value = clampDuration(Number(english[1]), constraints)
    if (value !== undefined) return value
  }
  const chinese = /(\d{1,2})\s*(?:秒钟|秒|s(?![a-z]))/i.exec(text)
  if (chinese) {
    const value = clampDuration(Number(chinese[1]), constraints)
    if (value !== undefined) return value
  }
  return undefined
}

function parseSize(
  text: string,
  constraints: VideoParameterConstraints | undefined
): string | undefined {
  const match = /(\d{3,4})\s*[x×*]\s*(\d{3,4})/.exec(text)
  if (!match) return undefined
  const value = `${match[1]}x${match[2]}`
  return isValueAllowed(value, constraints?.size) ? value : undefined
}

function parseResolution(
  text: string,
  constraints: VideoParameterConstraints | undefined
): string | undefined {
  const explicit = /(\d{3,4})\s*p\b/i.exec(text)
  if (explicit) {
    const value = `${explicit[1]}p`
    return isValueAllowed(value, constraints?.resolution) ? value : undefined
  }
  for (const entry of RESOLUTION_WORDS) {
    if (entry.pattern.test(text) && isValueAllowed(entry.value, constraints?.resolution))
      return entry.value
  }
  return undefined
}

function parseAspectRatio(
  text: string,
  constraints: VideoParameterConstraints | undefined
): string | undefined {
  const explicit = /(\d{1,2})\s*[:：]\s*(\d{1,2})/.exec(text)
  if (explicit) {
    const width = Number(explicit[1])
    const height = Number(explicit[2])
    const value = `${width}:${height}`
    if (width >= 1 && height >= 1 && width <= 99 && height <= 99)
      return isValueAllowed(value, constraints?.aspectRatio) ? value : undefined
  }
  for (const entry of ASPECT_WORDS) {
    if (entry.pattern.test(text) && isValueAllowed(entry.value, constraints?.aspectRatio))
      return entry.value
  }
  return undefined
}

export function parseVideoPrompt(
  prompt: string,
  constraints?: VideoParameterConstraints
): ParsedVideoParameters {
  if (!prompt.trim()) return {}
  const text = prompt.normalize('NFKC')
  const size = parseSize(text, constraints)
  const duration = parseDuration(text, constraints)
  if (size)
    return {
      size,
      ...(duration !== undefined ? { duration } : {})
    }
  const aspectRatio = parseAspectRatio(text, constraints)
  const resolution = parseResolution(text, constraints)
  return {
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(resolution ? { resolution } : {}),
    ...(duration !== undefined ? { duration } : {})
  }
}

/** The same parse, flattened for the read-only chips shown above the composer. */
export function videoPromptMatches(parsed: ParsedVideoParameters): VideoPromptMatch[] {
  const matches: VideoPromptMatch[] = []
  if (parsed.aspectRatio) matches.push({ key: 'aspectRatio', value: parsed.aspectRatio })
  if (parsed.resolution) matches.push({ key: 'resolution', value: parsed.resolution })
  if (parsed.size) matches.push({ key: 'size', value: parsed.size })
  if (parsed.duration !== undefined) matches.push({ key: 'duration', value: String(parsed.duration) })
  return matches
}
