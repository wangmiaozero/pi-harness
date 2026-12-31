<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  inject,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
  watchEffect
} from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  Boxes,
  Coins,
  Layers3,
  ListFilter,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  ExternalLink
} from '@lucide/vue'
import { findProviderPreset } from '@shared/constants/provider-presets'
import UsageCharts from './UsageCharts.vue'
import type { UsageReceipt } from './UsageReceiptPrinter.vue'
import ProviderMark from './ProviderMark.vue'
import { useTokenUsage } from './useTokenUsage'
import { getApi } from '@renderer/composables/useApi'
import { usageReceiptAction, useUsageBilling } from './useUsageBilling'
import { useProvidersStore } from '@renderer/stores/providers'
import { useProviderQuotas } from './useProviderQuotas'
import ProviderQuotaCell from './ProviderQuotaCell.vue'
import Button from '@renderer/components/ui/Button.vue'
import Select from '@renderer/components/ui/Select.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'

const UsageReceiptPrinter = defineAsyncComponent(() => import('./UsageReceiptPrinter.vue'))
const receipt = shallowRef<UsageReceipt>()
const { t, locale } = useI18n()
const providers = useProvidersStore()
const { period, start, end, usageProvider, usageModel, report, usageError, loading, loadUsage } =
  useTokenUsage()
const { sources, bills, modelRows, tokens, formatTokens, number, cost, createReceipt } =
  useUsageBilling(report, usageProvider)
const detailsOpen = ref(false)
const confirmClear = ref(false)
const clearing = ref(false)
const { auto, readings, reading, canRefresh, refresh } = useProviderQuotas(usageProvider)

const icons = computed(
  () => new Map(providers.items.map((item) => [item.key, findProviderPreset(item)?.id ?? item.key]))
)
const providerOptions = computed(() => [
  { value: '', label: t('tokenUsage.allProviders') },
  ...Array.from(sources.value, ([value, { label }]) => ({ value, label }))
])
const usageModelOptions = computed(() => [
  { value: '', label: t('providerAccounts.allModels') },
  ...[
    ...new Set(
      report.value?.availableModels
        .filter((model) => !usageProvider.value || model.provider === usageProvider.value)
        .map((model) => model.id) ?? []
    )
  ].map((id) => ({ value: id, label: id }))
])
const maxTokens = computed(() =>
  Math.max(1, ...(report.value?.days.map(({ usage }) => tokens(usage)) ?? []))
)
const maxCost = computed(() =>
  Math.max(0.000001, ...(report.value?.days.map(({ usage }) => usage.estimatedCost ?? 0) ?? []))
)

const totalTokens = computed(() => (report.value ? tokens(report.value.total) : 0))
const expanded = ref(false)
const expandButton = ref<InstanceType<typeof Button>>()
const share = (n: number) => (totalTokens.value ? (n / totalTokens.value) * 100 : 0)
const percent = computed(
  () => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 })
)
const stats = computed(() => [
  {
    icon: Layers3,
    label: t('tokenUsage.title'),
    value: totalTokens.value ? number(totalTokens.value) : '—',
    color: 'var(--accent)'
  },
  {
    icon: Activity,
    label: t('tokenUsage.requests'),
    value: report.value?.total.requests ? number(report.value.total.requests) : '—',
    color: 'var(--success)'
  },
  {
    icon: Boxes,
    label: t('tokenUsage.models'),
    value: report.value?.models.length ? number(report.value.models.length) : '—',
    color: 'var(--syntax-property)'
  },
  {
    icon: Coins,
    label: t('providerAccounts.metrics.cost'),
    value: cost(report.value?.total.estimatedCost ?? null),
    color: 'var(--warning)'
  }
])

const receiptDisabled = computed(() => !report.value || usageError.value)
function previewReceipt() {
  if (receiptDisabled.value) return
  const range =
    period.value === 'custom'
      ? `${start.value} – ${end.value}`
      : period.value === 'all'
        ? t('tokenUsage.allTime')
        : t(`providerAccounts.range_${period.value}`)
  receipt.value = createReceipt(range, usageModel.value)
}

const railAction = inject(usageReceiptAction, null)
if (railAction) {
  watchEffect(() => {
    railAction.value = { open: previewReceipt, disabled: receiptDisabled.value }
  })
  onScopeDispose(() => {
    railAction.value = undefined
  })
}

function onKey(event: KeyboardEvent) {
  if (
    event.key === 'Escape' &&
    !event.defaultPrevented &&
    !confirmClear.value &&
    !receipt.value &&
    !document.querySelector('[role="listbox"]')
  )
    expanded.value = false
}
watch(
  expanded,
  (open, _, cleanup) => {
    // Moving the board between the page and body drops keyboard focus.
    expandButton.value?.$el.focus({ preventScroll: true })
    if (!open) return
    document.addEventListener('keydown', onKey)
    cleanup(() => document.removeEventListener('keydown', onKey))
  },
  { flush: 'post' }
)

function resetFilters() {
  usageProvider.value = ''
  usageModel.value = ''
}

async function clearUsage() {
  clearing.value = true
  try {
    await getApi().accounts.clearUsage()
    confirmClear.value = false
    detailsOpen.value = false
    report.value = null
    if (usageProvider.value || usageModel.value) resetFilters()
    else await loadUsage()
  } catch {
    usageError.value = true
    confirmClear.value = false
  } finally {
    clearing.value = false
  }
}
</script>

<template>
  <Teleport to="body" :disabled="!expanded">
    <section
      class="usage-board"
      :class="{ 'is-expanded': expanded }"
      data-testid="provider-usage-quota"
    >
      <header class="board-toolbar">
        <h2 class="board-title">{{ $t('tokenUsage.overview') }}</h2>
        <div class="board-filters flex flex-wrap items-center gap-2">
          <Select
            v-model="usageProvider"
            class="w-40 max-w-full"
            size="sm"
            :aria-label="$t('providers.title')"
            :options="providerOptions"
            @update:model-value="usageModel = ''"
          />
          <Select
            v-model="period"
            class="w-32"
            size="sm"
            :aria-label="$t('providerAccounts.range')"
            :options="
              ['all', '1', '7', '30', 'custom'].map((value) => ({
                value,
                label:
                  value === 'all' ? $t('tokenUsage.allTime') : $t(`providerAccounts.range_${value}`)
              }))
            "
          />
        </div>

        <div class="board-actions flex flex-wrap items-center gap-2">
          <Button
            v-if="report?.retainedRuns || usageModel || detailsOpen"
            size="sm"
            :aria-expanded="detailsOpen"
            @click="detailsOpen = !detailsOpen"
          >
            <ListFilter aria-hidden="true" class="size-3.5" />{{ $t('tokenUsage.details') }}
          </Button>
          <Button
            ref="expandButton"
            size="sm"
            :aria-pressed="expanded"
            @click="expanded = !expanded"
          >
            <component :is="expanded ? Minimize2 : Maximize2" class="size-3.5" aria-hidden="true" />
            {{ $t(expanded ? 'tokenUsage.collapse' : 'tokenUsage.expand') }}
          </Button>
        </div>
      </header>
      <div v-if="period === 'custom'" class="flex flex-wrap gap-3 text-xs">
        <label
          >{{ $t('providerAccounts.from') }}
          <input
            v-model="start"
            type="date"
            class="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        /></label>
        <label
          >{{ $t('providerAccounts.to') }}
          <input
            v-model="end"
            :min="start"
            type="date"
            class="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        /></label>
      </div>
      <div v-if="usageModel" class="flex items-center gap-2 text-xs">
        <span class="truncate">{{ usageModel }}</span>
        <Button size="sm" @click="usageModel = ''">{{ $t('common.reset') }}</Button>
      </div>
      <div v-if="usageError" role="alert" class="flex items-center gap-2 text-xs">
        {{ $t('providerAccounts.loadFailed') }}
        <Button size="sm" :loading="loading" @click="loadUsage()">{{
          $t('providerAccounts.refresh')
        }}</Button>
      </div>
      <p v-else-if="!report && loading" class="text-xs text-[var(--text-secondary)]">
        {{ $t('common.loading') }}
      </p>

      <template v-if="report">
        <div v-if="totalTokens || report.total.requests" class="board-stats">
          <article
            v-for="(stat, index) in stats"
            :key="index"
            class="board-panel metric"
            :style="{ '--metric': stat.color }"
          >
            <div>
              <h3>{{ stat.label }}</h3>
              <div class="metric-number" :data-testid="index === 0 ? 'usage-total' : undefined">
                {{ stat.value }}
              </div>
            </div>
            <span class="metric-emblem"
              ><component :is="stat.icon" aria-hidden="true" :stroke-width="1.65"
            /></span>
          </article>
        </div>
        <UsageCharts v-if="totalTokens" :report="report" :total="totalTokens" />
        <p
          v-if="report.total.unreported"
          class="board-panel px-5 py-3 text-xs text-[var(--text-secondary)]"
          data-testid="usage-unreported"
        >
          {{ $t('tokenUsage.unreported', { count: number(report.total.unreported) }) }}
        </p>
        <p
          v-else-if="!totalTokens && !report.total.requests"
          class="board-panel px-5 py-4 text-sm text-[var(--text-secondary)]"
          data-testid="usage-description"
        >
          {{ $t('tokenUsage.empty') }}
        </p>
      </template>
      <div v-if="detailsOpen && report" class="board-panel space-y-4 px-5 py-4">
        <div class="flex flex-wrap gap-2">
          <Select
            v-model="usageModel"
            class="w-52 max-w-full"
            :label="$t('providerAccounts.modelFilter')"
            :options="usageModelOptions"
          />
        </div>
        <template v-if="report.retainedRuns">
          <p v-if="report.legacyRuns" class="text-xs text-[var(--text-secondary)]">
            {{
              $t('providerAccounts.retained', {
                count: report.retainedRuns,
                legacy: report.legacyRuns
              })
            }}
          </p>
          <dl class="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
            <div
              v-for="(value, label) in {
                requests: number(report.total.requests),
                succeeded: number(report.total.succeeded),
                failed: number(report.total.failed),
                aborted: number(report.total.aborted),
                cost: cost(report.total.estimatedCost)
              }"
              :key="label"
            >
              <dt class="text-[var(--text-secondary)]">
                {{ $t(`providerAccounts.metrics.${label}`) }}
              </dt>
              <dd class="font-semibold tabular-nums">{{ value }}</dd>
            </div>
          </dl>
          <div
            v-if="report.days.length"
            class="space-y-1 border-t border-[var(--border-subtle)] pt-2 text-xs"
          >
            <h3 class="font-semibold">{{ $t('providerAccounts.trend') }}</h3>
            <div
              v-for="{ day, usage } in report.days"
              :key="day"
              class="grid grid-cols-[6rem_1fr_1fr] items-center gap-2"
            >
              <time :datetime="day">{{ day }}</time>
              <div class="relative isolate rounded bg-[var(--bg-surface)] px-2">
                <span
                  aria-hidden="true"
                  class="absolute inset-y-0 left-0 -z-10 rounded bg-[var(--accent)] opacity-20"
                  :style="{ width: (tokens(usage) / maxTokens) * 100 + '%' }"
                />
                {{ formatTokens(usage) }} {{ $t('providerAccounts.metrics.tokens') }}
              </div>
              <div class="relative isolate rounded bg-[var(--bg-surface)] px-2">
                <span
                  aria-hidden="true"
                  class="absolute inset-y-0 left-0 -z-10 rounded bg-[var(--success)] opacity-20"
                  :style="{ width: ((usage.estimatedCost ?? 0) / maxCost) * 100 + '%' }"
                />
                {{ cost(usage.estimatedCost) }}
              </div>
            </div>
          </div>
          <details v-if="report.models.length" class="text-xs">
            <summary class="cursor-pointer font-semibold">
              {{ $t('providerAccounts.byModel') }}
            </summary>
            <dl
              v-for="({ provider, id, usage }, index) in modelRows"
              :key="index"
              class="flex flex-wrap justify-between gap-2 py-1 [overflow-wrap:anywhere]"
            >
              <dt>{{ provider }} / {{ id }}</dt>
              <dd class="tabular-nums">
                {{ $t('tokenUsage.requests') }} {{ number(usage.requests) }} ·
                {{ formatTokens(usage) }} {{ $t('providerAccounts.metrics.tokens') }} ·
                {{ cost(usage.estimatedCost) }}
              </dd>
            </dl>
          </details>
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" :disabled="loading" @click="loadUsage()">
              {{ $t('providerAccounts.refresh') }}
            </Button>
            <Button size="sm" @click="confirmClear = true">
              {{ $t('providerAccounts.clearUsage') }}
            </Button>
          </div>
        </template>
      </div>
      <section class="board-panel bill-panel">
        <div class="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <h2 class="board-heading">{{ $t('tokenUsage.bills') }}</h2>
          <div class="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              :disabled="receiptDisabled"
              aria-haspopup="dialog"
              data-testid="usage-receipt-open"
              @click="previewReceipt"
            >
              <Printer :size="14" aria-hidden="true" />{{ $t('tokenUsage.receiptAction') }}
            </Button>
            <Button v-if="canRefresh" size="sm" :loading="reading" @click="refresh"
              ><RefreshCw :size="13" aria-hidden="true" />{{
                $t('providerAccounts.refreshQuota')
              }}</Button
            >
            <label
              v-if="canRefresh"
              class="flex items-center gap-2 text-xs text-[var(--text-secondary)]"
            >
              <Switch v-model="auto" :label="$t('providerAccounts.auto')" />{{
                $t('providerAccounts.auto')
              }}
            </label>
          </div>
        </div>
        <div v-if="bills.length" class="overflow-x-auto">
          <table class="w-full min-w-[730px] table-fixed text-left text-xs tabular-nums">
            <thead class="bg-[var(--bg-hover)] text-[var(--text-secondary)]">
              <tr>
                <th scope="col" class="w-[21%] py-2 pl-5 pr-2 font-medium">
                  {{ $t('providerAccounts.providerFilter') }}
                </th>
                <th scope="col" class="w-[13%] px-2 py-2 text-right font-medium">
                  {{ $t('providerAccounts.metrics.tokens') }}
                </th>
                <th scope="col" class="w-[20%] px-5 py-2 font-medium">
                  {{ $t('tokenUsage.share') }}
                </th>
                <th scope="col" class="w-[14%] px-2 py-2 text-right font-medium">
                  {{ $t('providerAccounts.metrics.cost') }}
                </th>
                <th scope="col" class="py-2 pl-5 pr-5 font-medium">{{ $t('tokenUsage.quota') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="bill in bills"
                :key="bill.id"
                data-testid="usage-bill"
                class="border-b border-[var(--border-subtle)] [overflow-wrap:anywhere] hover:bg-[var(--bg-hover)]"
              >
                <th scope="row" class="py-2 pl-5 pr-2 font-medium">
                  <span class="flex items-center gap-2.5">
                    <ProviderMark
                      v-if="bill.id"
                      :provider-id="
                        bill.source === 'chatgpt' || bill.source === 'expired'
                          ? 'chatgpt'
                          : (icons.get(bill.id) ?? bill.id)
                      "
                      :name="bill.label"
                    />
                    {{ bill.label }}
                  </span>
                </th>
                <td class="px-2 py-3 text-right">
                  {{ bill.usage ? formatTokens(bill.usage) : '—' }}
                </td>
                <td class="px-5 py-2">
                  <div class="flex items-center gap-3">
                    <span class="share-rail"
                      ><span v-if="bill.usage" :style="{ width: share(tokens(bill.usage)) + '%' }"
                    /></span>
                    <span class="w-12 text-right text-[var(--text-secondary)]">{{
                      bill.usage && totalTokens
                        ? percent.format(share(tokens(bill.usage)) / 100)
                        : '—'
                    }}</span>
                  </div>
                </td>
                <td class="px-2 py-3 text-right">{{ cost(bill.usage?.estimatedCost ?? null) }}</td>
                <td class="px-5 py-3">
                  <ProviderQuotaCell
                    :provider="bill.id"
                    :source="bill.source"
                    :quota="readings.get(bill.id)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          class="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-[var(--text-secondary)]"
        >
          <span v-if="totalTokens" data-testid="usage-description">{{
            $t('tokenUsage.automatic')
          }}</span>
          <button
            class="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
            type="button"
            @click="getApi().system.openExternal('https://chatgpt.com/settings/usage')"
          >
            {{ $t('providerAccounts.openChatGptUsage') }}
            <ExternalLink :size="12" aria-hidden="true" />
          </button>
        </div>
      </section>
    </section>
  </Teleport>
  <UsageReceiptPrinter v-if="receipt" :receipt="receipt" @close="receipt = undefined" />
  <Dialog v-model:open="confirmClear" :title="$t('providerAccounts.clearUsage')">
    <p class="text-sm">{{ $t('providerAccounts.clearUsageHint') }}</p>
    <template #footer>
      <Button size="sm" :disabled="clearing" @click="confirmClear = false">{{
        $t('common.cancel')
      }}</Button>
      <Button size="sm" variant="primary" :loading="clearing" @click="clearUsage">{{
        $t('providerAccounts.confirm')
      }}</Button>
    </template>
  </Dialog>
</template>

<style scoped>
/* Keep the shell's artwork and title bar behind translucent skins, but hide the page controls.
   The teleported board owns this state, including when navigation unmounts it. */
:global(body:has(> .usage-board.is-expanded) .app-body > .app-navigation-rail),
:global(body:has(> .usage-board.is-expanded) .app-shell > .desktop-bar) {
  display: none;
}
:global(body:has(> .usage-board.is-expanded) .app-body > .starship-viewport-root > main) {
  visibility: hidden;
}
.usage-board {
  --board-gap: clamp(12px, 1vw, 19px);
  --board-surface: rgb(from var(--bg-surface) r g b / max(alpha, 0.8));
  color: var(--text-primary);
  container-type: inline-size;
  padding: var(--board-gap) clamp(14px, 1.35vw, 32px) 20px;
  min-height: 100%;
  background: radial-gradient(ellipse 50% 240px at 50% 0, var(--accent-tint-soft), transparent);
}
.usage-board.is-expanded {
  background-color: rgb(from var(--bg-workspace) r g b / max(alpha, 0.38));
  position: fixed;
  inset: var(--titlebar-height, 52px) 0 0;
  z-index: 80;
  min-height: 0;
  overflow: auto;
}
.usage-board > * + * {
  margin-top: var(--board-gap);
}
.board-toolbar {
  display: grid;
  grid-template-columns: 1fr minmax(28%, auto) 1fr;
  align-items: center;
  gap: 12px;
  min-height: 40px;
}
.board-title {
  grid-area: 1 / 2;
  display: flex;
  align-items: center;
  gap: 18px;
  white-space: nowrap;
  letter-spacing: 0.08em;
  font-size: clamp(18px, 1.5vw, 27px);
  font-weight: 650;
  color: var(--text-primary);
}
.board-title::before,
.board-title::after {
  content: '';
  flex: 1;
  min-width: 30px;
  height: 12px;
  background:
    repeating-linear-gradient(90deg, var(--accent) 0 3px, transparent 3px 6px) right center / 16px
      9px no-repeat,
    linear-gradient(90deg, transparent, var(--accent-border)) left center / calc(100% - 22px) 1px
      no-repeat;
  transform: skewX(-32deg);
}
.board-title::after {
  transform: scaleX(-1) skewX(-32deg);
}
.board-filters {
  grid-area: 1 / 1;
}
.board-actions {
  grid-area: 1 / 3;
  justify-content: flex-end;
}
.board-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--board-gap);
}
.usage-board :deep(.board-panel) {
  position: relative;
  background: var(--board-surface);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}
.usage-board :deep(.board-heading) {
  display: flex;
  align-items: center;
  gap: 9px;
  font-weight: 600;
  font-size: 14px;
}
.usage-board :deep(.board-heading)::before {
  content: '';
  width: 3px;
  height: 14px;
  border-radius: 4px;
  background: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-tint-soft);
}
.board-stats .metric.board-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  gap: 6px;
  overflow: hidden;
  padding: clamp(14px, 1.15vw, 21px) clamp(16px, 1.4vw, 26px);
  background:
    radial-gradient(
      ellipse 75% 140% at 100% 5%,
      color-mix(in srgb, var(--metric) 10%, transparent),
      transparent
    ),
    var(--board-surface);
  border-color: color-mix(in srgb, var(--metric) 18%, var(--border-subtle));
}
.metric::before {
  content: '';
  height: 2px;
  width: 37%;
  position: absolute;
  top: 0;
  left: 6%;
  background: linear-gradient(90deg, transparent, var(--metric), transparent);
}
.metric h3 {
  font-size: 13px;
  color: var(--text-secondary);
  font-weight: 500;
}
.metric-number {
  font-size: clamp(22px, 2.05vw, 38px);
  font-weight: 640;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.015em;
  line-height: 1.25;
  margin-top: 6px;
  overflow-wrap: anywhere;
  color: color-mix(in srgb, var(--metric) 82%, var(--text-primary));
}
.metric-emblem {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: clamp(39px, 3.2vw, 60px);
  aspect-ratio: 1;
  border-radius: var(--radius-md);
  color: color-mix(in srgb, var(--metric) 82%, var(--text-primary));
  background: color-mix(in srgb, var(--metric) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--metric) 32%, transparent);
  box-shadow:
    0 0 28px color-mix(in srgb, var(--metric) 9%, transparent),
    inset 0 0 12px color-mix(in srgb, var(--metric) 8%, transparent);
}
.metric-emblem svg {
  width: 53%;
  height: 53%;
}
.bill-panel {
  overflow: hidden;
}
.share-rail {
  display: block;
  flex: 1;
  min-width: 32px;
  height: 6px;
  background: var(--bg-hover);
  border-radius: 6px;
}
.share-rail span {
  display: block;
  height: 100%;
  border-radius: 6px;
  background: linear-gradient(
    90deg,
    var(--accent),
    color-mix(in srgb, var(--accent) 60%, var(--bg-surface))
  );
}
@container (max-width: 970px) {
  .board-toolbar {
    grid-template-columns: 1fr auto;
  }
  .board-title {
    grid-area: 1 / 1;
    justify-self: start;
  }
  .board-title::before,
  .board-title::after {
    display: none;
  }
  .board-filters {
    grid-area: 2 / 1 / 3 / -1;
  }
  .board-actions {
    grid-area: 1 / 2;
  }
  .metric-emblem {
    display: none;
  }
}
@container (max-width: 690px) {
  .board-stats {
    grid-template-columns: 1fr 1fr;
  }
  .board-title {
    white-space: normal;
  }
}
</style>
