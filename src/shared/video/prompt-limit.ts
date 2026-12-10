/**
 * Video prompt length limits.
 *
 * Vendors validate the prompt when the task is created, which means an
 * over-long prompt is paid for before it is rejected ("prompt: size must be
 * between 0 and 2500"). The app therefore refuses the request itself, and uses
 * a model-level override only when the vendor's own ceiling differs.
 */

/** Every video model starts here; a model may override it in its metadata. */
export const DEFAULT_VIDEO_PROMPT_LIMIT = 2500
export const MIN_VIDEO_PROMPT_LIMIT = 100
export const MAX_VIDEO_PROMPT_LIMIT = 60_000

/** Vendors count characters, not UTF-16 units: one emoji is one character. */
export function videoPromptLength(prompt: string): number {
  return Array.from(prompt).length
}

/**
 * `null` means "no limit": only video models carry one, and a model that
 * metadata marks without a video capability is never checked here.
 */
export function resolveVideoPromptLimit(
  override: number | null | undefined,
  isVideoModel: boolean
): number | null {
  if (!isVideoModel) return null
  if (typeof override === 'number' && Number.isFinite(override) && override > 0)
    return Math.min(Math.max(override, MIN_VIDEO_PROMPT_LIMIT), MAX_VIDEO_PROMPT_LIMIT)
  return DEFAULT_VIDEO_PROMPT_LIMIT
}
