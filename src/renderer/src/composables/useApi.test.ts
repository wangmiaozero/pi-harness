import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@renderer/i18n'
import { getErrorMessage } from './useApi'

const initialLocale = i18n.global.locale.value

afterEach(() => {
  i18n.global.locale.value = initialLocale
})

describe('getErrorMessage', () => {
  it('explains a missing folder in the current language', () => {
    i18n.global.locale.value = 'en-US'
    const error = {
      code: 'PATH_DENIED',
      message: 'Path does not exist or cannot be resolved',
      details: { target: '/projects/macshot', reason: 'not-found' }
    }
    expect(getErrorMessage(error)).toBe(
      'This folder or file no longer exists: /projects/macshot. It may have been moved or deleted.'
    )
    i18n.global.locale.value = 'zh-CN'
    expect(getErrorMessage(error)).toBe(
      '文件夹或文件已不存在：/projects/macshot。它可能已被移动或删除。'
    )
  })

  it('keeps other path errors unchanged', () => {
    expect(
      getErrorMessage({
        code: 'PATH_DENIED',
        message: 'Path is outside the allowed workspace roots',
        details: { target: '/elsewhere' }
      })
    ).toBe('Path is outside the allowed workspace roots')
  })
})
