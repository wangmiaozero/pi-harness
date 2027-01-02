import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessEvent, HarnessPolicyBudget, HarnessRun } from '@shared/types/harness'
import type { SessionEntry } from '@shared/types/workspace'
import { usageTokens } from '@shared/providers/account-management'
import { mapAgentEvent } from '../harness-events'
import { summarizeUsage } from './usage-report'
import { buildRunsFromEntries } from './runs-from-session'
import { RunRegistry, type RunRegistryHooks } from './run-registry'

const unlimitedBudget: HarnessPolicyBudget = {
  maxTokens: null,
  maxCost: null,
  maxToolCalls: null,
  maxRunDurationMs: null
}

function createRegistry(overrides: Partial<RunRegistryHooks> = {}, entries: SessionEntry[] = []) {
  const emitted: HarnessEvent[] = []
  const hooks: RunRegistryHooks = {
    emit: (_sessionId: string, event: HarnessEvent) => {
      emitted.push(event)
    },
    getBudget: () => unlimitedBudget,
    getEntries: async () => entries,
    getLastAssistantText: async () => 'final answer',
    onRunSettled: async () => undefined,
    ...overrides
  }
  const registry = new RunRegistry(hooks)
  return { registry, hooks, emitted }
}

function promptEvent(message: string, timestamp: number): HarnessEvent {
  return { type: 'prompt.started', timestamp, message }
}

describe('RunRegistry', () => {
  it('keeps the next run active when an aborted run finishes its asynchronous cleanup', async () => {
    let finishPrevious!: (text: string) => void
    const previousResult = new Promise<string>((resolve) => {
      finishPrevious = resolve
    })
    const getLastAssistantText = vi
      .fn()
      .mockImplementationOnce(() => previousResult)
      .mockResolvedValue('next answer')
    const { registry, emitted } = createRegistry({ getLastAssistantText })
    registry.handleEvent('s1', promptEvent('previous request', 1000))
    registry.handleEvent('s1', { type: 'runtime.aborted', timestamp: 1100 })
    await vi.waitFor(() => expect(getLastAssistantText).toHaveBeenCalledTimes(1))

    registry.handleEvent('s1', promptEvent('next request', 2000))
    registry.handleEvent('s1', { type: 'message.started', timestamp: 2100 })
    const nextId = registry.getCurrentRun('s1')!.id
    finishPrevious('previous answer')
    await vi.waitFor(() => expect(emitted.some((event) => event.type === 'run.aborted')).toBe(true))
    expect(registry.getCurrentRun('s1')?.id).toBe(nextId)

    registry.handleEvent('s1', {
      type: 'runtime.error',
      timestamp: 2200,
      message: 'next request failed'
    })
    await vi.waitFor(() =>
      expect(emitted).toContainEqual(expect.objectContaining({ type: 'run.failed', runId: nextId }))
    )
    expect((await registry.listRuns('s1')).find((run) => run.id === nextId)).toMatchObject({
      status: 'failed',
      error: 'next request failed'
    })
  })

  it('reduces a full run lifecycle and finalizes it through the settlement hook', async () => {
    const settledRuns: HarnessRun[] = []
    const { registry, emitted } = createRegistry({
      onRunSettled: async (run) => {
        settledRuns.push(run)
      }
    })

    registry.handleEvent('s1', promptEvent('build it', 1000))
    const run = registry.getCurrentRun('s1')
    expect(run).toMatchObject({ status: 'queued', prompt: 'build it', toolCallCount: 0 })

    registry.handleEvent('s1', { type: 'message.started', timestamp: 1100 })
    registry.handleEvent('s1', {
      type: 'message.completed',
      timestamp: 1200,
      usage: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0, total: 30, cost: 0.02 },
      model: 'claude-x',
      provider: 'anthropic'
    })
    registry.handleEvent('s1', {
      type: 'tool.started',
      timestamp: 1300,
      toolCallId: 'tc1',
      toolName: 'bash'
    })
    registry.handleEvent('s1', {
      type: 'tool.completed',
      timestamp: 1400,
      toolCallId: 'tc1',
      toolName: 'bash',
      isError: true
    })
    registry.handleEvent('s1', { type: 'prompt.completed', timestamp: 1500 })

    await vi.waitFor(() => {
      expect(settledRuns).toHaveLength(1)
    })
    const settled: HarnessRun = settledRuns[0]
    expect(settled).toMatchObject({
      status: 'success',
      model: 'claude-x',
      provider: 'anthropic',
      toolCallCount: 1,
      toolFailureCount: 1,
      result: 'final answer'
    })
    expect(settled.usage).toMatchObject({ totalTokens: 30, estimatedCost: 0.02 })
    expect(settled.steps).toHaveLength(1)

    // The registry finalized the run itself because no evaluation was pending.
    await vi.waitFor(() => {
      expect(emitted.some((event) => event.type === 'run.completed')).toBe(true)
    })
    expect(registry.getCurrentRun('s1')).toBeNull()
    const listed = await registry.listRuns('s1')
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ status: 'success', finishedAt: expect.any(Number) })
  })

  it('correlates tool steps by toolCallId and falls back to name matching', () => {
    const { registry } = createRegistry()
    registry.handleEvent('s1', promptEvent('tools', 1000))
    registry.handleEvent('s1', {
      type: 'tool.started',
      timestamp: 1100,
      toolCallId: 'a',
      toolName: 'bash'
    })
    registry.handleEvent('s1', { type: 'tool.started', timestamp: 1200, toolName: 'write' })
    registry.handleEvent('s1', {
      type: 'tool.completed',
      timestamp: 1300,
      toolCallId: 'a',
      toolName: 'bash'
    })
    registry.handleEvent('s1', {
      type: 'tool.completed',
      timestamp: 1400,
      toolName: 'write',
      isError: true
    })

    const run = registry.getCurrentRun('s1')
    expect(run?.steps.filter((step) => step.kind === 'tool')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'bash', status: 'success' }),
        expect.objectContaining({ name: 'write', status: 'failed' })
      ])
    )
  })

  it('fails a run on runtime errors and rewrites a success raced by an abort', async () => {
    const { registry, emitted } = createRegistry()

    registry.handleEvent('s1', promptEvent('boom', 1000))
    registry.handleEvent('s1', { type: 'runtime.error', timestamp: 1100, message: 'sdk crashed' })
    await vi.waitFor(() => {
      expect(emitted.some((event) => event.type === 'run.failed')).toBe(true)
    })
    expect((await registry.listRuns('s1'))[0]).toMatchObject({
      status: 'failed',
      error: 'sdk crashed'
    })

    // A successful settlement that races an abort must end up aborted.
    registry.handleEvent('s1', promptEvent('raced', 2000))
    registry.handleEvent('s1', { type: 'prompt.completed', timestamp: 2100 })
    registry.handleEvent('s1', { type: 'runtime.aborted', timestamp: 2200 })
    await vi.waitFor(() => {
      expect(emitted.some((event) => event.type === 'run.aborted')).toBe(true)
    })
  })

  it('enforces budgets and reports the exceeded limit', async () => {
    const onBudgetExceeded = vi.fn(async () => undefined)
    const { registry, emitted } = createRegistry({
      getBudget: () => ({ ...unlimitedBudget, maxToolCalls: 1 }),
      onBudgetExceeded
    })

    registry.handleEvent('s1', promptEvent('budget', 1000))
    registry.handleEvent('s1', {
      type: 'tool.started',
      timestamp: 1100,
      toolCallId: 'a',
      toolName: 'bash'
    })
    registry.handleEvent('s1', {
      type: 'tool.completed',
      timestamp: 1200,
      toolCallId: 'a',
      toolName: 'bash'
    })
    registry.handleEvent('s1', {
      type: 'tool.completed',
      timestamp: 1300,
      toolCallId: 'b',
      toolName: 'write'
    })

    expect(emitted).toContainEqual(
      expect.objectContaining({ type: 'budget.exceeded', limit: 'maxToolCalls' })
    )
    expect(onBudgetExceeded).toHaveBeenCalledTimes(1)
    expect(registry.getCurrentRun('s1')?.budgetExceeded).toMatch(/^maxToolCalls: /)
  })

  it('keeps evaluating runs in verifying state until the verdict completes them', async () => {
    let resolveSettled!: () => void
    const settlement = new Promise<void>((resolve) => {
      resolveSettled = resolve
    })
    const { registry, emitted } = createRegistry({
      onRunSettled: () => settlement
    })
    registry.handleEvent('s1', promptEvent('evaluate me', 1000))
    registry.handleEvent('s1', { type: 'prompt.completed', timestamp: 1100 })

    await vi.waitFor(() => {
      expect(typeof resolveSettled).toBe('function')
    })
    const runId = registry.getCurrentRun('s1')?.id
    expect(runId).toBeTruthy()
    expect(registry.getCurrentRun('s1')?.status).toBe('success')
    expect((await registry.listRuns('s1')).find((item) => item.id === runId)?.status).toBe(
      'verifying'
    )
    registry.markEvaluating('s1', runId!)
    expect(registry.getCurrentRun('s1')?.status).toBe('verifying')

    resolveSettled()
    await settlement
    // The settlement hook resolved but the run stays open until the verdict.
    expect(registry.getCurrentRun('s1')).not.toBeNull()

    registry.completeRun('s1', runId!, 'recovered')
    await vi.waitFor(() => {
      expect(emitted.some((event) => event.type === 'run.completed')).toBe(true)
    })
    const finalized = (await registry.listRuns('s1')).find((item) => item.id === runId)
    expect(finalized).toMatchObject({ status: 'recovered' })
  })

  it('skips history runs whose anchor belongs to a live run', async () => {
    const anchorEntry = sessionMessage('entry-user-1', null, '2024-01-01T00:00:01.000Z', {
      role: 'user',
      content: 'historical prompt'
    })
    const assistantEntry = sessionMessage('entry-a-1', 'entry-user-1', '2024-01-01T00:00:02.000Z', {
      role: 'assistant',
      content: 'done'
    })
    const { registry } = createRegistry({}, [anchorEntry, assistantEntry])

    const history = await registry.listRuns('s1')
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ source: 'history', prompt: 'historical prompt' })

    // Once the same anchor is observed live, the history duplicate disappears.
    registry.handleEvent(
      's1',
      promptEvent('historical prompt', Date.parse('2024-01-01T00:00:01.000Z'))
    )
    registry.handleEvent('s1', {
      type: 'prompt.completed',
      timestamp: Date.parse('2024-01-01T00:00:03.000Z')
    })
    await vi.waitFor(async () => {
      const runs = await registry.listRuns('s1')
      expect(runs).toHaveLength(1)
      expect(runs[0].source).toBe('live')
    })
  })
})

function sessionMessage(
  id: string,
  parentId: string | null,
  timestamp: string,
  message: Record<string, unknown>
): SessionEntry {
  return { type: 'message', id, parentId, timestamp, message } as unknown as SessionEntry
}

function message(id: string, time: number, role = 'user') {
  return sessionMessage(id, null, new Date(time).toISOString(), { role, content: 'again' })
}

function recordRuns(entries: SessionEntry[], hooks: Partial<RunRegistryHooks> = {}) {
  const settled: HarnessRun[] = []
  const saved: HarnessRun[] = []
  const { registry } = createRegistry(
    {
      onRunSettled: async (run) => {
        settled.push(structuredClone(run))
      },
      onRunFinalized: async (run) => {
        saved.push(structuredClone(run))
      },
      ...hooks
    },
    entries
  )

  function start(time: number, session = 's1') {
    vi.setSystemTime(time)
    registry.handleEvent(session, promptEvent('again', time))
    return registry.getCurrentRun(session)!.id
  }

  async function finish(id: string, time: number, session = 's1') {
    vi.setSystemTime(time)
    registry.handleEvent(session, { type: 'prompt.completed', timestamp: time })
    await vi.waitFor(() => expect(saved.some((run) => run.id === id)).toBe(true))
    return saved.find((run) => run.id === id)!
  }
  return { registry, start, finish, saved, settled }
}

describe('run history anchors', () => {
  const base = Date.parse('2024-01-01T00:00:00Z')
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: base })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([3000, 5000, 5001])('keeps two identical prompts %i ms apart distinct', async (gap) => {
    const entries = [message('A', base)]
    const { registry, start, finish } = recordRuns(entries)
    const first = start(base)
    await finish(first, base + 1000)
    const second = start(base + gap)
    entries.push(message('B', base + gap))
    await finish(second, base + gap + 1000)

    const expected = [
      { id: second, anchorEntryId: 'B', prompt: 'again', status: 'success' },
      { id: first, anchorEntryId: 'A', prompt: 'again', status: 'success' }
    ]
    expect(await registry.listRuns('s1')).toMatchObject(expected)
    for (const run of expected) expect(await registry.getRun('s1', run.id)).toMatchObject(run)
  })

  it('retains independent history when reloading between prompts and after both saves', async () => {
    const entries = [message('H', base - 9000), message('A', base)]
    const original = recordRuns(entries)
    const first = await original.finish(original.start(base), base + 1000)
    const saved = [first]
    const resumed = recordRuns(entries, { listPersistedRuns: async () => saved })
    entries.push(message('B', base + 3000))
    const second = await resumed.finish(resumed.start(base + 3000), base + 4000)
    saved.push(second)
    const restored = createRegistry({ listPersistedRuns: async () => [first, second] }, entries)
    for (const { registry } of [resumed, restored]) {
      expect(await registry.listRuns('s1')).toMatchObject([
        { id: second.id, anchorEntryId: 'B' },
        { id: first.id, anchorEntryId: 'A' },
        { id: 'h:H', anchorEntryId: 'H' }
      ])
    }
  })

  it('excludes occupied entries after a restart even inside the direct window', async () => {
    const original = recordRuns([message('A', base)])
    const first = await original.finish(original.start(base), base + 1000)
    const { start, finish } = recordRuns([message('A', base + 3000), message('B', base + 3100)], {
      listPersistedRuns: async () => [first]
    })
    expect((await finish(start(base + 3000), base + 4000)).anchorEntryId).toBe('B')
  })

  it.each([true, false])(
    'bounds late reads at the next start (first message present: %s)',
    async (hasA) => {
      let release!: (entries: SessionEntry[]) => void
      const delayed = new Promise<SessionEntry[]>((resolve) => {
        release = resolve
      })
      const b = message('B', base + 3000)
      const entries = hasA ? [message('A', base), b] : [b]
      const { start, finish, saved, settled, registry } = recordRuns(entries, {
        getEntries: vi.fn(async () => entries).mockReturnValueOnce(delayed)
      })
      const first = start(base)
      if (hasA) {
        vi.setSystemTime(base + 1000)
        registry.handleEvent('s1', { type: 'prompt.completed', timestamp: base + 1000 })
      }
      const second = start(base + 3000)
      await finish(second, base + 4000)
      release(entries)
      await vi.waitFor(() => expect(saved).toHaveLength(2))
      for (const snapshots of [settled, saved]) {
        expect(snapshots).toMatchObject([
          { id: second, anchorEntryId: 'B' },
          { id: first, anchorEntryId: hasA ? 'A' : null }
        ])
      }
      expect(await registry.getRun('s1', second)).toMatchObject({
        status: 'success',
        anchorEntryId: 'B'
      })
    }
  )

  it.each([
    [5000, 'A'],
    [5001, null],
    [-6000, 'A']
  ] as const)(
    'matches a message %i ms before the start with a reply in the turn',
    async (lead, anchor) => {
      const { start, finish } = recordRuns([
        message('A', base - lead),
        message('reply', base + 6100, 'assistant')
      ])
      expect((await finish(start(base), base + 7000)).anchorEntryId).toBe(anchor)
    }
  )

  it('does not claim an isolated historical message or ambiguous early messages', async () => {
    const history = message('H', base - 1000)
    const { registry, start, finish } = recordRuns([history])
    expect((await finish(start(base), base + 1000)).anchorEntryId).toBeNull()
    expect(await registry.listRuns('s1')).toMatchObject([{ anchorEntryId: null }, { id: 'h:H' }])
    const ambiguous = recordRuns([
      history,
      message('A', base - 500),
      message('reply', base, 'assistant')
    ])
    expect((await ambiguous.finish(ambiguous.start(base), base + 1000)).anchorEntryId).toBeNull()
  })

  it('uses only the first reply before the next user message to confirm an early anchor', async () => {
    const history = message('H', base - 1000)
    const reply = message('reply', base + 100, 'assistant')
    for (const other of [message('old', base - 1, 'assistant'), message('later', base + 2000)]) {
      const { start, finish } = recordRuns([history, other, reply])
      expect((await finish(start(base), base + 1000)).anchorEntryId).toBeNull()
    }
  })

  it('does not reach past a previous run with a pending anchor', async () => {
    const entries = [message('A', base - 1000), message('reply', base + 3000, 'assistant')]
    const { registry, start, finish, saved } = recordRuns(entries, {
      getEntries: vi.fn(async () => entries).mockResolvedValueOnce([])
    })
    start(base)
    vi.setSystemTime(base + 1000)
    registry.handleEvent('s1', { type: 'prompt.completed', timestamp: base + 1000 })
    expect((await finish(start(base + 3000), base + 4000)).anchorEntryId).toBeNull()
    expect(saved).toHaveLength(2)
  })

  it('keeps same entry IDs independent across sessions', async () => {
    const { start, finish } = recordRuns([message('A', base)])
    for (const session of ['s1', 's2']) {
      expect((await finish(start(base, session), base + 1000, session)).anchorEntryId).toBe('A')
    }
  })

  it('accepts only an unambiguous direct match when persisted runs are unavailable', async () => {
    const hooks = {
      listPersistedRuns: async () => {
        throw new Error('unavailable')
      }
    }
    const entries = [message('A', base), message('reply', base + 100, 'assistant')]
    const direct = recordRuns(entries, hooks)
    expect((await direct.finish(direct.start(base), base + 1000)).anchorEntryId).toBe('A')
    for (const candidates of [
      [message('B', base + 50), ...entries],
      [message('H', base - 1), entries[1]]
    ]) {
      const { start, finish } = recordRuns(candidates, hooks)
      expect((await finish(start(base), base + 1000)).anchorEntryId).toBeNull()
    }
  })

  it('preserves failed and aborted runs when entries are invalid or unreadable', async () => {
    const entries = [message('', base), { ...message('bad', base), timestamp: 'invalid' }]
    const { registry, start, saved } = recordRuns(entries, {
      getEntries: vi.fn(async () => entries).mockRejectedValueOnce(new Error('unavailable'))
    })
    start(base)
    registry.handleEvent('s1', { type: 'runtime.error', message: 'failed', timestamp: base })
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    start(base + 1000)
    registry.handleEvent('s1', { type: 'runtime.aborted', timestamp: base + 1000 })
    await vi.waitFor(() =>
      expect(saved).toMatchObject([
        { status: 'failed', anchorEntryId: null },
        { status: 'aborted', anchorEntryId: null }
      ])
    )
  })
})

it('counts confirmed request outcomes per account and includes cache writes in the budget', async () => {
  const { registry } = createRegistry({
    getBudget: () => ({ ...unlimitedBudget, maxTokens: 15 })
  })
  registry.handleEvent('s1', promptEvent('private prompt', 1_000))
  registry.handleEvent('s1', {
    type: 'message.completed',
    timestamp: 1_001,
    provider: 'account-one',
    model: 'fixture',
    outcome: 'failed'
  })
  registry.handleEvent('s1', {
    type: 'message.completed',
    timestamp: 1_002,
    provider: 'account-one',
    model: 'fixture',
    outcome: 'succeeded',
    usage: { input: 5, output: 4, cacheRead: 3, cacheWrite: 4, total: 16, cost: 0.00021 }
  })
  registry.handleEvent('s2', promptEvent('other', 1_003))
  registry.handleEvent('s2', {
    type: 'message.completed',
    timestamp: 1_004,
    provider: 'account-two',
    model: 'fixture',
    outcome: 'aborted'
  })
  const runs = registry.listAllLiveRuns()
  expect(runs[0].budgetExceeded).toBeTruthy()
  const report = summarizeUsage([runs[0], ...runs], { start: 1, end: 2000, timeZone: 'UTC' })
  expect(report.hourlyTokens?.[0]).toBe(16)
  expect(
    summarizeUsage(runs, { start: 1, end: 2000, timeZone: 'Asia/Shanghai' }).hourlyTokens?.[8]
  ).toBe(16)
  const nextDay = { ...runs[0], id: 'tomorrow', startedAt: 86_400_000 }
  expect(
    summarizeUsage([...runs, nextDay], { start: 1, end: 86_401_000, timeZone: 'UTC' }).hourlyTokens
  ).toBeUndefined()
  expect(report.total).toMatchObject({
    requests: 3,
    succeeded: 1,
    failed: 1,
    aborted: 1,
    input: 5,
    cacheWrite: 4,
    estimatedCost: 0.00021
  })
  expect(report.providers.map(({ id, usage }) => [id, usage.requests])).toEqual([
    ['account-one', 2],
    ['account-two', 1]
  ])
  expect(JSON.stringify(report)).not.toContain('private prompt')
  const selected = summarizeUsage(runs, {
    start: 1,
    end: 2000,
    timeZone: 'UTC',
    provider: 'account-two',
    modelId: 'fixture'
  })
  expect(selected.retainedRuns).toBe(1)
  expect(selected.total).toMatchObject({ requests: 1, aborted: 1, input: 0, estimatedCost: null })
  expect(selected.availableModels).toEqual([
    { provider: 'account-one', id: 'fixture' },
    { provider: 'account-two', id: 'fixture' }
  ])
})

it('reconciles partial Pi usage across providers, history, filters, hourly totals and budgets', () => {
  const { registry } = createRegistry({ getBudget: () => ({ ...unlimitedBudget, maxTokens: 149 }) })
  const entries = [sessionMessage('u', null, new Date(1000).toISOString(), { role: 'user' })]
  registry.handleEvent('s', promptEvent('test', 1000))
  const messages = [
    {
      provider: 'custom',
      model: 'team/model:v2',
      usage: { input: 20, output: 30, reasoning: 12, cacheRead: 10, cacheWrite: 5, totalTokens: 65 }
    },
    { provider: 'custom', model: 'team/model:v2', usage: { totalTokens: 85 } },
    {
      provider: 'local',
      model: 'team/model:v2',
      usage: { input: 20, output: 10, cacheRead: 6, cacheWrite: 4, totalTokens: 30 }
    },
    { provider: 'removed', usage: { input: 2, totalTokens: 10 } },
    { model: 'standalone', usage: { totalTokens: 50 } },
    { provider: 'custom', model: 'unmetered', usage: { totalTokens: 0, cost: { total: 0 } } },
    { stopReason: 'error' }
  ]
  for (const [i, part] of messages.entries()) {
    const message = { role: 'assistant', ...part }
    entries.push(
      sessionMessage(String(i), entries.at(-1)!.id, new Date(1001 + i).toISOString(), message)
    )
    for (const event of mapAgentEvent({ type: 'message_end', message }, 1001 + i))
      registry.handleEvent('s', event)
    if (i === 1) expect(registry.getCurrentRun('s')?.budgetExceeded).toBeTruthy()
  }
  const [live] = registry.listAllLiveRuns()
  expect(live.usage.totalTokens).toBe(250)
  expect(buildRunsFromEntries(entries)[0].run.usage).toEqual(live.usage)
  const range = { start: 0, end: 2000, timeZone: 'UTC' }
  const report = summarizeUsage([live, live], range)
  expect(report.total).toMatchObject({
    requests: 7,
    failed: 1,
    unreported: 2,
    reasoning: 12,
    unclassified: 143,
    estimatedCost: null
  })
  expect(usageTokens(report.total)).toBe(250)
  expect(usageTokens(report.days[0].usage)).toBe(250)
  expect(report.hourlyTokens?.[0]).toBe(250)
  expect(report.unattributed).toMatchObject({ requests: 2, unclassified: 50, failed: 1 })
  expect(report.providers.map(({ id, usage }) => [id, usageTokens(usage)])).toEqual([
    ['custom', 150],
    ['local', 40],
    ['removed', 10]
  ])
  expect(report.models.map((model) => model.id)).not.toContain('')
  const both = summarizeUsage([live], { ...range, modelId: 'team/model:v2' })
  expect(both.models).toHaveLength(2)
  expect(usageTokens(both.total)).toBe(190)
  const selected = summarizeUsage([live], {
    ...range,
    provider: 'custom',
    modelId: 'team/model:v2'
  })
  expect(selected.total).toMatchObject({ requests: 2, unclassified: 85, reasoning: 12 })
  expect(usageTokens(selected.total)).toBe(150)
  expect(selected.unattributed).toBeUndefined()
})

it('keeps legacy totals out of model filters and ignores invalid token counts', () => {
  const { registry } = createRegistry()
  registry.handleEvent('s', promptEvent('test', 1000))
  const usage = {
    input: -1,
    output: 1.2,
    cacheRead: Infinity,
    cacheWrite: '10',
    totalTokens: 60,
    reasoning: 7,
    cost: { total: -1 }
  }
  const [event] = mapAgentEvent({ type: 'message_end', message: { role: 'assistant', usage } })
  registry.handleEvent('s', event)
  const [run] = registry.listAllLiveRuns()
  expect(run.usage).toMatchObject({
    totalTokens: 60,
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    estimatedCost: null
  })
  delete run.usage.byModel
  const range = { start: 0, end: 2000, timeZone: 'UTC' }
  const report = summarizeUsage([run], range)
  expect(report.legacyRuns).toBe(1)
  expect(report.unattributed?.unclassified).toBe(60)
  expect(usageTokens(summarizeUsage([run], { ...range, provider: 'custom' }).total)).toBe(0)
})
