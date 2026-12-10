/**
 * Prompt Studio prompt-length ceiling.
 *
 * Each target model has its own ceiling because vendors accept very different
 * prompt lengths. Every model starts at the same default; a stored per-model
 * override replaces it, and the writer model is told the number so it does not
 * overshoot.
 */

/** Every target model starts here; the user may override it per model. */
export const DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT = 2500
export const MIN_PROMPT_STUDIO_PROMPT_LIMIT = 100
/** Matches the prompt field ceiling the IPC schema accepts. */
export const MAX_PROMPT_STUDIO_PROMPT_LIMIT = 8_000

/** Vendors count characters, not UTF-16 units: one emoji is one character. */
export function promptCharacterLength(text: string): number {
  return Array.from(text).length
}

/** An unusable or missing override falls back to the default. */
export function resolvePromptStudioPromptLimit(override?: number | null): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0)
    return Math.min(
      Math.max(Math.round(override), MIN_PROMPT_STUDIO_PROMPT_LIMIT),
      MAX_PROMPT_STUDIO_PROMPT_LIMIT
    )
  return DEFAULT_PROMPT_STUDIO_PROMPT_LIMIT
}

/** Only stored values in range survive; a bad draft never becomes a limit. */
export function isValidPromptStudioPromptLimit(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_PROMPT_STUDIO_PROMPT_LIMIT &&
    value <= MAX_PROMPT_STUDIO_PROMPT_LIMIT
  )
}
