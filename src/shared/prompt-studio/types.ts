/**
 * Prompt Studio — model-native prompt writing for image and video models.
 *
 * The library is a data set (not code): each entry carries the rules of one
 * model's prompt syntax. The renderer lists the entries; only main reads the
 * guidance text and puts it into the writer model's system prompt.
 */

export const PROMPT_SPEC_KINDS = ['any', 'image', 'video'] as const

/** Raster formats every chat model with vision support accepts. */
export const PROMPT_STUDIO_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export type PromptStudioImageMime = (typeof PROMPT_STUDIO_IMAGE_MIME_TYPES)[number]

/** Reference images per request; keeps one prompt's token cost bounded. */
export const MAX_PROMPT_STUDIO_IMAGES = 6

/** One reference image; `data` is raw base64 with no `data:` prefix. */
export interface PromptStudioImage {
  data: string
  mimeType: PromptStudioImageMime
}

/** `any` = syntax that does not depend on the media type (generic fallback). */
export type PromptSpecKind = (typeof PROMPT_SPEC_KINDS)[number]

/**
 * How well the entry's rules are sourced. The spec library marks every claim this
 * way, so "we could not verify this" never gets handed to the writer model as a
 * rule, and never reaches the user as one either.
 */
export const PROMPT_SPEC_VERIFICATIONS = [
  'official',
  'platform',
  'inferred',
  'community',
  'external'
] as const

export type PromptSpecVerification = (typeof PROMPT_SPEC_VERIFICATIONS)[number]

export interface PromptModelSpec {
  /** Stable identifier used by IPC; lower-case, dash separated. */
  slug: string
  /** Display name, never translated (official model name). */
  name: string
  /** Other names the user may type (compared lower-case). */
  aliases: string[]
  kind: PromptSpecKind
  /** One-line summary of the prompt style (source routing table wording). */
  style: string
  /** Source level of the guidance text. */
  verification: PromptSpecVerification
  /** Facts the source explicitly does not establish; never state them as rules. */
  unverified: string[]
  /** Model-native rules handed to the writer model verbatim. */
  guidance: string
}

/** Everything one generated prompt can carry. Empty strings mean "not applicable". */
export interface PromptStudioDraft {
  prompt: string
  translation: string
  negative: string
  /** One-line JSON object of the request parameters the model supports, or "". */
  params: string
  note: string
  reply: string
}

export interface PromptStudioResult extends PromptStudioDraft {
  spec: { slug: string; name: string; kind: PromptSpecKind }
  /** The chat model that wrote the prompt, shown as result metadata. */
  model: { providerKey: string; modelId: string }
}

export interface PromptStudioMessage {
  role: 'user' | 'assistant'
  text: string
}

/** The chat model that writes the prompt (the target spec is a separate choice). */
export interface PromptStudioWriterModel {
  providerKey: string
  modelId: string
}

export interface PromptStudioGenerateInput {
  /** Model spec slug or one of its aliases. */
  modelSlug: string
  description: string
  targetLanguage: string
  /** Reference images shown to the writer model. */
  images?: PromptStudioImage[]
  /** Chat model that writes the prompt; omitted means the active chat model. */
  writer?: PromptStudioWriterModel
  /** Prompt character ceiling for this target model; omitted means 2500. */
  maxPromptLength?: number
}

export interface PromptStudioAdjustInput extends PromptStudioGenerateInput {
  result: PromptStudioDraft
  instruction: string
  history?: PromptStudioMessage[]
}
