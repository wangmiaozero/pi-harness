import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { AgentStateSnapshot } from '@shared/types/workspace'
import type {
  HarnessArtifact,
  HarnessCapabilities,
  HarnessEvent,
  HarnessRun,
  HarnessState,
  HarnessStats
} from '@shared/types/harness'
import type { HarnessAdapter } from './harness-types'
import { DEFAULT_STORE_SETTINGS, HarnessRuntime } from './harness-runtime'
import { DEFAULT_POLICY_CONFIG } from './policy/policy-defaults'
import { EMPTY_CHECKPOINT_STORE } from './checkpoint/checkpoint-service'
import { EMPTY_EVALUATION_STORE } from './evaluation/evaluation-service'
import { EMPTY_ARTIFACT_STORE } from './artifacts/artifact-service'
import { EMPTY_TRACE_STORE } from './trace/trace-repository'
import { EMPTY_BASELINE_STORE } from './regression/regression-service'
import type { FileUndoService } from './file-undo/file-undo-service'
import { JsonStore } from '../services/storage'

// Retention and run finalization can outlive the assertion that triggered them.
// Keep their writes local to each runtime so they cannot race directory cleanup.
class MemoryStore<T extends object> extends JsonStore<T> {
  private value: T

  constructor(initial: T) {
    super('', initial)
    this.value = structuredClone(initial)
  }

  override peek(): T {
    return this.value
  }

  override async read(): Promise<T> {
    return this.value
  }

  override async write(next: T): Promise<void> {
    this.value = next
  }

  override async mutate(operation: { apply(current: T): T }): Promise<T> {
    this.value = operation.apply(this.value)
    return this.value
  }
}

function createRuntime(
  adapter: HarnessAdapter,
  fileUndo?: FileUndoService,
  policyStore: JsonStore<typeof DEFAULT_POLICY_CONFIG> = new MemoryStore(DEFAULT_POLICY_CONFIG)
): HarnessRuntime {
  return new HarnessRuntime(adapter, {
    fileUndo,
    policyStore,
    checkpointStore: new MemoryStore(EMPTY_CHECKPOINT_STORE),
    runStore: new MemoryStore({ schemaVersion: 1, runs: [] }),
    traceStore: new MemoryStore(EMPTY_TRACE_STORE),
    artifactStore: new MemoryStore(EMPTY_ARTIFACT_STORE),
    evaluationStore: new MemoryStore(EMPTY_EVALUATION_STORE),
    baselineStore: new MemoryStore(EMPTY_BASELINE_STORE),
    storeSettingsStore: new MemoryStore(DEFAULT_STORE_SETTINGS)
  })
}

describe('HarnessRuntime', () => {
  it('checks turn ownership and active execution before undoing files', async () => {
    const { adapter } = createAdapter()
    const undo = {
      undo: vi.fn(async () => ({
        available: false,
        undone: true,
        fileCount: 1,
        remainingCount: 0
      })),
      status: vi.fn(),
      seal: vi.fn(async () => undefined)
    }
    const runtime = createRuntime(adapter, undo as unknown as FileUndoService)
    await runtime.start({ sessionId: 'session-1' })
    await runtime.prompt('session-1', 'edit')
    const [run] = await runtime.listRuns('session-1')
    await expect(runtime.undoRunFiles('other-session', run.id)).rejects.toThrow()
    vi.mocked(adapter.getAgentState).mockResolvedValue({ ...agentState(), status: 'starting' })
    await expect(runtime.undoRunFiles('session-1', run.id)).rejects.toThrow('Stop the agent')
    expect(undo.undo).not.toHaveBeenCalled()
    vi.mocked(adapter.getAgentState).mockResolvedValue(agentState())
    await expect(runtime.undoRunFiles('session-1', run.id)).resolves.toMatchObject({ undone: true })
    expect(undo.undo).toHaveBeenCalledExactlyOnceWith('session-1', run.id)
  })

  it('tracks runs in the timeline while delegating execution to Pi', async () => {
    const { adapter, emitAgentEvent } = createAdapter()
    const runtime = createRuntime(adapter)
    const listener = vi.fn()
    runtime.onEvent(listener)

    await runtime.start({ sessionId: 'session-1' })
    await runtime.prompt('session-1', 'hello')
    emitAgentEvent({ type: 'tool.started', timestamp: 3, toolName: 'read' })
    emitAgentEvent({ type: 'tool.completed', timestamp: 4, toolName: 'read' })

    expect(adapter.startSession).toHaveBeenCalledWith({ sessionId: 'session-1' })
    expect(adapter.prompt).toHaveBeenCalledWith('session-1', 'hello', {})
    expect(runtime.getTimeline('session-1').map((event) => event.type)).toEqual([
      'session.started',
      'prompt.started',
      'run.started',
      'tool.started',
      'tool.completed'
    ])
    // The run is still open until the agent turn settles.
    const runs = await runtime.listRuns('session-1')
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ status: 'running', prompt: 'hello' })
    expect(listener).toHaveBeenCalled()
  })

  it('settles a failed run with usage, tool failures and a derived event', async () => {
    const { adapter, emitAgentEvent } = createAdapter()
    const runtime = createRuntime(adapter)
    const events: HarnessEvent[] = []
    runtime.onEvent(({ event }) => events.push(event))

    await runtime.start({ sessionId: 'session-1' })
    await runtime.prompt('session-1', 'run tests')
    emitAgentEvent({
      type: 'message.completed',
      timestamp: 2,
      usage: { input: 100, output: 50, cacheRead: 10, cacheWrite: 0, total: 160, cost: 0.01 },
      model: 'test-model',
      provider: 'test-provider'
    })
    emitAgentEvent({ type: 'tool.started', timestamp: 3, toolName: 'bash' })
    emitAgentEvent({ type: 'tool.completed', timestamp: 4, toolName: 'bash', isError: true })
    emitAgentEvent({ type: 'runtime.error', timestamp: 5, message: 'boom' })

    await vi.waitFor(() => {
      expect(events.some((event) => event.type === 'run.failed')).toBe(true)
    })
    const run = (await runtime.listRuns('session-1')).find((item) => item.source === 'live')
    expect(run).toMatchObject({
      status: 'failed',
      toolCallCount: 1,
      toolFailureCount: 1,
      error: 'boom'
    })
    expect(run?.usage).toMatchObject({ totalTokens: 160, estimatedCost: 0.01 })
    expect(run?.model).toBe('test-model')
    expect(run?.steps.some((step) => step.kind === 'tool' && step.status === 'failed')).toBe(true)
  })

  it('keeps legacy tool presets extension-safe and Inspector selections exact', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)

    await runtime.command('session-1', { type: 'set_tools', toolNames: ['read'] })
    await runtime.setTools('session-1', ['read'])

    expect(adapter.setTools).toHaveBeenNthCalledWith(1, 'session-1', ['read'], {
      preserveExtensionTools: true
    })
    expect(adapter.setTools).toHaveBeenNthCalledWith(2, 'session-1', ['read'], {
      preserveExtensionTools: false
    })
  })

  it('records unsupported operation failures without swallowing the adapter error', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)
    vi.mocked(adapter.prompt).mockRejectedValueOnce(
      Object.assign(new Error('Prompt unavailable'), { code: 'CAPABILITY_NOT_SUPPORTED' })
    )

    await expect(runtime.prompt('session-1', 'hello')).rejects.toMatchObject({
      code: 'CAPABILITY_NOT_SUPPORTED'
    })
    expect(
      runtime
        .getTimeline('session-1')
        .some((event) => event.type === 'runtime.error' && event.message === 'Prompt unavailable')
    ).toBe(true)
  })

  it('maps normal Pi compaction no-ops into a non-error timeline event', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)
    vi.mocked(adapter.compact).mockResolvedValueOnce({
      cancelled: true,
      reason: 'session-too-small'
    })

    await runtime.compact('session-1')

    expect(runtime.getTimeline('session-1').at(-1)).toMatchObject({
      type: 'compaction.skipped',
      reason: 'session-too-small'
    })
  })

  it('turns policy decision reports into timeline events', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)
    await runtime.start({ sessionId: 'session-1' })

    runtime.recordPolicyDecision('session-1', {
      sessionId: 'session-1',
      domain: 'shell',
      decision: 'deny',
      target: 'rm -rf /',
      rule: 'shell.denyCommands: rm -rf*',
      allowed: false
    })

    expect(runtime.getTimeline('session-1').at(-1)).toMatchObject({
      type: 'policy.denied',
      target: 'rm -rf /'
    })
  })

  it('persists policy updates and exposes them through snapshots', async ({ onTestFinished }) => {
    const { adapter } = createAdapter()
    const dir = mkdtempSync(path.join(tmpdir(), 'pi-harness-test-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const policyStore = new JsonStore(path.join(dir, 'policy.json'), DEFAULT_POLICY_CONFIG)
    const runtime = createRuntime(adapter, undefined, policyStore)

    const snapshot = await runtime.updatePolicy({
      ...structuredClone(DEFAULT_POLICY_CONFIG),
      git: { ...DEFAULT_POLICY_CONFIG.git, push: 'deny' }
    })

    expect(snapshot.config.git.push).toBe('deny')
    policyStore.invalidate()
    expect((await runtime.getPolicySnapshot()).config.git.push).toBe('deny')
  })

  it('creates checkpoints anchored at the current session leaf', async () => {
    const { adapter } = createAdapter()
    vi.mocked(adapter.getSession).mockResolvedValue({
      sessionId: 'session-1',
      persisted: true,
      leafId: 'entry-7',
      entries: []
    })
    const runtime = createRuntime(adapter)
    await runtime.start({ sessionId: 'session-1' })

    const checkpoint = await runtime.createCheckpoint('session-1', {
      reason: 'manual',
      includeGit: false
    })

    expect(checkpoint).toMatchObject({
      sessionId: 'session-1',
      sessionEntryId: 'entry-7',
      kind: 'session'
    })
    expect(await runtime.listCheckpoints('session-1')).toHaveLength(1)
  })

  it('backfills missing file artifacts when an existing session is loaded', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)
    const targetRun = completedWriteRun()
    const artifact = fileArtifact(targetRun)
    vi.spyOn(runtime, 'listRuns').mockResolvedValue([targetRun])
    vi.spyOn(runtime.artifacts, 'list').mockResolvedValueOnce([]).mockResolvedValueOnce([artifact])
    const backfill = vi
      .spyOn(runtime.artifacts, 'ensureFileArtifactsForRun')
      .mockResolvedValue([artifact])

    await expect(runtime.listArtifacts('session-1')).resolves.toEqual([artifact])
    expect(backfill).toHaveBeenCalledWith(targetRun)
  })

  it('does not scan command-only runs for file artifacts', async () => {
    const { adapter } = createAdapter()
    const runtime = createRuntime(adapter)
    const commandRun = completedWriteRun()
    commandRun.steps = [
      { id: 'step-1', kind: 'tool', name: 'bash', status: 'success', startedAt: 1 }
    ]
    vi.spyOn(runtime, 'listRuns').mockResolvedValue([commandRun])
    vi.spyOn(runtime.artifacts, 'list').mockResolvedValue([])
    const backfill = vi.spyOn(runtime.artifacts, 'ensureFileArtifactsForRun')

    await expect(runtime.listArtifacts('session-1')).resolves.toEqual([])
    expect(backfill).not.toHaveBeenCalled()
  })
})

function completedWriteRun(): HarnessRun {
  return {
    id: 'run-write',
    sessionId: 'session-1',
    parentRunId: null,
    relation: 'original',
    forkedFromRunId: null,
    forkedFromEventId: null,
    forkedFromCheckpointId: null,
    status: 'success',
    source: 'live',
    anchorEntryId: 'entry-1',
    cwd: '/tmp/project',
    agentId: null,
    taskId: null,
    orchestrationId: null,
    startedAt: 1,
    finishedAt: 2,
    model: 'test-model',
    provider: 'test-provider',
    prompt: 'create a file',
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      estimatedCost: null
    },
    toolCallCount: 1,
    toolFailureCount: 0,
    contextUsage: null,
    result: 'done',
    error: null,
    budgetExceeded: null,
    steps: [{ id: 'step-1', kind: 'tool', name: 'write', status: 'success', startedAt: 1 }],
    checkpointIds: []
  }
}

function fileArtifact(run: HarnessRun): HarnessArtifact {
  return {
    id: 'artifact-file',
    runId: run.id,
    sessionId: run.sessionId,
    type: 'file',
    name: 'page.html',
    path: 'page.html',
    createdAt: 2,
    sourceEventId: null,
    producedByAgentId: null,
    producedByTaskId: null,
    consumedByAgentIds: [],
    consumedByTaskIds: [],
    metadata: { resolvedPath: '/tmp/project/page.html' }
  }
}

function createAdapter() {
  let eventListener: ((event: HarnessEvent) => void) | null = null
  const adapter: HarnessAdapter = {
    diagnostics: vi.fn(() => ({ implementation: 'pi' as const, sdkLoaded: true })),
    listRunning: vi.fn(() => []),
    startSession: vi.fn(async () => ({ sessionId: 'session-1', cwd: '/tmp/project' })),
    stopSession: vi.fn(async () => undefined),
    prompt: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
    steer: vi.fn(async () => undefined),
    followUp: vi.fn(async () => undefined),
    getAgentState: vi.fn(async () => agentState()),
    getState: vi.fn(async () => harnessState()),
    getCapabilities: vi.fn(async () => capabilities()),
    getTools: vi.fn(async () => [{ name: 'read', description: 'Read', active: true }]),
    setTools: vi.fn(async () => undefined),
    setModel: vi.fn(async () => undefined),
    setThinkingLevel: vi.fn(async () => undefined),
    setPermissionMode: vi.fn(async () => undefined),
    respondPermission: vi.fn(() => false),
    compact: vi.fn(async () => undefined),
    abortCompaction: vi.fn(async () => undefined),
    setAutoCompaction: vi.fn(async () => undefined),
    fork: vi.fn(async () => ({ cancelled: false, newSessionId: 'session-2' })),
    navigateTree: vi.fn(async () => undefined),
    getStats: vi.fn(async () => stats()),
    getSession: vi.fn(async () => ({
      sessionId: 'session-1',
      persisted: true,
      leafId: null,
      entries: []
    })),
    subscribe: vi.fn((_sessionId, listener) => {
      eventListener = listener
      return () => {
        eventListener = null
      }
    }),
    executeAgentCommand: vi.fn(async () => undefined),
    defaultToolNames: vi.fn(() => ['read']),
    shutdownAll: vi.fn(async () => undefined)
  }
  return {
    adapter,
    emitAgentEvent(event: HarnessEvent) {
      eventListener?.(event)
    }
  }
}

function capabilities(): HarnessCapabilities {
  return {
    prompt: true,
    abort: true,
    steering: true,
    followUp: true,
    compaction: true,
    abortCompaction: true,
    autoCompaction: true,
    autoRetry: true,
    thinkingLevel: true,
    tools: true,
    skills: true,
    extensions: true,
    sessionFork: true,
    sessionTree: true,
    modelSwitch: true,
    contextUsage: true,
    stats: true
  }
}

function agentState(): AgentStateSnapshot {
  return {
    sessionId: 'session-1',
    sessionFile: '/tmp/session.jsonl',
    status: 'idle',
    isStreaming: false,
    isPromptRunning: false,
    isBashRunning: false,
    isCompacting: false,
    autoCompactionEnabled: true,
    thinkingLevel: 'off',
    contextUsage: null,
    pendingMessageCount: 0,
    queuedMessages: { steering: [], followUp: [] }
  }
}

function stats(): HarnessStats {
  return { sessionId: 'session-1', activeTools: 1, pendingMessages: 0 }
}

function harnessState(): HarnessState {
  return {
    sessionId: 'session-1',
    runtime: {
      status: 'idle',
      isStreaming: false,
      isPromptRunning: false,
      isBashRunning: false,
      isCompacting: false
    },
    thinking: { level: 'off', options: ['off'] },
    context: null,
    compaction: { auto: true, running: false },
    queue: { pendingMessages: 0, steering: [], followUp: [] },
    tools: [{ name: 'read', description: 'Read', active: true }],
    capabilities: capabilities(),
    stats: stats()
  }
}
