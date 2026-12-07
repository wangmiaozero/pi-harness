/**
 * Derive video parameters from the prompt text.
 *
 * The video composer no longer exposes aspect ratio / resolution / duration
 * controls: the user describes what they want, and this parser pulls out the
 * explicit hints ("16:9", "1080p", "8 秒", "竖屏", "1280x720"). Anything it
 * cannot find stays unset and inherits the model's own defaults.
 */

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

const DURATION_MIN = 2
const DURATION_MAX = 30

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

function clampDuration(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined
  const rounded = Math.round(value)
  if (rounded < DURATION_MIN || rounded > DURATION_MAX) return undefined
  return rounded
}

function parseDuration(text: string): number | undefined {
  // "8s", "8 sec", "8 seconds", "8 秒", "8秒钟", "时长 8 秒"
  const english = /\b(\d{1,2}(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/i.exec(text)
  if (english) {
    const value = clampDuration(Number(english[1]))
    if (value !== undefined) return value
  }
  const chinese = /(\d{1,2})\s*(?:秒钟|秒|s(?![a-z]))/i.exec(text)
  if (chinese) {
    const value = clampDuration(Number(chinese[1]))
    if (value !== undefined) return value
  }
  return undefined
}

function parseSize(text: string): string | undefined {
  const match = /(\d{3,4})\s*[x×*]\s*(\d{3,4})/.exec(text)
  if (!match) return undefined
  return `${match[1]}x${match[2]}`
}

function parseResolution(text: string): string | undefined {
  const explicit = /(\d{3,4})\s*p\b/i.exec(text)
  if (explicit) return `${explicit[1]}p`
  for (const entry of RESOLUTION_WORDS) {
    if (entry.pattern.test(text)) return entry.value
  }
  return undefined
}

function parseAspectRatio(text: string): string | undefined {
  const explicit = /(\d{1,2})\s*[:：]\s*(\d{1,2})/.exec(text)
  if (explicit) {
    const width = Number(explicit[1])
    const height = Number(explicit[2])
    if (width >= 1 && height >= 1 && width <= 99 && height <= 99) return `${width}:${height}`
  }
  for (const entry of ASPECT_WORDS) {
    if (entry.pattern.test(text)) return entry.value
  }
  return undefined
}

export function parseVideoPrompt(prompt: string): ParsedVideoParameters {
  if (!prompt.trim()) return {}
  const text = prompt.normalize('NFKC')
  const size = parseSize(text)
  const duration = parseDuration(text)
  if (size)
    return {
      size,
      ...(duration !== undefined ? { duration } : {})
    }
  const aspectRatio = parseAspectRatio(text)
  const resolution = parseResolution(text)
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
