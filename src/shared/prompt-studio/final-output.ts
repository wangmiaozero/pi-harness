import type { PromptStudioDraft } from './types'

/**
 * The text a user pastes into the image or video tool in one go.
 *
 * Request parameters decide the shape:
 * - a JSON object of parameters becomes one complete JSON payload with the
 *   description under `prompt`, so it can be sent as-is;
 * - `--flag` parameters stay on the same line as the description, because that
 *   is how those tools read them;
 * - anything else is appended as its own line.
 */
export function composeFinalPrompt(draft: Pick<PromptStudioDraft, 'prompt' | 'params'>): string {
  const prompt = draft.prompt.trim()
  const params = draft.params.trim()
  if (!prompt) return params
  if (!params) return prompt

  const parameters = parseParameterObject(params)
  if (parameters && Object.keys(parameters).length > 0) {
    const payload: Record<string, unknown> = { prompt }
    for (const [key, value] of Object.entries(parameters)) {
      // The description we wrote wins over a duplicated key in the parameters.
      if (key === 'prompt') continue
      payload[key] = value
    }
    return JSON.stringify(payload, null, 2)
  }
  // An empty parameter object means "nothing to pass".
  if (parameters) return prompt

  return params.startsWith('--') ? `${prompt} ${params}` : `${prompt}\n\n${params}`
}

/** Parameters that are a JSON object can be merged with the description. */
function parseParameterObject(params: string): Record<string, unknown> | null {
  if (!params.startsWith('{')) return null
  for (const candidate of [params, params.replace(/,\s*}/g, '}')]) {
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      /* try the next candidate */
    }
  }
  return null
}
