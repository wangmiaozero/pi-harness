/**
 * Pi-Harness Agent Runtime boundary.
 *
 * Main application services and IPC depend on this interface, never on Pi SDK
 * types. PiAgentRuntime is the only implementation; adding another runtime is
 * intentionally out of scope.
 */

import type { AgentStateSnapshot, StartAgentSessionInput, ToolEntry } from '@shared/types/workspace'

export interface AgentPromptOptions {
  images?: unknown
  streamingBehavior?: 'steer' | 'followUp'
  /** Main-generated prompts can distinguish the current instruction from quoted history. */
  toolEnforcementText?: string
  sessionReferenceIds?: readonly string[]
}

export interface AgentRuntime {
  diagnostics(): { implementation: 'pi'; sdkLoaded: boolean }
  listRunning(): string[]
  getState(sessionId: string): Promise<AgentStateSnapshot | null>
  getSessionCwd?(sessionId: string): string | undefined
  getSessionLeaf?(sessionId: string): Promise<string | null | undefined>
  start(input: StartAgentSessionInput): Promise<{ sessionId: string; cwd: string }>
  prompt(sessionId: string, message: string, extras?: AgentPromptOptions): Promise<unknown>
  abort(sessionId: string): Promise<void>
  /** Dispose a live runtime wrapper without changing the persisted session. */
  stop(sessionId: string): Promise<void>
  command(sessionId: string, command: Record<string, unknown>): Promise<unknown>
  getTools(sessionId: string): Promise<ToolEntry[]>
  defaultToolNames(): string[]
  shutdownAll(): Promise<void>
}
