<script setup lang="ts">
import { computed, defineAsyncComponent, inject, ref, shallowRef, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { CHATGPT_PROVIDER_PREFIX, type UsageReport } from '@shared/providers/account-management'
import { useChatGptAccounts } from '@renderer/stores/chatgpt-accounts'
import { readUsage } from '../providers/useTokenUsage'
import { usageReceiptAction, useUsageBilling } from '../providers/useUsageBilling'
import type { UsageReceipt } from '../providers/UsageReceiptPrinter.vue'
import NavigationTooltip from './NavigationTooltip.vue'

const UsageReceiptPrinter = defineAsyncComponent(
  () => import('../providers/UsageReceiptPrinter.vue')
)
const { t } = useI18n()
const id = useId()
const panel = inject(usageReceiptAction, null)
const accounts = useChatGptAccounts()
const loading = ref(false)
const report = shallowRef<UsageReport | null>(null)
const receipt = shallowRef<UsageReceipt>()
const { createReceipt } = useUsageBilling(report)
const label = computed(() => t(loading.value ? 'common.loading' : 'tokenUsage.printUsage'))

async function open() {
  if (loading.value || receipt.value) return
  if (panel?.value) return panel.value.open()
  loading.value = true
  try {
    const data = await readUsage()
    if (data.providers.some(({ id }) => id.startsWith(CHATGPT_PROVIDER_PREFIX))) {
      // A missing account label must not block printing the local totals.
      await accounts.load().catch(() => {})
    }
    report.value = data
    receipt.value = createReceipt()
  } catch {
    toast.error(t('providerAccounts.loadFailed'))
  } finally {
    report.value = null
    loading.value = false
  }
}
</script>

<template>
  <NavigationTooltip :label="label">
    <button
      type="button"
      data-testid="navigation-usage-receipt"
      class="receipt-button no-drag grid size-9 shrink-0 place-items-center rounded-[10px] transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--accent-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
      :aria-label="label"
      :aria-busy="loading"
      :disabled="panel?.disabled"
      aria-haspopup="dialog"
      @click="open"
    >
      <svg width="28" height="28" viewBox="0 0 28 28" stroke-linejoin="round" aria-hidden="true">
        <defs>
          <linearGradient :id="id + '-shell'" x2="0" y2="1">
            <stop stop-color="#c6c0ff" />
            <stop offset=".22" stop-color="#a59cf8" />
            <stop offset=".86" stop-color="#786ada" />
            <stop offset="1" stop-color="#584ba9" />
          </linearGradient>
          <linearGradient :id="id + '-paper'" x2="0" y2="1">
            <stop stop-color="#bbb8d6" />
            <stop offset=".34" stop-color="#fafaff" />
            <stop offset="1" stop-color="white" />
          </linearGradient>
        </defs>
        <path
          d="M2 12 5 6.5Q5.5 5.5 7 5.5H21Q22.5 5.5 23 6.5L26 12"
          fill="#dedbff"
          stroke="#675eaf"
          stroke-width="1.25"
        />
        <rect
          x="7.5"
          y="2"
          width="13"
          height="9"
          rx="1.5"
          fill="#fff"
          stroke="#8279b5"
          stroke-width="1.25"
        />
        <rect
          x="2"
          y="9"
          width="24"
          height="12"
          rx="3.5"
          :fill="`url(#${id}-shell)`"
          stroke="#514795"
          stroke-width="1.25"
        />
        <path
          d="M4 11Q4.5 10 6 10H22Q23.5 10 24 11"
          fill="none"
          stroke="#fff"
          stroke-opacity=".6"
        />
        <path d="M6 13h4" stroke="#584d9c" stroke-width="1.5" stroke-linecap="round" />
        <circle class="lamp" cx="21.5" cy="13" r="1.6" fill="#69ffcd" stroke="#433a84" />
        <rect x="5" y="16" width="18" height="3" rx="1.5" fill="#362c69" />
        <svg x="6" y="17" width="16" height="11">
          <g class="paper">
            <path
              d="M1 -3H15V9L12.7 7.5 10.3 9 8 7.5 5.7 9 3.3 7.5 1 9Z"
              :fill="`url(#${id}-paper)`"
              stroke="#625992"
              stroke-width="1.1"
            />
            <path d="M4 2h8M4 4.5h5" stroke="#8883ad" stroke-width="1.2" stroke-linecap="round" />
          </g>
        </svg>
      </svg>
    </button>
  </NavigationTooltip>
  <UsageReceiptPrinter v-if="receipt" :receipt="receipt" @close="receipt = undefined" />
</template>

<style scoped>
.receipt-button > svg {
  filter: drop-shadow(0 1px 1px #28185526);
}
.receipt-button[aria-busy='true'] .lamp {
  fill: #ffe375;
}
@media (prefers-reduced-motion: no-preference) {
  .paper {
    transform: translateY(-1.5px);
    transition: transform 180ms ease-out;
  }
  .receipt-button:enabled:is(:hover, :focus-visible) .paper {
    transform: translateY(1px);
  }
}
</style>
