// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { reactive } from 'vue'
import { i18n } from '@renderer/i18n'
import type { SeasonalThemeOffer } from '@shared/market/types'
import { startupAnimationVisible } from '@renderer/startup'
import { springAnimal } from '@renderer/utils/spring-festival'
import SeasonalOffer from './SeasonalThemeOffer.vue'

const api = vi.hoisted(() => ({
  offer: vi.fn<() => Promise<SeasonalThemeOffer | null>>(),
  install: vi.fn<(name: string) => Promise<void>>(),
  installed: new Set<string>()
}))
const store = vi.hoisted(() => ({
  settings: null as null | {
    mascotStyle: string
    mascotUnlocked: boolean
    customSkinId: string | null
  },
  patch: vi.fn(),
  unlockMascot: vi.fn(async () => true)
}))

vi.mock('@renderer/composables/useApi', () => ({
  getApi: () => ({ seasonal: api, market: api })
}))
vi.mock('@renderer/market/catalog', () => ({
  reloadInstalledCatalog: async () => ({
    themes: Array.from(api.installed, (packId) => ({ packId }))
  })
}))
vi.mock('@renderer/stores/settings', () => ({ useSettingsStore: () => store }))

const wrappers: VueWrapper[] = []
async function mountOffer(mascotStyle = 'office', customSkinId: string | null = null) {
  store.settings = reactive({ mascotStyle, mascotUnlocked: true, customSkinId })
  store.patch.mockImplementation(async (partial: object) => Object.assign(store.settings!, partial))
  const wrapper = mount(SeasonalOffer, { global: { plugins: [i18n] }, attachTo: document.body })
  wrappers.push(wrapper)
  await flushPromises()
}

const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = async (id: string) => {
  find(id)!.click()
  await flushPromises()
}

beforeEach(() => {
  startupAnimationVisible.value = false
  api.installed = new Set(['christmas', 'spring-of-the-goat', 'snowy-spring-festival'])
  api.install.mockImplementation(async (name) => {
    api.installed.add(name.replace('@piharness/theme-', ''))
  })
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
})
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
  vi.clearAllMocks()
  store.patch.mockReset()
  startupAnimationVisible.value = true
})

describe('seasonal theme offer', () => {
  it('updates the zodiac on a running or resumed window outside the offer period', async () => {
    api.offer.mockResolvedValue(null)
    vi.setSystemTime(new Date(2027, 11, 31, 23, 59))
    await mountOffer()
    expect(springAnimal.value).toBe('goat')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(springAnimal.value).toBe('monkey')
    vi.setSystemTime(new Date(2029, 0, 1))
    window.dispatchEvent(new Event('focus'))
    expect(springAnimal.value).toBe('rooster')
    expect(store.patch).not.toHaveBeenCalled()
  })

  it('switches to Christmas only on confirmation and never reopens on the same launch', async () => {
    api.offer.mockResolvedValue('christmas')
    await mountOffer()
    expect(find('christmas-theme-offer')).not.toBeNull()
    expect(store.patch).not.toHaveBeenCalled()
    await click('christmas-theme-accept')
    expect(store.unlockMascot).toHaveBeenCalledWith('1024')
    expect(store.patch).toHaveBeenCalledWith({
      mascotStyle: 'christmasSnowman',
      customSkinId: null
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(find('christmas-theme-offer')).toBeNull()
  })

  it('skips Christmas when active but not when covered by a custom skin', async () => {
    api.offer.mockResolvedValue('christmas')
    await mountOffer('christmasSnowman')
    expect(find('christmas-theme-offer')).toBeNull()
    await mountOffer('christmasSnowman', 'custom')
    expect(find('christmas-theme-offer')).not.toBeNull()
  })

  it.each(['christmas', 'springFestival'] as const)(
    'offers %s after a decline on the next opening only',
    async (kind) => {
      const prefix = kind === 'christmas' ? 'christmas' : 'spring'
      api.offer.mockResolvedValue(kind)
      await mountOffer()
      await click(prefix + '-theme-decline')
      await vi.advanceTimersByTimeAsync(120_000)
      expect(find(prefix + '-theme-offer')).toBeNull()
      expect(store.patch).not.toHaveBeenCalled()
      wrappers.pop()!.unmount()
      await mountOffer()
      expect(find(prefix + '-theme-offer')).not.toBeNull()
    }
  )

  it('waits for startup, then handles the calendar changing in a running window', async () => {
    startupAnimationVisible.value = true
    api.offer.mockResolvedValue('christmas')
    await mountOffer()
    expect(api.offer).not.toHaveBeenCalled()
    startupAnimationVisible.value = false
    await flushPromises()
    expect(find('christmas-theme-offer')).not.toBeNull()
    api.offer.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(find('christmas-theme-offer')).toBeNull()
    api.offer.mockResolvedValue('springFestival')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(find('spring-theme-offer')).not.toBeNull()
    api.offer.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(find('spring-theme-offer')).toBeNull()
  })

  it.each(['springOfTheGoat', 'snowySpringFestival'])(
    'allows an explicit switch to %s without another download',
    async (style) => {
      api.offer.mockResolvedValue('springFestival')
      await mountOffer('office', 'custom')
      expect(find('spring-theme-offer')!.querySelectorAll('img')).toHaveLength(2)
      await click('spring-theme-' + style)
      expect(store.patch).not.toHaveBeenCalled()
      await click('spring-theme-accept')
      expect(store.patch).toHaveBeenCalledExactlyOnceWith({
        mascotStyle: style,
        customSkinId: null
      })
      expect(api.install).not.toHaveBeenCalled()
      expect(find('spring-theme-offer')).toBeNull()
    }
  )

  it('still presents the choice if one of the spring themes is active', async () => {
    api.offer.mockResolvedValue('springFestival')
    await mountOffer('snowySpringFestival')
    expect(find('spring-theme-snowySpringFestival')).toHaveProperty('checked', true)
    expect(find('spring-theme-accept')).toHaveProperty('disabled', true)
    await click('spring-theme-springOfTheGoat')
    await click('spring-theme-accept')
    expect(store.settings?.mascotStyle).toBe('springOfTheGoat')
  })

  it('only reinstalls on explicit request and leaves the original theme intact on failure', async () => {
    api.offer.mockResolvedValue('springFestival')
    api.installed.delete('snowy-spring-festival')
    api.install.mockRejectedValueOnce(new Error('offline'))
    await mountOffer()
    await click('spring-theme-snowySpringFestival')
    expect(api.install).not.toHaveBeenCalled()
    await click('spring-theme-accept')
    expect(api.install).toHaveBeenCalledExactlyOnceWith('@piharness/theme-snowy-spring-festival')
    expect(store.patch).not.toHaveBeenCalled()
    expect(document.querySelector('[role=alert]')).not.toBeNull()
    await click('spring-theme-accept')
    expect(store.settings?.mascotStyle).toBe('snowySpringFestival')
  })
})
