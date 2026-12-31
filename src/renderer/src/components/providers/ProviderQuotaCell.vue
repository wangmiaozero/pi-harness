<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { formatDateTime } from '@renderer/utils/format'
import Badge from '@renderer/components/ui/Badge.vue'
import { chatGptRemainingPercent, type QuotaReading } from '@shared/providers/account-management'

const props = defineProps<{
  provider: string
  source: 'api' | 'chatgpt' | 'expired' | 'unsupported' | 'history'
  quota?: QuotaReading
}>()
const { t, locale } = useI18n()
const accounts = useChatGptAccounts()
const allowance = computed(() => accounts.allowances[props.provider])
const percent = (n: number) =>
  new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 2 }).format(
    n / 100
  )
const cost = (n: number | undefined) =>
  n === undefined
    ? '—'
    : new Intl.NumberFormat(locale.value, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 6
      }).format(n)

function windowLabel(seconds: number) {
  return seconds >= 6 * 24 * 60 * 60
    ? t('providerAccounts.allowanceWindowWeek')
    : t('providerAccounts.allowanceWindowHours', { count: Math.max(1, Math.round(seconds / 3600)) })
}
</script>

<template>
  <span v-if="source === 'history'">—</span>
  <span v-else-if="source === 'unsupported'" class="text-[var(--text-secondary)]">{{
    $t('providerAccounts.quotaStatus.unsupported')
  }}</span>
  <span v-else-if="source === 'expired'">{{ $t('providerAccounts.reconnectAccount') }}</span>
  <template v-else-if="source === 'chatgpt'">
    <ul v-if="allowance?.data?.windows.length" class="space-y-1">
      <li v-for="(item, index) in allowance.data.windows" :key="index">
        {{ windowLabel(item.seconds) }} ·
        {{
          $t('providerAccounts.allowanceRemaining', {
            percent: chatGptRemainingPercent(item.usedPercent)
          })
        }}
        <span v-if="item.resetAt" class="text-[var(--text-secondary)]"
          >{{ $t('providerAccounts.quotaWindow.reset') }}
          {{ formatDateTime(item.resetAt, locale) }}</span
        >
      </li>
    </ul>
    <span v-else>{{
      $t(
        !allowance || allowance.status === 'loading'
          ? 'common.loading'
          : allowance.status === 'authorization'
            ? 'providerAccounts.reconnectAccount'
            : 'providerAccounts.allowanceUnread'
      )
    }}</span>
  </template>
  <span v-else-if="!quota" class="text-[var(--text-secondary)]">{{ $t('common.loading') }}</span>
  <div v-else class="space-y-1">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge
        v-if="
          quota.status !== 'ok' ||
          !(quota.balances?.length || quota.keyLimit || quota.windows?.length)
        "
        tone="muted"
        >{{ $t(`providerAccounts.quotaStatus.${quota.status}`) }}</Badge
      >
      <span v-for="item in quota.balances" :key="item.currency"
        >{{ item.available }} {{ item.currency }}</span
      >
      <template v-if="quota.keyLimit">
        <span>{{ $t('providerAccounts.keySpend') }} {{ cost(quota.keyLimit.usage) }}</span>
        <span>{{ $t('providerAccounts.keyCap') }} {{ cost(quota.keyLimit.limit) }}</span>
        <span>{{ $t('providerAccounts.keyRemaining') }} {{ cost(quota.keyLimit.remaining) }}</span>
        <span v-if="quota.keyLimit.resetPeriod">{{
          $t(`providerAccounts.resetPeriod.${quota.keyLimit.resetPeriod}`)
        }}</span>
      </template>
      <span
        v-if="quota.checkedAt && quota.source"
        class="basis-full text-[11px] text-[var(--text-secondary)]"
        >{{ $t(`providerAccounts.quotaSource.${quota.source}`) }} ·
        {{ formatDateTime(quota.checkedAt, locale) }}</span
      >
    </div>
    <ul v-if="quota.windows?.length" class="space-y-1 text-xs">
      <li v-for="(window, index) in quota.windows" :key="index" class="flex flex-wrap gap-2">
        <strong
          >{{ window.model }} · {{ $t(`providerAccounts.quotaWindow.${window.window}`) }}</strong
        >
        <span v-if="window.availability && window.availability !== 'limited'">
          {{ $t(`providerAccounts.quotaWindow.${window.availability}`) }}
        </span>
        <span v-else>
          {{ $t('providerAccounts.keyRemaining') }}
          {{ window.remainingPercent === undefined ? '—' : percent(window.remainingPercent) }}
        </span>
        <span>
          {{ $t('providerAccounts.quotaWindow.reset') }}
          {{ window.resetAt ? formatDateTime(window.resetAt, locale) : '—' }}
        </span>
      </li>
    </ul>
  </div>
</template>
