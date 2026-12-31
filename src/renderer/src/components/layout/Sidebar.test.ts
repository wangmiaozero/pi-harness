// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import { toast } from 'vue-sonner'
import { i18n } from '@renderer/i18n'
import type { UsageReport } from '@shared/providers/account-management'
import Sidebar from './Sidebar.vue'

vi.mock('@renderer/stores/settings', () => ({
  useSettingsStore: () => ({
    settings: { navOrder: ['skills', 'settings', 'models', 'git', 'workspace', 'ai-sessions'] }
  })
}))
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }))
const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => {
  wrappers.forEach((wrapper) => wrapper.unmount())
  wrappers.length = 0
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
async function render(route: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }]
  })
  await router.push(route)
  const wrapper = mount(Sidebar, {
    global: {
      plugins: [router, createPinia(), i18n],
      stubs: {
        UsageReceiptPrinter: {
          props: ['receipt'],
          template: '<button data-testid="receipt" @click="$emit(\'close\')">{{ receipt }}</button>'
        }
      }
    }
  })
  wrappers.push(wrapper)
  return wrapper
}
it.each(['[]', '["git","skills"]', 'not json'])(
  'keeps Home and Models fixed despite legacy order and pin state (%s)',
  async (pins) => {
    localStorage.setItem('pi-harness.navigation-pins.v1', pins)
    const wrapper = await render('/workspace')
    expect(wrapper.findAll('nav a').map((link) => link.attributes('href'))).toEqual([
      '/workspace',
      '/images',
      '/models'
    ])
    expect(wrapper.findAll('nav a')[0]!.attributes('aria-label')).toBe(i18n.global.t('nav.home'))
    expect(wrapper.get('[data-testid="navigation-settings"]').attributes('href')).toBe('/settings')
    const links = wrapper.findAll('a')
    expect(links.map((link) => link.attributes('aria-label'))).toEqual(
      ['nav.home', 'nav.images', 'nav.models', 'nav.settings'].map((key) => i18n.global.t(key))
    )
    for (const link of links) expect(link.text()).toBe('')
  }
)
it('keeps the receipt printer and SkyDive above Settings on Home and Images', async () => {
  const wrapper = await render('/workspace')
  const trigger = '[data-testid="skydive-trigger"]'
  const button = wrapper.get(trigger).element
  const printer = wrapper.get('[data-testid="navigation-usage-receipt"]').element
  expect(printer.nextElementSibling).toBe(button)
  const settings = wrapper.get('[data-testid="navigation-settings"]').element
  expect(button.parentElement).toBe(settings.parentElement)
  expect(button.nextElementSibling).toBe(settings)
  await wrapper.vm.$router.push('/images')
  expect(wrapper.get(trigger).element).toBe(button)
  expect(wrapper.get('[data-testid="navigation-usage-receipt"]').element).toBe(printer)
})
it('reads a single local snapshot on demand, masks accounts and recovers after failure', async () => {
  const id = 'chatgpt-account-private-1234'
  const total = {
    requests: 1,
    succeeded: 1,
    failed: 0,
    aborted: 0,
    input: 65,
    output: 20,
    cacheRead: 10,
    cacheWrite: 5,
    estimatedCost: null
  }
  const data: UsageReport = {
    total,
    retainedRuns: 1,
    legacyRuns: 0,
    days: [],
    models: [],
    availableModels: [{ provider: id, id: 'fixture' }],
    providers: [{ id, usage: total }]
  }
  const usage = vi.fn().mockRejectedValueOnce(new Error('private details')).mockResolvedValue(data)
  const chatGpt = vi.fn().mockResolvedValue([{ id, label: 'private label', models: [] }])
  const quota = vi.fn()
  const allowance = vi.fn()
  localStorage.setItem('pi-harness.accounts.masked', 'true')
  vi.stubGlobal('piSwitch', { accounts: { usage, chatGpt, quota, allowance } })
  const wrapper = await render('/workspace')
  const button = wrapper.get('[data-testid="navigation-usage-receipt"]')
  expect(usage).not.toHaveBeenCalled()
  expect(chatGpt).not.toHaveBeenCalled()
  await button.trigger('click')
  await flushPromises()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(i18n.global.t('providerAccounts.loadFailed'))
  expect(wrapper.find('[data-testid="receipt"]').exists()).toBe(false)
  await Promise.all([button.trigger('click'), button.trigger('click')])
  await flushPromises()
  expect(usage).toHaveBeenCalledTimes(2)
  expect(usage).toHaveBeenLastCalledWith({
    start: 0,
    end: new Date().setHours(24, 0, 0, 0),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
  })
  const receipt = wrapper.get('[data-testid="receipt"]')
  expect(receipt.text()).toContain('•••• 1234')
  expect(receipt.text()).not.toContain('private')
  expect(receipt.text()).toContain('100')
  await receipt.trigger('click')
  await wrapper.vm.$router.push('/images')
  usage.mockResolvedValue({ ...data, total: { ...total, input: 165 } })
  await button.trigger('click')
  await flushPromises()
  expect(wrapper.get('[data-testid="receipt"]').text()).toContain('200')
  expect(usage).toHaveBeenCalledTimes(3)
  expect(quota).not.toHaveBeenCalled()
  expect(allowance).not.toHaveBeenCalled()
})
it.each(['/git', '/ai-sessions', '/skills'])('marks More active for %s', async (route) => {
  const wrapper = await render(route)
  expect(wrapper.get('[data-testid="navigation-more"]').classes()).toContain(
    'bg-[var(--bg-surface-raised)]'
  )
})
it('keeps Settings selected separately from More', async () => {
  const wrapper = await render('/settings/general')
  expect(wrapper.get('[data-testid="navigation-settings"]').classes()).toContain(
    'bg-[var(--bg-surface-raised)]'
  )
  expect(wrapper.get('[data-testid="navigation-more"]').classes()).not.toContain(
    'bg-[var(--bg-surface-raised)]'
  )
})
