// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { h, ref, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { i18n } from '@renderer/i18n'
import ChatCodeBlock from './ChatCodeBlock.vue'
import { codeColors } from './code-colors'

it('preserves literal source, including tags, and leaves unknown or very large blocks alone', async () => {
  const text = 'const x: string = "<img src=x>"\n  // <script>\n'
  const spans = await codeColors(text, 'ts')
  expect(spans?.map((s) => s.text).join('')).toBe(text)
  expect(spans).toContainEqual({ text: 'const', classes: 'tok-keyword' })
  expect(await codeColors(text, 'unknown-lang')).toBeUndefined()
  expect(await codeColors(text.repeat(800), 'ts')).toBeUndefined()
})

it('defers highlighting during streaming and copies all lines from a collapsed preview', async () => {
  const source = Array.from({ length: 24 }, (_, i) => 'const line' + i + ' = "<i>"').join('\n')
  const streaming = ref(true)
  const enabled = ref(true)
  const copyText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('piSwitch', { system: { copyText } })
  const view = mount(ChatCodeBlock, {
    props: { language: 'ts', __node: ['pre', {}, ['code', {}, source]] },
    slots: { default: () => h('code', source) },
    global: {
      plugins: [i18n],
      provide: { 'chat-markdown-streaming': streaming, 'chat-code-colors': enabled }
    }
  })
  try {
    expect(view.findAll('.tok-keyword')).toHaveLength(0)
    streaming.value = false
    await nextTick()
    await vi.dynamicImportSettled()
    await flushPromises()
    expect(view.findAll('.tok-keyword')).toHaveLength(20)
    await view.get('[data-testid="copy-message-code"]').trigger('click')
    expect(copyText).toHaveBeenCalledExactlyOnceWith(source)
    await view.get('[data-testid="toggle-message-code"]').trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()
    expect(view.findAll('.tok-keyword')).toHaveLength(24)
    expect(view.get('pre code').element.textContent).toBe(source)
    expect(view.find('pre i').exists()).toBe(false)
    enabled.value = false
    await nextTick()
    expect(view.findAll('.tok-keyword')).toHaveLength(0)
    expect(view.get('pre code').element.textContent).toBe(source)
  } finally {
    view.unmount()
    vi.unstubAllGlobals()
  }
})
