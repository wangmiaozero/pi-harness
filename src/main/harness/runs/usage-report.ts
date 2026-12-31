import type { HarnessRun, HarnessRunUsage } from '@shared/types/harness'
import {
  usageTokens,
  type UsageRange,
  type UsageReport,
  type UsageTotals
} from '@shared/providers/account-management'
import type { AssistantCompletion } from '../harness-events'
import {
  providerCostMultiplier,
  type ProviderAdvancedSettings
} from '@shared/providers/advanced-settings'

export function emptyUsage(): UsageTotals {
  return {
    requests: 0,
    succeeded: 0,
    failed: 0,
    aborted: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    estimatedCost: null
  }
}

export function recordAssistantUsage(run: HarnessRunUsage, event: AssistantCompletion): void {
  const { provider = '', model = '', usage } = event
  const parts = usage ? usage.input + usage.output + usage.cacheRead + usage.cacheWrite : 0
  const total = Math.max(parts, usage?.total ?? 0)
  const cost = usage?.cost
  if (usage) {
    run.inputTokens += usage.input
    run.outputTokens += usage.output
    run.cachedTokens += usage.cacheRead
    run.cacheWriteTokens = (run.cacheWriteTokens ?? 0) + usage.cacheWrite
    run.totalTokens += total
    if (cost != null && Number.isFinite(cost)) run.estimatedCost = (run.estimatedCost ?? 0) + cost
  }

  // Keep partial identities separate. Never attribute a missing ID to the last model used.
  const buckets = (run.byModel ??= {})
  const key = JSON.stringify([provider, model])
  const bucket = (buckets[key] ??= { provider, model, usage: emptyUsage() })
  const row = bucket.usage
  row.requests++
  row[event.outcome ?? 'succeeded']++
  if (!total) row.unreported = (row.unreported ?? 0) + 1
  if (!usage) return
  row.input += usage.input
  row.output += usage.output
  row.cacheRead += usage.cacheRead
  row.cacheWrite += usage.cacheWrite
  if (total > parts) row.unclassified = (row.unclassified ?? 0) + total - parts
  if (usage.reasoning) row.reasoning = (row.reasoning ?? 0) + usage.reasoning
  if (cost != null && Number.isFinite(cost)) row.estimatedCost = (row.estimatedCost ?? 0) + cost
}

function addRequests(target: UsageTotals, usage: UsageTotals): void {
  target.requests += usage.requests
  target.succeeded += usage.succeeded
  target.failed += usage.failed
  target.aborted += usage.aborted
  if (usage.unreported) target.unreported = (target.unreported ?? 0) + usage.unreported
  if (usage.reasoning) target.reasoning = (target.reasoning ?? 0) + usage.reasoning
}

function add(target: UsageTotals, usage: UsageTotals): void {
  addRequests(target, usage)
  target.input += usage.input
  target.output += usage.output
  target.cacheRead += usage.cacheRead
  target.cacheWrite += usage.cacheWrite
  if (usage.unclassified) target.unclassified = (target.unclassified ?? 0) + usage.unclassified
  if (usage.estimatedCost !== null)
    target.estimatedCost = (target.estimatedCost ?? 0) + usage.estimatedCost
}

// Older runs can contain tokens without any request breakdown, or only a partial one.
function unattributedUsage(total: UsageTotals, providers: Map<string, UsageTotals>) {
  const rest = { ...total }
  for (const row of providers.values()) {
    for (const key of [
      'requests',
      'succeeded',
      'failed',
      'aborted',
      'input',
      'output',
      'cacheRead',
      'cacheWrite',
      'unclassified',
      'reasoning',
      'unreported'
    ] as const)
      rest[key] = Math.max(0, (rest[key] ?? 0) - (row[key] ?? 0))
    if (rest.estimatedCost != null && row.estimatedCost != null)
      rest.estimatedCost -= row.estimatedCost
  }
  if (rest.estimatedCost != null && rest.estimatedCost < 1e-12) rest.estimatedCost = null
  return usageTokens(rest) || rest.requests ? rest : undefined
}

export function summarizeUsage(
  runs: readonly HarnessRun[],
  range: UsageRange,
  settings?: Readonly<Record<string, ProviderAdvancedSettings>>
): UsageReport {
  const availableModels = new Map<string, UsageReport['availableModels'][number]>()
  const filtered = !!(range.provider || range.modelId)
  const byId = new Map(runs.map((run) => [run.id, run]))
  const total = emptyUsage()
  const days = new Map<string, UsageTotals>()
  const hourlyTokens = Array<number>(24).fill(0)
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: range.timeZone,
    hour: '2-digit',
    hourCycle: 'h23'
  })
  const providers = new Map<string, UsageTotals>()
  const models = new Map<string, UsageReport['models'][number]>()
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: range.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
  let retainedRuns = 0
  let legacyRuns = 0
  for (const run of byId.values()) {
    if (run.startedAt < range.start || run.startedAt >= range.end) continue
    const runUsage = filtered
      ? emptyUsage()
      : {
          ...emptyUsage(),
          input: run.usage.inputTokens,
          output: run.usage.outputTokens,
          cacheRead: run.usage.cachedTokens,
          cacheWrite: run.usage.cacheWriteTokens ?? 0,
          estimatedCost: run.usage.estimatedCost
        }
    if (!filtered && run.usage.totalTokens > usageTokens(runUsage))
      runUsage.unclassified = run.usage.totalTokens - usageTokens(runUsage)
    if (!filtered && !run.usage.byModel) legacyRuns++
    for (const bucket of Object.values(run.usage.byModel ?? {})) {
      const { provider, model } = bucket
      const preference =
        settings && Object.hasOwn(settings, provider) ? settings[provider] : undefined
      const rawCost = bucket.usage.estimatedCost
      const estimatedCost =
        preference && rawCost !== null
          ? rawCost * providerCostMultiplier(preference, run.startedAt)
          : rawCost
      const usage = { ...bucket.usage, estimatedCost }
      // Pre-existing request records did not track missing counts separately.
      if (usage.requests && !usageTokens(usage)) usage.unreported = usage.requests
      if (
        !filtered &&
        rawCost !== null &&
        estimatedCost !== null &&
        runUsage.estimatedCost !== null
      )
        runUsage.estimatedCost += estimatedCost - rawCost
      const key = JSON.stringify([provider, model])
      if (model) availableModels.set(key, { provider, id: model })
      if (
        (range.provider && provider !== range.provider) ||
        (range.modelId && model !== range.modelId)
      )
        continue
      if (filtered) add(runUsage, usage)
      else addRequests(runUsage, usage)
      if (provider) {
        const aggregate = providers.get(provider) ?? emptyUsage()
        add(aggregate, usage)
        providers.set(provider, aggregate)
      }
      if (!model) continue
      const item = models.get(key) ?? { provider, id: model, usage: emptyUsage() }
      add(item.usage, usage)
      models.set(key, item)
    }
    if (filtered && !runUsage.requests) continue
    retainedRuns++
    const day = format.format(run.startedAt)
    const daily = days.get(day) ?? emptyUsage()
    days.set(day, daily)
    if (days.size === 1) {
      hourlyTokens[Number(hour.format(run.startedAt))] += usageTokens(runUsage)
    }
    add(total, runUsage)
    add(daily, runUsage)
  }
  return {
    total,
    retainedRuns,
    legacyRuns,
    ...(days.size === 1 ? { hourlyTokens } : {}),
    availableModels: [...availableModels.values()],
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, usage]) => ({ day, usage })),
    providers: [...providers].map(([id, usage]) => ({ id, usage })),
    unattributed: unattributedUsage(total, providers),
    models: [...models.values()]
  }
}
