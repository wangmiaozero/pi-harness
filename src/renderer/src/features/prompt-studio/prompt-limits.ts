/**
 * Per-target-model prompt ceilings.
 *
 * Only overrides are stored: a model without an entry keeps the 2500 default,
 * so a later default change applies to every model the user never touched.
 * Browser storage is enough here — a ceiling is a UI preference, not config.
 */

import {
  isValidPromptStudioPromptLimit,
  resolvePromptStudioPromptLimit
} from '@shared/prompt-studio/limits'

export const PROMPT_LIMITS_STORAGE_KEY = 'pi-harness.prompt-studio.prompt-limits.v1'

export type PromptLimitOverrides = Record<string, number>

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function storage(): StorageLike | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Drop malformed entries instead of letting one bad value hide the rest. */
export function readPromptLimits(store: StorageLike | undefined = storage()): PromptLimitOverrides {
  if (!store) return {}
  try {
    const parsed: unknown = JSON.parse(store.getItem(PROMPT_LIMITS_STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const limits: PromptLimitOverrides = {}
    for (const [slug, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!slug.trim() || !isValidPromptStudioPromptLimit(value)) continue
      limits[slug] = value
    }
    return limits
  } catch {
    return {}
  }
}

export function writePromptLimits(
  limits: PromptLimitOverrides,
  store: StorageLike | undefined = storage()
): void {
  try {
    store?.setItem(PROMPT_LIMITS_STORAGE_KEY, JSON.stringify(limits))
  } catch {
    /* a full or unavailable store must not break the panel */
  }
}

/** The ceiling used for one target model: its override, else 2500. */
export function promptLimitForModel(limits: PromptLimitOverrides, slug: string): number {
  return resolvePromptStudioPromptLimit(limits[slug])
}
