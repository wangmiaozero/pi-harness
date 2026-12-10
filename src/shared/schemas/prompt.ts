/** Runtime schemas for Prompt Studio IPC inputs. */

import { z } from 'zod'
import { APP_LANGUAGES, type AppLocale } from '../constants/language'
import {
  MAX_PROMPT_STUDIO_PROMPT_LIMIT,
  MIN_PROMPT_STUDIO_PROMPT_LIMIT
} from '../prompt-studio/limits'
import { MAX_PROMPT_STUDIO_IMAGES, PROMPT_STUDIO_IMAGE_MIME_TYPES } from '../prompt-studio/types'
import { isBase64ImageWithinLimits } from '../workspace/image-attachments'

const MAX_DESCRIPTION = 4_000
const MAX_INSTRUCTION = 2_000
const MAX_PROMPT = 8_000
const MAX_HISTORY = 20
const MAX_HISTORY_TEXT = 4_000

const appLocaleValues = APP_LANGUAGES.filter((value): value is AppLocale => value !== 'auto')

export const appLocaleSchema = z.enum(appLocaleValues as [AppLocale, ...AppLocale[]])

/** A model slug or alias; the library lookup stays in the shared specs module. */
const modelSlugSchema = z.string().trim().min(1).max(64)

/**
 * Reference images are bounded before they reach a provider: PNG/JPEG/WebP
 * only, valid base64, 10MB decoded per image, at most six per request.
 */
const imageSchema = z
  .strictObject({
    data: z.string(),
    mimeType: z.enum(PROMPT_STUDIO_IMAGE_MIME_TYPES)
  })
  .refine(
    (value) => isBase64ImageWithinLimits(value),
    'each image must be valid base64 PNG, JPEG or WebP data of 10MB or smaller'
  )

const imagesSchema = z.array(imageSchema).max(MAX_PROMPT_STUDIO_IMAGES)

/** Writer model: provider key plus model id, both non-empty and bounded. */
const writerSchema = z.strictObject({
  providerKey: z.string().trim().min(1).max(64),
  modelId: z.string().trim().min(1).max(200)
})

const draftSchema = z.strictObject({
  prompt: z.string().max(MAX_PROMPT),
  translation: z.string().max(MAX_PROMPT),
  negative: z.string().max(MAX_INSTRUCTION),
  params: z.string().max(1_000),
  note: z.string().max(MAX_INSTRUCTION),
  reply: z.string().max(MAX_INSTRUCTION)
})

/** Per-target-model prompt ceiling; omitted falls back to the 2500 default. */
const maxPromptLengthSchema = z
  .number()
  .int()
  .min(MIN_PROMPT_STUDIO_PROMPT_LIMIT)
  .max(MAX_PROMPT_STUDIO_PROMPT_LIMIT)
  .optional()

const historySchema = z
  .array(
    z.strictObject({
      role: z.enum(['user', 'assistant']),
      text: z.string().max(MAX_HISTORY_TEXT)
    })
  )
  .max(MAX_HISTORY)

export const promptStudioGenerateSchema = z.strictObject({
  modelSlug: modelSlugSchema,
  description: z.string().trim().min(1).max(MAX_DESCRIPTION),
  targetLanguage: appLocaleSchema,
  images: imagesSchema.optional(),
  writer: writerSchema.optional(),
  maxPromptLength: maxPromptLengthSchema
})

export const promptStudioAdjustSchema = z.strictObject({
  modelSlug: modelSlugSchema,
  description: z.string().trim().max(MAX_DESCRIPTION),
  targetLanguage: appLocaleSchema,
  result: draftSchema,
  instruction: z.string().trim().min(1).max(MAX_INSTRUCTION),
  history: historySchema.optional(),
  images: imagesSchema.optional(),
  writer: writerSchema.optional(),
  maxPromptLength: maxPromptLengthSchema
})

export type PromptStudioGeneratePayload = z.infer<typeof promptStudioGenerateSchema>
export type PromptStudioAdjustPayload = z.infer<typeof promptStudioAdjustSchema>
