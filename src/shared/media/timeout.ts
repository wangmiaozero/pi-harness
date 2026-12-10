/**
 * Paid media request timeouts.
 *
 * One model-level setting covers both image generation and the video
 * create/status calls, because a slow relay holds both the same way: the
 * request is queued upstream and answers long after the default window. A
 * download keeps its own, longer window — it transfers bytes, it does not wait
 * on a vendor queue.
 */

/** A create call that has not answered by now is reported as "unknown". */
export const DEFAULT_MEDIA_TIMEOUT_MS = 300_000
export const MIN_MEDIA_TIMEOUT_MS = 5_000
/** Ceiling for a hand-edited metadata value; the form allows up to 600s. */
export const MAX_MEDIA_TIMEOUT_MS = 600_000

/**
 * First positive candidate wins: the model's own setting, then the provider's,
 * then the default. Values above the ceiling are clamped instead of trusted,
 * because metadata can be edited outside the app.
 */
export function resolveMediaTimeoutMs(
  ...candidates: Array<number | null | undefined>
): number {
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0)
      return Math.min(value, MAX_MEDIA_TIMEOUT_MS)
  }
  return DEFAULT_MEDIA_TIMEOUT_MS
}
