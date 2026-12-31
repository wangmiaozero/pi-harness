// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { i18n } from '@renderer/i18n'
import ComposerModelPicker from './ComposerModelPicker.vue'

const wrappers: VueWrapper[] = []

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  document.body.innerHTML = ''
})

const OPTIONS = [
  { value: 'nvidia/minimax-m3', label: 'MiniMax M3', group: 'NVIDIA' },
  { value: 'nvidia/glm-5.2', label: 'GLM 5.2', group: 'NVIDIA' },
  { value: 'openai/gpt-5', label: 'GPT-5', group: 'OpenAI' }
]

function mountPicker(thinking = 'medium') {
  const wrapper = mount(ComposerModelPicker, {
    attachTo: document.body,
    props: {
      model: 'nvidia/minimax-m3',
      thinking,
      options: OPTIONS
    },
    global: { plugins: [i18n] }
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('ComposerModelPicker', () => {
  it('opens vendor flyout then searchable models with a thinking slider', async () => {
    const wrapper = mountPicker()
    expect(wrapper.get('button').text()).toContain('MiniMax M3')
    expect(wrapper.get('button').attributes('title')).toBe('NVIDIA / MiniMax M3 · medium')

    await wrapper.get('button').trigger('click')
    const vendors = Array.from(
      document.body.querySelectorAll<HTMLElement>('[data-select-cascade-group]')
    )
    expect(vendors.map((vendor) => vendor.dataset.selectCascadeGroup)).toEqual(['NVIDIA', 'OpenAI'])
    expect(document.body.querySelector('[role="listbox"]')?.textContent).toContain('MiniMax M3')
    expect(document.body.querySelector('[data-testid="composer-thinking-slider"]')).toBeTruthy()
    expect(document.body.textContent).toContain(
      String(i18n.global.t('workspace.thinkingIntensity'))
    )
    expect(document.body.textContent).toContain('medium')
    expect(document.body.textContent).toContain(String(i18n.global.t('workspace.thinkingFaster')))

    vendors[1]?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[role="listbox"]')?.textContent).toContain('GPT-5')
    expect(document.body.querySelector('[role="listbox"]')?.textContent).not.toContain('MiniMax M3')
  })

  it('offers a borderless ghost trigger while keeping the outlined default', async () => {
    const wrapper = mountPicker()
    expect(wrapper.get('button').classes()).toContain('border')
    await wrapper.setProps({ ghost: true })
    const trigger = wrapper.get('button')
    expect(trigger.classes()).not.toContain('border')
    expect(trigger.classes()).toContain('bg-transparent')
    expect(trigger.classes()).toContain('hover:bg-[var(--bg-hover)]')
    expect(trigger.text()).toContain('MiniMax M3')
  })

  it('offers Fast only on models that support it and reports the toggle', async () => {
    const wrapper = mountPicker()
    const fastButton = () =>
      document.body.querySelector<HTMLButtonElement>('[data-testid="composer-fast-mode"]')
    await wrapper.get('button').trigger('click')
    expect(fastButton()).toBeNull()

    await wrapper.setProps({
      model: 'openai/gpt-5',
      options: OPTIONS.map((option) =>
        option.value === 'openai/gpt-5' ? { ...option, fast: true } : option
      )
    })
    expect(fastButton()?.getAttribute('aria-pressed')).toBe('false')
    fastButton()!.click()
    expect(wrapper.emitted('update:fast')).toEqual([[true]])

    await wrapper.setProps({ fast: true })
    expect(fastButton()?.getAttribute('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-testid="composer-fast-indicator"]').exists()).toBe(true)
    expect(wrapper.get('button').attributes('title')).toContain(
      String(i18n.global.t('workspace.fastMode'))
    )
  })

  it('shows the current model ID when a historical model is absent from the catalog', async () => {
    const wrapper = mountPicker()
    await wrapper.setProps({ model: 'zhipu/glm-5.3-flash', options: [] })
    expect(wrapper.get('[data-testid="composer-model-name"]').text()).toBe('glm-5.3-flash')
    expect(wrapper.get('button').attributes('title')).toBe('zhipu / glm-5.3-flash · medium')
    await wrapper.setProps({ model: 'openrouter/vendor/model' })
    expect(wrapper.get('[data-testid="composer-model-name"]').text()).toBe('vendor/model')
    await wrapper.setProps({ model: '' })
    expect(wrapper.get('button').text()).toBe(i18n.global.t('workspace.model'))
    expect(wrapper.get('button').text()).not.toContain('medium')
  })

  it('shows unavailable models with a reason but cannot select them', async () => {
    const wrapper = mountPicker()
    await wrapper.setProps({
      options: [
        {
          value: 'vendor-restricted/model',
          label: 'Restricted model',
          group: 'Local provider',
          disabled: true,
          description: 'Free model access is restricted'
        }
      ]
    })
    await wrapper.get('button').trigger('click')
    const option = document.body.querySelector<HTMLButtonElement>('[role="option"]')!
    expect(option.disabled).toBe(true)
    expect(option.textContent).toContain('Free model access is restricted')
    option.click()
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('update:model')).toBeUndefined()
  })

  it('filters models and closes both panels after a pick, restoring trigger focus', async () => {
    const wrapper = mountPicker()
    await wrapper.get('button').trigger('click')

    const search = document.body.querySelector<HTMLInputElement>(
      '[data-testid="composer-model-search"]'
    )
    expect(search).toBeTruthy()
    search!.value = 'glm'
    search!.dispatchEvent(new Event('input', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[role="listbox"]')?.textContent).toContain('GLM 5.2')
    expect(document.body.querySelector('[role="listbox"]')?.textContent).not.toContain('MiniMax M3')

    const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find(
      (element) => element.textContent?.includes('GLM 5.2')
    )
    option?.click()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('update:model')).toEqual([['nvidia/glm-5.2']])
    expect(document.body.querySelector('[data-testid="composer-model-panel"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="composer-vendor-panel"]')).toBeNull()
    expect(document.activeElement).toBe(wrapper.get('button').element)
  })

  it('loops Tab across providers and models, skipping disabled options without a slider', async () => {
    const wrapper = mountPicker()
    await wrapper.setProps({
      showThinking: false,
      options: [OPTIONS[0], { ...OPTIONS[1], disabled: true }, OPTIONS[2]]
    })
    await wrapper.get('button').trigger('click')
    const first = document.querySelector<HTMLButtonElement>('[data-select-cascade-group]')!
    const last = document.querySelector<HTMLButtonElement>('[role="option"]:enabled')!
    const tab = (shiftKey = false) =>
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
    last.focus()
    expect(last.dispatchEvent(tab())).toBe(false)
    expect(document.activeElement).toBe(first)
    expect(first.dispatchEvent(tab(true))).toBe(false)
    expect(document.activeElement).toBe(last)
    expect(last.dispatchEvent(tab(true))).toBe(true)
  })

  it('returns focus to the trigger before Escape removes the open panels', async () => {
    const wrapper = mountPicker()
    const trigger = wrapper.get('button')
    await trigger.trigger('click')
    document.querySelector<HTMLElement>('[data-testid="composer-thinking-slider"]')?.focus()
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await wrapper.vm.$nextTick()

    expect(document.body.querySelector('[data-testid="composer-model-panel"]')).toBeNull()
    expect(document.activeElement).toBe(trigger.element)
  })
})
