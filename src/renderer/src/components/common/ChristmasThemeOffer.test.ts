import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive } from 'vue'
import { i18n } from '@renderer/i18n'
import ChristmasThemeOffer from './ChristmasThemeOffer.vue'

const api = vi.hoisted(() => ({
  christmasOffer: vi.fn<() => Promise<boolean>>(),
  answerChristmasOffer: vi.fn<() => Promise<void>>(async () => undefined)
}))
const store = vi.hoisted(() => ({
  settings: null as null | { mascotStyle: string; mascotUnlocked: boolean; customSkinId: string | null },
  patch: vi.fn(),
  unlockMascot: vi.fn(async () => true)
}))

vi.mock('@renderer/composables/useApi', () => ({
  getApi: () => ({ seasonal: api })
}))
vi.mock('@renderer/market/catalog', () => ({ reloadInstalledCatalog: vi.fn(async () => undefined) }))
vi.mock('@renderer/stores/settings', () => ({ useSettingsStore: () => store }))

const wrappers: VueWrapper[] = []

async function mountOffer(settings = { mascotStyle: 'office', mascotUnlocked: true, customSkinId: null }) {
  store.settings = reactive({ ...settings })
  store.patch.mockImplementation(async (partial: object) => Object.assign(store.settings!, partial))
  store.unlockMascot.mockImplementation(async () => {
    store.settings!.mascotUnlocked = true
    return true
  })
  const wrapper = mount(ChristmasThemeOffer, { global: { plugins: [i18n] }, attachTo: document.body })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

const offer = () => document.querySelector('[data-testid="christmas-theme-offer"]')
const click = (id: string) =>
  (document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement).click()

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
  api.christmasOffer.mockReset()
  api.answerChristmasOffer.mockClear()
  store.patch.mockReset()
  store.unlockMascot.mockReset()
})

describe('ChristmasThemeOffer', () => {
  it('switches to the Christmas theme when the user accepts', async () => {
    api.christmasOffer.mockResolvedValue(true)
    await mountOffer()
    expect(offer()).not.toBeNull()

    click('christmas-theme-accept')
    await flushPromises()

    expect(store.unlockMascot).toHaveBeenCalledWith('1024')
    expect(store.patch).toHaveBeenCalledWith({
      mascotStyle: 'christmasSnowman',
      customSkinId: null
    })
    expect(api.answerChristmasOffer).toHaveBeenCalledOnce()
    expect(offer()).toBeNull()
  })

  it('keeps the current theme and records the answer when the user declines', async () => {
    api.christmasOffer.mockResolvedValue(true)
    await mountOffer()

    click('christmas-theme-decline')
    await flushPromises()

    expect(store.patch).not.toHaveBeenCalled()
    expect(api.answerChristmasOffer).toHaveBeenCalledOnce()
    expect(offer()).toBeNull()
  })

  it('stays hidden when there is no offer or the theme is already in use', async () => {
    api.christmasOffer.mockResolvedValue(false)
    await mountOffer()
    expect(offer()).toBeNull()

    api.christmasOffer.mockResolvedValue(true)
    await mountOffer({ mascotStyle: 'christmasSnowman', mascotUnlocked: true, customSkinId: null })
    expect(api.christmasOffer).toHaveBeenCalledOnce()
    expect(offer()).toBeNull()
    expect(api.answerChristmasOffer).not.toHaveBeenCalled()
  })

  it('shows the invitation when it becomes available while the window stays open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    api.christmasOffer.mockResolvedValue(false)
    await mountOffer()
    expect(offer()).toBeNull()

    api.christmasOffer.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(60_000)
    await flushPromises()

    expect(offer()).not.toBeNull()
  })
})
