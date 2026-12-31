import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { UsageRange, UsageReport } from '@shared/providers/account-management'
import type { HarnessEventEnvelope } from '@shared/types/harness'
import { getApi } from '@renderer/composables/useApi'

// The rail requests one snapshot, without subscribing to the dashboard's live updates.
export function readUsage(
  range: Omit<UsageRange, 'timeZone'> = { start: 0, end: new Date().setHours(24, 0, 0, 0) }
) {
  return getApi().accounts.usage({
    ...range,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
  })
}

// Pi records usage even when this panel is closed. Only read the aggregate here.
export function useTokenUsage() {
  const period = ref('all')
  const start = ref('')
  const end = ref('')
  const usageProvider = ref('')
  const usageModel = ref('')
  const report = shallowRef<UsageReport | null>(null)
  const usageError = ref(false)
  const loading = ref(false)
  let revision = 0
  let pending = false
  let disposed = false
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  let midnight: ReturnType<typeof setTimeout> | undefined
  let unsubscribe: (() => void) | undefined

  function scheduleRefresh() {
    pending = true
    if (document.hidden || loading.value || refreshTimer !== undefined) return
    refreshTimer = setTimeout(() => void loadUsage(), 350)
  }

  async function loadUsage() {
    if (disposed) return
    const current = ++revision
    clearTimeout(refreshTimer)
    clearTimeout(midnight)
    refreshTimer = undefined
    pending = document.hidden
    if (pending) {
      loading.value = false
      return
    }

    const now = new Date()
    const custom = period.value === 'custom'
    const from = custom ? new Date(start.value + 'T00:00:00') : new Date(now)
    const to = custom ? new Date(end.value + 'T00:00:00') : new Date(now)
    if (period.value === 'all') {
      from.setTime(0)
    } else if (!custom) {
      from.setDate(from.getDate() - Number(period.value) + 1)
      from.setHours(0, 0, 0, 0)
    }
    to.setHours(24, 0, 0, 0)
    if (!custom) midnight = setTimeout(() => void loadUsage(), to.getTime() - now.getTime())

    usageError.value = false
    if (!(from < to)) {
      report.value = null
      loading.value = false
      usageError.value = Boolean(start.value && end.value)
      return
    }

    loading.value = true
    try {
      const data = await readUsage({
        start: from.getTime(),
        end: to.getTime(),
        ...(usageProvider.value ? { provider: usageProvider.value } : {}),
        ...(usageModel.value ? { modelId: usageModel.value } : {})
      })
      if (current === revision) report.value = data
    } catch {
      if (current === revision) usageError.value = true
    } finally {
      if (current === revision) {
        loading.value = false
        if (pending) scheduleRefresh()
      }
    }
  }

  function resume() {
    if (!document.hidden && pending && !loading.value) void loadUsage()
  }

  watch([period, start, end, usageProvider, usageModel], () => {
    report.value = null
    void loadUsage()
  })
  onMounted(() => {
    unsubscribe = getApi().on('harness-event', (payload) => {
      if ((payload as HarnessEventEnvelope | null)?.event?.type === 'message.completed')
        scheduleRefresh()
    })
    document.addEventListener('visibilitychange', resume)
    void loadUsage()
  })
  onBeforeUnmount(() => {
    disposed = true
    revision++
    unsubscribe?.()
    document.removeEventListener('visibilitychange', resume)
    clearTimeout(refreshTimer)
    clearTimeout(midnight)
  })

  return { period, start, end, usageProvider, usageModel, report, usageError, loading, loadUsage }
}
