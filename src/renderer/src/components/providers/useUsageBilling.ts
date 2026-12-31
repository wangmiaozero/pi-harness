import { computed, ref, type InjectionKey, type Ref, type ShallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { useProvidersStore } from '@renderer/stores/providers'
import {
  CHATGPT_PROVIDER_PREFIX,
  usageTokens as tokens,
  type UsageReport,
  type UsageTotals
} from '@shared/providers/account-management'
import type { UsageReceipt } from './UsageReceiptPrinter.vue'

// The mounted billing panel owns the current filters and its preview.
export const usageReceiptAction: InjectionKey<
  ShallowRef<{ open: () => void; disabled: boolean } | undefined>
> = Symbol('usage-receipt-action')

type BillingSource = 'api' | 'unsupported' | 'chatgpt' | 'expired' | 'history'

export function useUsageBilling(report: Ref<UsageReport | null>, usageProvider = ref('')) {
  const { t, locale } = useI18n()
  const providers = useProvidersStore()
  const accounts = useChatGptAccounts()
  const numberFormat = computed(() => new Intl.NumberFormat(locale.value))
  const number = (n: number) => numberFormat.value.format(n)
  const formatTokens = (row: UsageTotals) =>
    !tokens(row) && row.requests ? '—' : number(tokens(row))
  const currency = computed(
    () =>
      new Intl.NumberFormat(locale.value, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 6
      })
  )
  const cost = (n: number | null) => (n === null ? '—' : currency.value.format(n))
  function historyLabel(id: string) {
    return accounts.maskAccounts && id.startsWith(CHATGPT_PROVIDER_PREFIX)
      ? `ChatGPT · •••• ${id.slice(-4)}`
      : id
  }
  const sources = computed(() => {
    const rows = new Map<string, { label: string; source: BillingSource }>()
    for (const item of providers.items) {
      rows.set(item.key, {
        label: item.displayName,
        source: item.supportsQuota ? 'api' : 'unsupported'
      })
    }
    for (const item of accounts.items) {
      rows.set(item.id, {
        label: `ChatGPT · ${accounts.displayLabel(item)}`,
        source: item.status === 'expired' ? 'expired' : 'chatgpt'
      })
    }
    // Keep usage from providers that are no longer configured, without contacting them.
    function addHistory(id: string) {
      if (id && !rows.has(id)) rows.set(id, { label: historyLabel(id), source: 'history' })
    }
    for (const { provider } of report.value?.availableModels ?? []) addHistory(provider)
    for (const { id } of report.value?.providers ?? []) addHistory(id)
    addHistory(usageProvider.value)
    return rows
  })
  const bills = computed(() => {
    const usageById = new Map(report.value?.providers.map(({ id, usage }) => [id, usage]))
    const rows = [...sources.value]
      .filter(([id]) => !usageProvider.value || usageProvider.value === id)
      .map(([id, item]) => ({ id, ...item, usage: usageById.get(id) }))
      .sort((a, b) => (b.usage ? tokens(b.usage) : 0) - (a.usage ? tokens(a.usage) : 0))
    if (!usageProvider.value && report.value?.unattributed) {
      rows.push({
        id: '',
        label: t('tokenUsage.unattributed'),
        source: 'history',
        usage: report.value.unattributed
      })
    }
    return rows
  })
  const modelRows = computed(() =>
    (report.value?.models ?? [])
      .map(({ provider, id, usage }) => ({
        provider: provider
          ? (sources.value.get(provider)?.label ?? historyLabel(provider))
          : t('tokenUsage.unattributed'),
        id,
        usage
      }))
      .sort((a, b) => tokens(b.usage) - tokens(a.usage))
  )

  function createReceipt(range = t('tokenUsage.allTime'), model = ''): UsageReceipt | undefined {
    if (!report.value) return
    // Freeze the displayed figures while new replies keep updating the live dashboard.
    const { total } = report.value
    const provider = usageProvider.value
    const breakdown =
      tokens(total) > (total.unclassified ?? 0) || (!total.requests && !tokens(total))
    const models = model ? [] : modelRows.value.slice(0, 6)
    return {
      issued: new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(new Date()),
      range,
      provider: sources.value.get(provider)?.label ?? t('tokenUsage.allProviders'),
      model,
      requests: number(total.requests),
      input: breakdown ? number(total.input) : '—',
      output: breakdown ? number(total.output) : '—',
      cacheRead: breakdown ? number(total.cacheRead) : '—',
      cacheWrite: breakdown ? number(total.cacheWrite) : '—',
      unclassified: total.unclassified ? number(total.unclassified) : '',
      reasoning: total.reasoning ? number(total.reasoning) : '',
      unreported: total.unreported ? number(total.unreported) : '',
      tokens: formatTokens(total),
      cost: cost(total.estimatedCost),
      models: models.map(({ provider: label, id, usage }) => ({
        label: provider ? id : `${label} / ${id}`,
        tokens: formatTokens(usage)
      })),
      moreModels: modelRows.value.length > models.length,
      providers: provider
        ? []
        : bills.value.flatMap(({ label, usage }) =>
            usage ? [{ label, tokens: formatTokens(usage), cost: cost(usage.estimatedCost) }] : []
          )
    }
  }

  return { sources, bills, modelRows, tokens, formatTokens, number, cost, createReceipt }
}
