import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createI18n } from 'vue-i18n'
import { i18n, messages } from './index'
import { MARKET_PACKAGE_DESCRIPTION_KEYS } from './marketplace'
import { IMAGE_ERROR_CODE_LIST, IMAGE_ERROR_CODES } from '@shared/workspace/image-error-codes'
import {
  MAX_ATTACHED_IMAGES,
  MAX_ATTACHED_IMAGE_BYTES
} from '@shared/workspace/image-attachments'
import { imageErrorMessage } from '@renderer/features/image-studio/image-errors'

function leafPaths(tree: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof value === 'string' ? [path] : leafPaths(value as Record<string, unknown>, path)
  })
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(child)
    return /\.(?:ts|vue)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [child] : []
  })
}

describe('localized copy', () => {
  it('keeps every locale message key in sync with English', () => {
    const english = leafPaths(messages['en-US']).sort()
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      expect(leafPaths(messages[locale]).sort()).toEqual(english)
    }
  })

  it('defines every image error code in every locale', () => {
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const paths = new Set(leafPaths(messages[locale]))
      const missing = IMAGE_ERROR_CODE_LIST.filter(
        (code) => !paths.has(`imageOptions.${code}`)
      )
      expect(missing).toEqual([])
    }
  })

  it('keeps the English chat validation copy identical to the main-process messages', () => {
    const english = createI18n({ legacy: false, locale: 'en-US', messages })
    expect(english.global.t('imageOptions.imagesNotArray')).toBe('images must be an array')
    expect(english.global.t('imageOptions.tooManyImages', { limit: MAX_ATTACHED_IMAGES })).toBe(
      `A message can include at most ${MAX_ATTACHED_IMAGES} images`
    )
    expect(english.global.t('imageOptions.notAnImage')).toBe('Each attachment must be an image')
    expect(
      english.global.t('imageOptions.invalidImageData', {
        maxMb: MAX_ATTACHED_IMAGE_BYTES / 1024 / 1024
      })
    ).toBe(
      `Each image must be valid base64 image data of ${MAX_ATTACHED_IMAGE_BYTES / 1024 / 1024}MB or smaller`
    )
    expect(english.global.t('imageOptions.modelUnsupported', { model: 'provider/model' })).toBe(
      'Model does not support image input: provider/model'
    )
  })

  it('falls back to the original English text when a code has no message key', () => {
    const te = vi.spyOn(i18n.global, 'te').mockReturnValue(false)
    expect(
      imageErrorMessage(
        {
          code: 'AGENT_ERROR',
          message: 'RAW PROBE TEXT',
          details: { imageError: IMAGE_ERROR_CODES.noEdit }
        },
        'fixture-model'
      )
    ).toBe('RAW PROBE TEXT')
    te.mockRestore()
  })

  it('does not ship empty localized messages', () => {
    const flatValues = (section: unknown): unknown[] =>
      Object.values(section as Record<string, unknown>).flatMap((value) =>
        value !== null && typeof value === 'object' ? flatValues(value) : [value]
      )
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const values = flatValues(messages[locale])
      expect(values.every((value) => typeof value === 'string' && value.trim().length > 0)).toBe(
        true
      )
    }
  })

  it('defines the complete Capabilities contract in every locale', () => {
    const required = [
      'capabilities.title',
      'capabilities.officialMarket',
      'capabilities.installed',
      'capabilities.skills',
      'capabilities.featured',
      'capabilities.install',
      'capabilities.update',
      'capabilities.packageCount',
      'capabilities.methodologySection',
      'capabilities.nativePiDescription',
      'capabilities.superpowersDescription',
      'capabilities.recommendedBadge',
      'capabilities.phaseUpdating',
      'capabilities.phaseUninstalling',
      'capabilities.useCaseTestDrivenDevelopment',
      'capabilities.useCaseParallelAgentWorkflow'
    ]
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const paths = new Set(leafPaths(messages[locale]))
      expect(required.filter((key) => !paths.has(key))).toEqual([])
    }
  })

  it('defines every static message key used by renderer components', () => {
    const available = new Set(leafPaths(messages['en-US']))
    const used = sourceFiles(join(process.cwd(), 'src/renderer/src')).flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return Array.from(source.matchAll(/(?:\$t|\bt)\(['"]([\w.-]+)['"]/g), (match) => match[1])
    })

    expect(used.filter((key) => !available.has(key))).toEqual([])
  })

  it('compiles npm package names in installation messages', () => {
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const instance = createI18n({ legacy: false, locale, messages })
      expect(instance.global.t('overview.installHint')).toContain('@earendil-works/pi-coding-agent')
      expect(instance.global.t('overview.installConfirm')).toContain(
        '@earendil-works/pi-coding-agent'
      )
    }
  })

  it('compiles JSON examples as literal text', () => {
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const instance = createI18n({ legacy: false, locale, messages })
      expect(instance.global.t('providers.headersPlaceholder')).toBe('{ "X-Custom": "value" }')
    }
  })

  it('localizes every marketplace package description', () => {
    const english = createI18n({ legacy: false, locale: 'en-US', messages })
    expect(Object.keys(MARKET_PACKAGE_DESCRIPTION_KEYS)).toHaveLength(21)
    for (const locale of Object.keys(messages) as Array<keyof typeof messages>) {
      const instance = createI18n({ legacy: false, locale, messages })
      for (const key of Object.values(MARKET_PACKAGE_DESCRIPTION_KEYS)) {
        expect(instance.global.te(key)).toBe(true)
        if (locale !== 'en-US') {
          expect(instance.global.t(key)).not.toBe(english.global.t(key))
        }
      }
    }
  })
})
