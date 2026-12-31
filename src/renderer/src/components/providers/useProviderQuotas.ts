import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch, type Ref } from 'vue'
import { getApi } from '@renderer/composables/useApi'
import { useProvidersStore } from '@renderer/stores/providers'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import type { ChatGptAccount, QuotaReading } from '@shared/providers/account-management'
import type { ProviderProfile } from '@shared/types/domain'

const maxConcurrentReads = 3

// Keep balance reads independent of local usage updates. A slow account should
// never hold up the rows that have already returned or launch work off-screen.
export function useProviderQuotas(selected: Ref<string>) {
  const providers = useProvidersStore()
  const accounts = useChatGptAccounts()
  const auto = ref(false)
  const readings = shallowReactive(new Map<string, QuotaReading>())
  const targets = computed(() => {
    const result = new Map<string, ProviderProfile | ChatGptAccount>()
    for (const item of providers.items) {
      if (item.supportsQuota) result.set(item.key, item)
    }
    for (const item of accounts.items) {
      if (item.status === 'authorized') result.set(item.id, item)
    }
    return result
  })
  const visibleKeys = computed(() =>
    selected.value
      ? targets.value.has(selected.value)
        ? [selected.value]
        : []
      : [...targets.value.keys()]
  )
  const pending = shallowReactive(new Set<string>())
  const reading = computed(() => visibleKeys.value.some((key) => pending.has(key)))
  const queue = new Map<string, boolean>()
  const checked = new Set<string>()
  let disposed = false

  async function read(key: string, refresh: boolean) {
    const target = targets.value.get(key)
    if (!target) return
    pending.add(key)
    const current = () => !disposed && targets.value.get(key) === target
    try {
      if (!('key' in target)) {
        await accounts.loadAllowance(key, refresh)
        return
      }
      const result = await getApi().accounts.quota(key)
      if (current() && result.provider === key) readings.set(key, result)
    } catch {
      if (current()) readings.set(key, { provider: key, status: 'failed' })
    } finally {
      pending.delete(key)
      drain()
    }
  }

  function drain() {
    if (disposed || document.hidden) return
    for (const [key, refresh] of queue) {
      if (pending.size >= maxConcurrentReads) break
      if (pending.has(key)) continue
      queue.delete(key)
      checked.add(key)
      void read(key, refresh)
    }
  }

  function schedule(refresh = false) {
    queue.clear()
    for (const key of visibleKeys.value) {
      if (refresh || !checked.has(key)) queue.set(key, refresh)
    }
    drain()
  }

  watch(targets, (next, previous) => {
    for (const [key, target] of previous) {
      if (next.get(key) === target) continue
      checked.delete(key)
      readings.delete(key)
    }
  })
  watch(visibleKeys, () => schedule())
  watch(auto, (enabled, _, cleanup) => {
    if (!enabled) return
    const timer = setInterval(() => {
      if (!document.hidden && !reading.value) schedule(true)
    }, 15 * 60_000)
    cleanup(() => clearInterval(timer))
  })
  onMounted(() => {
    document.addEventListener('visibilitychange', drain)
    schedule()
  })
  onBeforeUnmount(() => {
    disposed = true
    queue.clear()
    document.removeEventListener('visibilitychange', drain)
  })

  return {
    auto,
    readings,
    reading,
    canRefresh: computed(() => !!visibleKeys.value.length),
    refresh: () => schedule(true)
  }
}
