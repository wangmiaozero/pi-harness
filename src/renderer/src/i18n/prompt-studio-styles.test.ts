import { describe, expect, it } from 'vitest'
import { PROMPT_STUDIO_SPECS } from '@shared/prompt-studio/specs'
import type { AppLocale } from '@shared/constants/language'
import { promptStudioStyles, promptStyleLabel } from './prompt-studio-styles'

const LOCALES: AppLocale[] = [
  'en-US',
  'zh-CN',
  'zh-TW',
  'ja-JP',
  'ko-KR',
  'ru-RU',
  'fr-FR',
  'de-DE'
]

/**
 * The style hint under the model picker is localized. Every spec needs a label
 * in every language, otherwise the picker falls back to the canonical Chinese
 * wording in a UI that is not Chinese.
 */
describe('prompt studio style labels', () => {
  it('labels every spec in every locale', () => {
    for (const locale of LOCALES) {
      for (const spec of PROMPT_STUDIO_SPECS) {
        expect(promptStudioStyles[locale]?.[spec.slug], `${locale}/${spec.slug}`).toBeTruthy()
      }
    }
  })

  it('carries no label for a slug the library no longer has', () => {
    const slugs = new Set(PROMPT_STUDIO_SPECS.map((spec) => spec.slug))
    for (const locale of LOCALES) {
      for (const slug of Object.keys(promptStudioStyles[locale] ?? {})) {
        expect(slugs.has(slug), `${locale}/${slug}`).toBe(true)
      }
    }
  })

  it('falls back to the canonical wording for an unknown slug', () => {
    expect(promptStyleLabel('ja-JP', 'no-such-model', 'canonical')).toBe('canonical')
    expect(promptStyleLabel('ja-JP', 'veo', 'canonical')).not.toBe('canonical')
  })
})
