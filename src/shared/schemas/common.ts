import { z } from 'zod'

/**
 * Provider key = models.json object key.
 * Must stay a single path segment (no / \\), but otherwise match real-world
 * ids: mixed case, digits, `_-.+` (e.g. `nvapi-4SasPSHM0Ilo`, `OpenAI`, `stepfun`).
 * Do NOT force lowercase — vendors use casing in ids and api-key-shaped tokens.
 */
const providerKeyRegex = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/

export const providerKeySchema = z
  .string()
  .min(1)
  .max(128)
  .regex(providerKeyRegex, 'letters, digits, . _ + - ; must start with a letter or digit')
