import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { promptStudioMessages } from '../i18n/prompt-studio'
import { usePromptStudio } from '../features/prompt-studio/store'
import type { PromptStudioResult } from '@shared/prompt-studio/types'
import PromptStudioView from './PromptStudioView.vue'

/**
 * The copy button on a result card used to call `navigator.clipboard`, which
 * Electron denies. It must go through the desktop shell instead, so this pins
 * the IPC call rather than the browser API.
 */

const copyText = vi.fn(async () => undefined)

vi.mock('@renderer/composables/useApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@renderer/composables/useApi')>()
  return {
    ...actual,
    // Only the copy path matters here; the writer-model list is left empty.
    getApi: () =>
      ({
        system: { copyText },
        models: { list: async () => [] },
        providers: { list: async () => [] }
      }) as never
  }
})

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  messages: { 'zh-CN': { promptStudio: promptStudioMessages['zh-CN'] } }
})

const result: PromptStudioResult = {
  prompt: 'a cat on a windowsill watching the rain',
  translation: '',
  negative: '',
  params: '',
  note: '',
  reply: '',
  spec: { slug: 'generic', name: 'Generic', kind: 'image' },
  model: { providerKey: 'studio-writer', modelId: 'writer-a' }
}

async function mountView() {
  setActivePinia(createPinia())
  const studio = usePromptStudio()
  studio.result = { ...result }
  const wrapper = mount(PromptStudioView, { global: { plugins: [i18n] } })
  await flushPromises()
  return wrapper
}

describe('PromptStudioView copy', () => {
  beforeEach(() => {
    copyText.mockClear()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn() } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('copies a result card through the desktop shell, not navigator.clipboard', async () => {
    const wrapper = await mountView()
    const card = wrapper.get('[data-testid="prompt-studio-field-prompt"]')

    await card.get('button').trigger('click')
    await flushPromises()

    expect(copyText).toHaveBeenCalledExactlyOnceWith(
      'a cat on a windowsill watching the rain'
    )
    // The browser API is denied in Electron, so it must not be the primary path.
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    expect(card.get('button').attributes('aria-label')).toBe('已复制')
    wrapper.unmount()
  })

  it('still reports success when the shell call is what carried the text', async () => {
    copyText.mockRejectedValueOnce(new Error('ipc down'))
    const wrapper = await mountView()
    const card = wrapper.get('[data-testid="prompt-studio-field-prompt"]')

    await card.get('button').trigger('click')
    await flushPromises()

    // The renderer falls back to the browser API only after the shell fails.
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'a cat on a windowsill watching the rain'
    )
    expect(card.get('button').attributes('aria-label')).toBe('已复制')
    wrapper.unmount()
  })
})
