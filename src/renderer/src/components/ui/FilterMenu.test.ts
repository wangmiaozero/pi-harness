import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import FilterMenu from './FilterMenu.vue'

const OPTIONS = [
  { value: 'vision', label: 'Vision' },
  { value: 'tools', label: 'Tools' }
]

function mountHost(initial: string[] = []) {
  return mount(
    defineComponent({
      components: { FilterMenu },
      setup() {
        return { value: ref(initial), OPTIONS }
      },
      template: `
        <FilterMenu
          v-model="value"
          label="Filter by capability"
          clear-label="Clear capability filter"
          :options="OPTIONS"
          test-id="filter"
        />
      `
    }),
    { attachTo: document.body, global: { stubs: { teleport: true } } }
  )
}

async function openMenu(wrapper: ReturnType<typeof mountHost>) {
  await wrapper.get('[data-testid="filter"]').trigger('click')
  expect(wrapper.get('[data-testid="filter"]').attributes('aria-expanded')).toBe('true')
}

describe('FilterMenu', () => {
  it('keeps the panel open while several capabilities are toggled', async () => {
    const wrapper = mountHost()
    await openMenu(wrapper)

    await wrapper.get('[data-testid="filter-vision"]').trigger('click')
    await wrapper.get('[data-testid="filter-tools"]').trigger('click')

    expect(wrapper.get('[data-testid="filter"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[data-testid="filter-vision"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="filter-tools"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="filter"]').text()).toContain('2')

    await wrapper.get('[data-testid="filter-tools"]').trigger('click')
    expect(wrapper.get('[data-testid="filter-tools"]').attributes('aria-checked')).toBe('false')
    expect(wrapper.get('[data-testid="filter"]').text()).toContain('1')
  })

  it('clears every selected capability and hides the clear action', async () => {
    const wrapper = mountHost(['vision'])
    await openMenu(wrapper)

    await wrapper.get('[data-testid="filter-clear"]').trigger('click')

    expect(wrapper.get('[data-testid="filter"]').text()).not.toMatch(/\d/)
    expect(wrapper.find('[data-testid="filter-clear"]').exists()).toBe(false)
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const wrapper = mountHost()
    await openMenu(wrapper)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="filter"]').attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(wrapper.get('[data-testid="filter"]').element)
    wrapper.unmount()
  })
})
