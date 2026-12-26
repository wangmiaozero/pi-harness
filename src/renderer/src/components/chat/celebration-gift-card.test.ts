// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { i18n } from '@renderer/i18n'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import CelebrationGiftCard from './CelebrationGiftCard.vue'

type GiftApi = PiSwitchAPI['celebrationGift']
const api = vi.hoisted(() => ({
  get: vi.fn<GiftApi['get']>(),
  generate: vi.fn<GiftApi['generate']>(),
  save: vi.fn<GiftApi['save']>()
}))

vi.mock('@renderer/composables/useApi', () => ({
  callApi: <T>(fn: () => Promise<T>) => fn(),
  getApi: () => ({ celebrationGift: api })
}))

const greeting = { title: 'Paper comet', note: 'Here’s to the ideas you make real.' }
const wrappers: VueWrapper[] = []

async function mountCard() {
  const wrapper = mount(CelebrationGiftCard, {
    props: { occasion: 'birthday', message: 'Happy birthday, Pi-Harness! Can I open a mystery box?' },
    global: { plugins: [i18n] },
    attachTo: document.body
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  api.get.mockReset()
  api.generate.mockReset()
  api.save.mockReset()
})

describe('CelebrationGiftCard', () => {
  it('unboxes the gift with fireworks and removes them when the show ends', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    api.get.mockResolvedValue(null)
    api.generate.mockResolvedValue(greeting)
    const wrapper = await mountCard()

    const card = wrapper.get('[data-testid="celebration-gift"]')
    const art = wrapper.get('[data-testid="celebration-gift-art"]')
    expect(art.attributes('data-open')).toBe('false')
    expect(card.attributes('data-unboxing')).toBe('false')

    await wrapper.get('[data-testid="celebration-gift-open"]').trigger('click')
    expect(card.attributes('data-unboxing')).toBe('true')
    expect(art.attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="celebration-gift-fireworks"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="celebration-gift-note"]').text()).toBe(greeting.note)

    await flushPromises()
    expect(wrapper.find('[data-testid="celebration-gift-fireworks"]').exists()).toBe(false)
    expect(card.attributes('data-unboxing')).toBe('true')
  })

  it('opens the gift without unboxing motion or fireworks when reduced motion is on', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
    api.get.mockResolvedValue(null)
    api.generate.mockResolvedValue(greeting)
    const wrapper = await mountCard()

    await wrapper.get('[data-testid="celebration-gift-open"]').trigger('click')
    expect(wrapper.get('[data-testid="celebration-gift"]').attributes('data-unboxing')).toBe('false')
    expect(wrapper.get('[data-testid="celebration-gift-art"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="celebration-gift-fireworks"]').exists()).toBe(false)
  })

  it('shows a collected keepsake already opened without replaying the unboxing', async () => {
    api.get.mockResolvedValue({
      ...greeting,
      id: 'PH-0801-0A1B2C3D',
      collectedAt: '2026-08-01T00:00:00.000Z'
    })
    const wrapper = await mountCard()

    expect(api.generate).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="celebration-gift-art"]').attributes('data-open')).toBe('true')
    expect(wrapper.get('[data-testid="celebration-gift"]').attributes('data-unboxing')).toBe('false')
    expect(wrapper.find('[data-testid="celebration-gift-open"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="celebration-gift-collected"]').exists()).toBe(true)
  })
})
