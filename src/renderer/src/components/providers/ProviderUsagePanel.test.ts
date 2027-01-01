// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { IpcEventListener } from '@shared/ipc/api-types'
import type { ProviderProfile } from '@shared/types/domain'
import type {
  ChatGptAccount,
  QuotaReading,
  UsageRange,
  UsageReport
} from '@shared/providers/account-management'
import { useProvidersStore } from '@renderer/stores/providers'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { i18n } from '@renderer/i18n'
import Select from '@renderer/components/ui/Select.vue'
import ProviderUsagePanel from './ProviderUsagePanel.vue'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function report(input: number): UsageReport {
  return {
    retainedRuns: 1,
    legacyRuns: 0,
    total: {
      input,
      output: 20,
      cacheRead: 10,
      cacheWrite: 5,
      estimatedCost: null,
      requests: 1,
      succeeded: 1,
      failed: 0,
      aborted: 0
    },
    availableModels: [],
    days: [],
    models: [],
    providers: []
  }
}

let view: VueWrapper
let send: IpcEventListener
const usage = vi.fn<(range: UsageRange) => Promise<UsageReport>>()
const quota = vi.fn()
const allowance = vi.fn()
const unsubscribe = vi.fn()
const completed = () => send({ sessionId: 'background', event: { type: 'message.completed' } })
const total = () => view.get('[data-testid="usage-total"]').text()
function profile(key: string, supportsQuota = true) {
  return { key, displayName: key, supportsQuota } as ProviderProfile
}
const open = (providers: ProviderProfile[] = []) => {
  const pinia = createPinia()
  useProvidersStore(pinia).items = providers
  view = mount(ProviderUsagePanel, {
    global: {
      plugins: [pinia, i18n],
      stubs: {
        UsageReceiptPrinter: {
          props: ['receipt'],
          template: '<pre data-testid="receipt-snapshot">{{ receipt }}</pre>'
        }
      }
    }
  })
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
  })
  vi.setSystemTime(new Date(2026, 6, 1, 12))
  vi.clearAllMocks()
  quota.mockReset()
  allowance.mockReset()
  usage.mockReset().mockResolvedValue(report(65))
  vi.stubGlobal('piSwitch', {
    accounts: { usage, quota, allowance },
    on(event: string, listener: IpcEventListener) {
      expect(event).toBe('harness-event')
      send = listener
      return unsubscribe
    }
  })
})

afterEach(() => {
  if (view.exists()) view.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('shows all retained usage alongside independent balances without querying old or local providers', async () => {
  const slow = deferred<QuotaReading>()
  const data = report(65)
  data.availableModels = [{ provider: 'removed', id: 'older-model' }]
  data.providers = [{ id: 'removed', usage: { ...data.total, estimatedCost: 1.25 } }]
  usage.mockResolvedValue(data)
  quota
    .mockReturnValueOnce(slow.promise)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      provider: 'ready',
      status: 'ok',
      balances: [{ currency: 'USD', available: '21.12' }]
    })
  open([profile('slow'), profile('failed'), profile('ready'), profile('local', false)])
  await flushPromises()
  expect(usage.mock.calls[0][0].start).toBe(0)
  expect(usage.mock.calls[0][0].provider).toBeUndefined()
  const rows = view.findAll('[data-testid="usage-bill"]')
  expect(rows).toHaveLength(5)
  expect(rows[0].text()).toContain('removed')
  expect(rows[0].text()).toContain('100')
  expect(rows[0].text()).toContain('1.25')
  expect(rows[2].text()).toContain(i18n.global.t('providerAccounts.quotaStatus.failed'))
  expect(rows[3].text()).toContain('21.12 USD')
  expect(rows[4].text()).toContain(i18n.global.t('providerAccounts.quotaStatus.unsupported'))
  const select = view.getComponent(Select)
  select.vm.$emit('update:modelValue', 'ready')
  await flushPromises()
  slow.resolve({ provider: 'slow', status: 'ok', balances: [{ currency: 'CNY', available: '19' }] })
  await flushPromises()
  expect(view.findAll('[data-testid="usage-bill"]')).toHaveLength(1)
  expect(view.text()).not.toContain('19 CNY')
  expect(usage.mock.calls.at(-1)?.[0].provider).toBe('ready')
  select.vm.$emit('update:modelValue', '')
  await flushPromises()
  completed()
  await vi.advanceTimersByTimeAsync(1000)
  expect(view.text()).toContain('19 CNY')
  expect(quota.mock.calls.map(([id]) => id)).toEqual(['slow', 'failed', 'ready'])
})

it('bounds concurrent reads, defers the queue when hidden and drops it on unmount', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const replies = Array.from({ length: 6 }, () => deferred<QuotaReading>())
  quota.mockImplementation((key: string) => replies[Number(key)].promise)
  open(replies.map((_, i) => profile(String(i))))
  expect(quota).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(quota).toHaveBeenCalledTimes(3)
  replies[1].resolve({ provider: '1', status: 'ok' })
  await flushPromises()
  expect(quota).toHaveBeenCalledTimes(4)
  hidden.mockReturnValue(true)
  replies[0].resolve({ provider: '0', status: 'ok' })
  await flushPromises()
  expect(quota).toHaveBeenCalledTimes(4)
  view.unmount()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  replies.forEach((entry, i) => entry.resolve({ provider: String(i), status: 'ok' }))
  await flushPromises()
  expect(quota).toHaveBeenCalledTimes(4)
})

it('includes masked subscription accounts that load later without repeating provider requests', async () => {
  quota.mockResolvedValue({ provider: 'current', status: 'ok' })
  allowance.mockResolvedValue({ windows: [{ seconds: 18000, usedPercent: 30 }] })
  open([profile('current')])
  await flushPromises()
  const accounts = useChatGptAccounts()
  accounts.maskAccounts = true
  accounts.items = ['authorized', 'expired'].map(
    (status, i) =>
      ({
        id: 'acct-' + i,
        label: 'private label',
        status,
        models: []
      }) as ChatGptAccount
  )
  await flushPromises()
  expect(allowance).toHaveBeenCalledExactlyOnceWith('acct-0')
  expect(quota).toHaveBeenCalledTimes(1)
  expect(view.text()).not.toContain('private label')
  expect(view.text()).toContain('70%')
  expect(view.findAll('[data-testid="usage-bill"]')).toHaveLength(3)
})

it('keeps a masked, filtered receipt stable when new usage arrives without extra reads', async () => {
  const account = { id: 'acct-1234', label: 'private account', status: 'expired', models: [] }
  const data = report(65)
  data.providers = [{ id: account.id, usage: data.total }]
  usage.mockResolvedValue(data)
  open()
  const accounts = useChatGptAccounts()
  accounts.maskAccounts = true
  accounts.items = [account as ChatGptAccount]
  const button = view.get('[data-testid="usage-receipt-open"]')
  expect(button.attributes('disabled')).toBeDefined()
  await flushPromises()
  const [provider, period] = view.findAllComponents(Select)
  provider.vm.$emit('update:modelValue', account.id)
  period.vm.$emit('update:modelValue', '7')
  await flushPromises()
  const reads = usage.mock.calls.length
  await button.trigger('click')
  await flushPromises()
  const snapshot = view.get('[data-testid="receipt-snapshot"]')
  const original = snapshot.text()
  expect(original).toContain('•••• 1234')
  expect(original).not.toContain(account.label)
  expect(original).not.toContain(account.id)
  expect(original).toContain(i18n.global.t('providerAccounts.range_7'))
  expect(original).toContain('100')
  expect(original).toContain('—')
  expect(usage).toHaveBeenCalledTimes(reads)
  usage.mockResolvedValue(report(165))
  completed()
  await vi.advanceTimersByTimeAsync(1000)
  expect(total()).toBe('200')
  expect(snapshot.text()).toBe(original)
  expect(quota).not.toHaveBeenCalled()
})

it('batches completed replies, ignores streaming activity and does not poll usage or quota', async () => {
  open()
  await flushPromises()
  expect(total()).toBe('100')
  for (let i = 0; i < 100; i++) send({ event: { type: 'message.started' } })
  await vi.advanceTimersByTimeAsync(16 * 60_000)
  expect(usage).toHaveBeenCalledTimes(1)
  usage.mockResolvedValue(report(165))
  for (let i = 0; i < 100; i++) completed()
  expect(usage).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(usage).toHaveBeenCalledTimes(2)
  expect(total()).toBe('200')
  completed()
  view.unmount()
  await vi.advanceTimersByTimeAsync(86_400_000)
  expect(unsubscribe).toHaveBeenCalledTimes(1)
  expect(usage).toHaveBeenCalledTimes(2)
  expect(quota).not.toHaveBeenCalled()
})

it('defers hidden updates and rolls the range forward at local midnight', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  vi.setSystemTime(new Date(2026, 6, 1, 23, 59, 59))
  open()
  completed()
  expect(usage).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  expect(usage).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(usage).toHaveBeenCalledTimes(2)
  expect(usage).toHaveBeenLastCalledWith(
    expect.objectContaining({
      start: 0,
      end: +new Date(2026, 6, 3)
    })
  )
  hidden.mockReturnValue(true)
  completed()
  completed()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(usage).toHaveBeenCalledTimes(2)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(usage).toHaveBeenCalledTimes(3)
})

it('keeps the last good total on read failure and catches up after an in-flight update', async () => {
  open()
  await flushPromises()
  const read = deferred<UsageReport>()
  usage.mockReturnValueOnce(read.promise)
  completed()
  await vi.advanceTimersByTimeAsync(1000)
  completed()
  completed()
  await vi.advanceTimersByTimeAsync(1000)
  expect(usage).toHaveBeenCalledTimes(2)
  read.reject(new Error('Unavailable'))
  await flushPromises()
  expect(view.find('[role="alert"]').exists()).toBe(true)
  expect(total()).toBe('100')
  usage.mockResolvedValue(report(265))
  await vi.advanceTimersByTimeAsync(1000)
  expect(usage).toHaveBeenCalledTimes(3)
  expect(total()).toBe('300')
  expect(view.find('[role="alert"]').exists()).toBe(false)
  expect(quota).not.toHaveBeenCalled()
})

it('waits for both custom dates and rejects a stale report for the previous period', async () => {
  const first = deferred<UsageReport>()
  usage.mockReturnValueOnce(first.promise)
  open()
  view.findAllComponents(Select)[1].vm.$emit('update:modelValue', 'custom')
  await flushPromises()
  const dates = view.findAll('input[type="date"]')
  await dates[0].setValue('2026-06-05')
  completed()
  await vi.advanceTimersByTimeAsync(1000)
  expect(usage).toHaveBeenCalledTimes(1)
  await dates[1].setValue('2026-06-06')
  await flushPromises()
  expect(usage).toHaveBeenLastCalledWith(
    expect.objectContaining({
      start: +new Date(2026, 5, 5),
      end: +new Date(2026, 5, 7)
    })
  )
  first.resolve(report(465))
  await flushPromises()
  expect(total()).toBe('100')
})

it('prints masked model rankings and retained totals without guessing a provider', async () => {
  const id = 'chatgpt-account-archived-7890'
  const data = report(65)
  data.total = { ...data.total, unclassified: 50, reasoning: 12, requests: 8 }
  data.providers = [{ id, usage: { ...report(65).total, reasoning: 12 } }]
  data.models = Array.from({ length: 7 }, (_, i) => ({
    provider: id,
    id: 'model-' + i,
    usage: { ...report(0).total, input: i === 6 ? 40 : 10, output: 0, cacheRead: 0, cacheWrite: 0 }
  }))
  data.unattributed = {
    ...report(0).total,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    unclassified: 50
  }
  usage.mockResolvedValue(data)
  open()
  useChatGptAccounts().maskAccounts = true
  await flushPromises()
  expect(total()).toBe('150')
  expect(view.get('[data-testid="usage-unclassified"]').text()).toBe('50')
  expect(view.get('[data-testid="usage-reasoning"]').text()).toBe('12')
  const bills = view.findAll('[data-testid="usage-bill"]')
  expect(bills[0].text()).toContain('•••• 7890')
  expect(bills[1].text()).toContain(i18n.global.t('tokenUsage.unattributed'))
  expect(view.text()).not.toContain(id)
  await view.get('[data-testid="usage-receipt-open"]').trigger('click')
  await flushPromises()
  const snapshot = view.get('[data-testid="receipt-snapshot"]').text()
  expect(snapshot).not.toContain(id)
  const receipt = JSON.parse(snapshot)
  expect(receipt).toMatchObject({
    tokens: '150',
    unclassified: '50',
    reasoning: '12',
    moreModels: true
  })
  expect(receipt.models).toHaveLength(6)
  expect(receipt.models[0]).toEqual({ label: 'ChatGPT · •••• 7890 / model-6', tokens: '40' })
  expect(receipt.providers[1].tokens).toBe('50')
  expect(quota).not.toHaveBeenCalled()
})

it('shows unmetered requests on both surfaces without inventing zero token counts', async () => {
  const data = report(0)
  data.total = { ...data.total, output: 0, cacheRead: 0, cacheWrite: 0, unreported: 1 }
  data.providers = [{ id: 'custom', usage: data.total }]
  usage.mockResolvedValue(data)
  open()
  await flushPromises()
  expect(total()).toBe('—')
  expect(view.get('[data-testid="usage-unreported"]').text()).toContain('1')
  expect(view.find('[data-testid="usage-trend"]').exists()).toBe(false)
  expect(view.text()).not.toContain(i18n.global.t('tokenUsage.empty'))
  await view.get('[data-testid="usage-receipt-open"]').trigger('click')
  await flushPromises()
  const receipt = JSON.parse(view.get('[data-testid="receipt-snapshot"]').text())
  expect(receipt).toMatchObject({
    tokens: '—',
    input: '—',
    output: '—',
    unreported: '1',
    requests: '1',
    cost: '—'
  })
  expect(receipt.providers[0].tokens).toBe('—')
})

it('shows regional Kimi balance separately from local costs and printable figures', async () => {
  quota.mockResolvedValue({
    provider: 'alias',
    source: 'moonshot',
    kind: 'balance',
    status: 'ok',
    checkedAt: Date.now(),
    balances: [{ currency: 'CNY', available: '49.58894' }]
  })
  open([profile('alias')])
  await flushPromises()
  expect(view.get('[data-testid="usage-bill"]').text()).toContain('49.58894 CNY')
  expect(view.text()).toContain('Kimi API')
  await view.get('[data-testid="usage-receipt-open"]').trigger('click')
  await flushPromises()
  expect(view.get('[data-testid="receipt-snapshot"]').text()).not.toContain('49.58894')
})
