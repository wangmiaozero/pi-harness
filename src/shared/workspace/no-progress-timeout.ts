/**
 * No-progress watchdog threshold, as an app setting. A busy session with no
 * Pi progress for this long is converged as a lost run; long silent commands
 * (installs, builds) legitimately exceed the default, so it is adjustable.
 */
export const NO_PROGRESS_TIMEOUT_MIN_MS = 60_000
export const NO_PROGRESS_TIMEOUT_MAX_MS = 86_400_000
export const DEFAULT_NO_PROGRESS_TIMEOUT_MS = 1_800_000

/** Missing, non-integer or out-of-range values fall back to the default. */
export function normalizeNoProgressTimeoutMs(value: unknown): number {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= NO_PROGRESS_TIMEOUT_MIN_MS &&
    value <= NO_PROGRESS_TIMEOUT_MAX_MS
  ) {
    return value
  }
  return DEFAULT_NO_PROGRESS_TIMEOUT_MS
}
