<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChartColumn, ChartSpline } from '@lucide/vue'
import type { EChartsType } from '@renderer/utils/echarts'
import { usageTokens, type UsageReport } from '@shared/providers/account-management'

const props = defineProps<{ report: UsageReport; total: number }>()
const { locale, t } = useI18n()
const trend = ref<HTMLElement>()
const ring = ref<HTMLElement>()
const mode = ref<'line' | 'bar'>('line')
const available = ref(true)
const fmt = computed(() => new Intl.NumberFormat(locale.value))
const compact = computed(
  () => new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 })
)
const percent = computed(
  () => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 })
)
const parts = computed(() => {
  const { total } = props.report
  const rows = (['input', 'output', 'cacheRead', 'cacheWrite'] as const).map((key, i) => ({
    key,
    name: t(`providerAccounts.metrics.${key}`),
    value: total[key],
    color: ['--accent', '--success', '--syntax-property', '--warning'][i]
  }))
  if (!total.unclassified) return rows
  const other = {
    key: 'unclassified',
    name: t('tokenUsage.unclassified'),
    value: total.unclassified,
    color: '--text-tertiary'
  }
  return total.unclassified === props.total ? [other] : [...rows, other]
})
const history = computed(() => {
  const { days, hourlyTokens } = props.report
  if (days.length === 1 && hourlyTokens) {
    const now = new Date()
    const today = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now)
    return hourlyTokens.map((value, index) => ({
      label: String(index).padStart(2, '0') + ':00',
      value: today === days[0].day && index > now.getHours() && !value ? null : value
    }))
  }
  return days.map(({ day, usage }) => ({
    label: day,
    value: usageTokens(usage)
  }))
})

let lineChart: EChartsType | undefined
let pieChart: EChartsType | undefined
let resize: ResizeObserver | undefined
let frame = 0
let stopThemeObserver: (() => void) | undefined
let charts: typeof import('@renderer/utils/echarts') | undefined

function render() {
  if (!lineChart || !pieChart || !charts) return
  const { chartTooltip, resolveThemeColor } = charts
  const accent = resolveThemeColor('--accent', 'currentColor')
  const surface = resolveThemeColor('--bg-surface', 'transparent')
  const border = resolveThemeColor('--border-default', 'transparent')
  const tooltip = {
    ...chartTooltip(),
    renderMode: 'richText',
    confine: true,
    valueFormatter: (value: number) => fmt.value.format(value)
  }
  const gradient = (top: string, bottom: string) => ({
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom }
    ]
  })
  const bar = mode.value === 'bar'
  const series = history.value
  const max = Math.max(...series.map(({ value }) => value ?? 0))
  const axisLabel = {
    color: resolveThemeColor('--text-secondary', 'currentColor'),
    fontSize: 11,
    hideOverlap: true
  }
  lineChart.setOption(
    {
      animation: false,
      tooltip: {
        ...tooltip,
        trigger: 'axis',
        axisPointer: {
          type: bar ? 'shadow' : 'line',
          lineStyle: { color: accent, type: 'dashed' }
        }
      },
      grid: { left: 6, right: 16, top: 18, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: bar,
        data: series.map((item) => item.label),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: border } },
        axisLabel: {
          ...axisLabel,
          margin: 12,
          formatter: (value: string) => (value.length === 10 ? value.slice(5) : value)
        }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitNumber: 4,
        axisLabel: { ...axisLabel, formatter: (value: number) => compact.value.format(value) },
        splitLine: { lineStyle: { type: 'dashed', color: border } }
      },
      series: [
        {
          name: t('providerAccounts.metrics.tokens'),
          type: mode.value,
          data: series.map((item) => item.value),
          barMaxWidth: 34,
          smooth: 0.22,
          symbol: 'circle',
          showSymbol: !bar && series.length <= 31,
          symbolSize: (value: number) => (value === max ? 8 : value > 0 ? 5 : 0),
          lineStyle: { width: 2.5, color: accent },
          areaStyle: bar ? undefined : { color: gradient(accent, 'transparent'), opacity: 0.28 },
          itemStyle: bar
            ? {
                color: gradient(accent, resolveThemeColor('--accent-hover', accent)),
                borderRadius: [5, 5, 0, 0]
              }
            : { color: surface, borderWidth: 2, borderColor: accent },
          emphasis: { focus: 'series' }
        }
      ]
    },
    { notMerge: true }
  )
  const slices = parts.value.filter((part) => part.value > 0)
  pieChart.setOption(
    {
      animation: false,
      tooltip: { ...tooltip, trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['64%', '87%'],
          label: { show: false },
          labelLine: { show: false },
          padAngle: slices.length > 1 ? 2 : 0,
          itemStyle: { borderRadius: slices.length > 1 ? 4 : 0 },
          emphasis: { scaleSize: 4 },
          data: slices.map(({ name, value, color }) => ({
            name,
            value,
            itemStyle: { color: resolveThemeColor(color, accent) }
          }))
        }
      ]
    },
    { notMerge: true }
  )
}

function dispose() {
  cancelAnimationFrame(frame)
  stopThemeObserver?.()
  resize?.disconnect()
  lineChart?.dispose()
  pieChart?.dispose()
  lineChart = pieChart = undefined
}

onMounted(async () => {
  if (typeof ResizeObserver === 'undefined') return
  try {
    charts = await import('@renderer/utils/echarts')
    const { echarts, observeThemeChanges } = charts
    if (!trend.value || !ring.value) return
    lineChart = echarts.init(trend.value)
    pieChart = echarts.init(ring.value)
    render()
    stopThemeObserver = observeThemeChanges(render)
    resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        lineChart?.resize()
        pieChart?.resize()
      })
    })
    resize.observe(trend.value)
    resize.observe(ring.value)
  } catch {
    dispose()
    available.value = false
  }
})
watch([() => props.report, locale, mode], render, { flush: 'post' })
onBeforeUnmount(dispose)
</script>

<template>
  <div class="usage-charts">
    <section class="board-panel chart-panel">
      <header class="flex items-center justify-between">
        <h3 class="board-heading">{{ $t('tokenUsage.trend') }}</h3>
        <div class="flex items-center gap-3">
          <span class="text-xs tabular-nums text-[var(--text-secondary)]">{{
            report.days.length === 1 ? report.days[0].day : ''
          }}</span>
          <div
            v-if="available"
            class="chart-modes"
            role="group"
            :aria-label="$t('tokenUsage.trend')"
          >
            <button
              v-for="kind in ['line', 'bar'] as const"
              :key="kind"
              type="button"
              :aria-pressed="mode === kind"
              :aria-label="$t(`tokenUsage.${kind}`)"
              :title="$t(`tokenUsage.${kind}`)"
              class="mode"
              @click="mode = kind"
            >
              <component
                :is="kind === 'line' ? ChartSpline : ChartColumn"
                class="size-4"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </header>
      <div
        v-if="available"
        ref="trend"
        data-testid="usage-trend"
        class="min-h-0 flex-1"
        role="img"
        :aria-label="$t('tokenUsage.trend')"
      />
      <div v-else class="overflow-auto text-xs">
        <div v-for="item in history" :key="item.label" class="flex justify-between">
          <span>{{ item.label }}</span>{{ item.value == null ? '—' : fmt.format(item.value) }}
        </div>
      </div>
    </section>
    <section class="board-panel chart-panel">
      <h3 class="board-heading h-8">{{ $t('tokenUsage.mix') }}</h3>
      <div class="distribution">
        <div class="ring-frame">
          <div ref="ring" class="absolute inset-0" data-testid="usage-ring" aria-hidden="true" />
          <div class="pointer-events-none absolute inset-0 grid place-content-center text-center">
            <strong class="text-lg tabular-nums">{{ compact.format(total) }}</strong>
            <span class="text-xs text-[var(--text-secondary)]">{{
              $t('providerAccounts.metrics.tokens')
            }}</span>
          </div>
        </div>
        <dl
          class="min-w-0 flex-1 text-xs"
          :class="{ compact: parts.length > 4 || report.total.reasoning }"
        >
          <div
            v-for="part in parts"
            :key="part.key"
            class="legend-row"
            @mouseenter="pieChart?.dispatchAction({ type: 'highlight', name: part.name })"
            @mouseleave="pieChart?.dispatchAction({ type: 'downplay', name: part.name })"
          >
            <dt class="flex items-center gap-2">
              <span
                class="size-2 shrink-0 rounded-full"
                :style="{ background: `var(${part.color})` }"
              />{{ part.name }}
            </dt>
            <dd class="text-right font-semibold tabular-nums" :data-testid="'usage-' + part.key">
              {{ fmt.format(part.value) }}
            </dd>
            <dd class="text-right tabular-nums text-[var(--text-secondary)]">
              {{ percent.format(part.value / total) }}
            </dd>
          </div>
          <div
            v-if="report.total.reasoning"
            class="flex justify-between gap-2 pt-2 text-[11px] text-[var(--text-secondary)]"
          >
            <dt>{{ t('tokenUsage.reasoning') }}</dt>
            <dd data-testid="usage-reasoning" class="tabular-nums">
              {{ fmt.format(report.total.reasoning) }}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  </div>
</template>

<style scoped>
.usage-charts {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(390px, 1fr);
  gap: var(--board-gap);
}
.chart-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: clamp(238px, 28vh, 365px);
  padding: 14px 18px;
}
.chart-modes {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--text-primary) 4%, transparent);
}
.mode {
  display: grid;
  place-items: center;
  width: 34px;
  height: 26px;
  border-radius: max(0px, calc(var(--radius-sm) - 3px));
  color: var(--text-secondary);
  cursor: pointer;
}
.mode[aria-pressed='false']:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.mode[aria-pressed='true'] {
  color: color-mix(in srgb, var(--accent) 72%, var(--text-primary));
  background: var(--accent-tint-strong);
  box-shadow: inset 0 0 0 1px var(--accent-border);
}
.mode:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.distribution {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 0;
  flex: 1;
  gap: 3%;
}
.ring-frame {
  position: relative;
  width: 44%;
  height: 100%;
  max-width: 300px;
}
.legend-row {
  display: grid;
  grid-template-columns: 1fr auto minmax(47px, auto);
  gap: 7px;
  align-items: center;
  padding: 11px 0;
  border-bottom: 1px solid var(--border-subtle);
}
.legend-row:last-child {
  border: 0;
}
.compact .legend-row {
  padding: 6px 0;
}
.legend-row:hover {
  background: var(--bg-hover);
}
@container (max-width: 870px) {
  .usage-charts {
    grid-template-columns: 1fr;
  }
}
@container (max-width: 460px) {
  .distribution {
    gap: 0;
  }
  .ring-frame {
    width: 36%;
  }
  .chart-panel {
    padding: 12px;
  }
  .legend-row {
    gap: 4px;
  }
}
</style>
