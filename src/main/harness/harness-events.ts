import type { AgentEvent } from '@shared/types/workspace'
import type { HarnessEvent } from '@shared/types/harness'
import { redactSecretText } from '../services/logger'

export function mapAgentEvent(event: AgentEvent, timestamp = Date.now()): HarnessEvent[] {
  switch (event.type) {
    case 'agent_start':
      return [{ type: 'runtime.started', timestamp }]
    case 'agent_end':
      return []
    case 'agent_settled':
      return [
        ...(event.aborted === true ? [{ type: 'runtime.aborted' as const, timestamp }] : []),
        { type: 'runtime.idle', timestamp }
      ]
    case 'prompt_done':
      return event.success === false
        ? [
            {
              type: 'runtime.error',
              timestamp,
              message: redactSecretText(String(event.errorMessage ?? 'Agent error'))
            }
          ]
        : [{ type: 'prompt.completed', timestamp }]
    case 'prompt_error':
      return [
        {
          type: 'runtime.error',
          timestamp,
          message: redactSecretText(String(event.errorMessage ?? 'Agent error'))
        }
      ]
    case 'message_start':
      return [{ type: 'message.started', timestamp }]
    case 'message_end': {
      const completed = assistantCompletion(event.message, timestamp)
      return completed ? [completed] : []
    }
    case 'tool_execution_start':
      return [
        {
          type: 'tool.started',
          timestamp,
          toolCallId: event.toolCallId == null ? undefined : String(event.toolCallId),
          toolName: String(event.toolName ?? 'unknown')
        }
      ]
    case 'tool_execution_end':
      return [
        {
          type: 'tool.completed',
          timestamp,
          toolCallId: event.toolCallId == null ? undefined : String(event.toolCallId),
          toolName: String(event.toolName ?? 'unknown'),
          isError: event.isError === true
        }
      ]
    case 'compaction_start':
    case 'auto_compaction_start':
      return [
        {
          type: 'compaction.started',
          timestamp,
          automatic: event.type === 'auto_compaction_start' || event.reason !== 'manual'
        }
      ]
    case 'compaction_end':
    case 'auto_compaction_end':
      return [
        {
          type: 'compaction.completed',
          timestamp,
          automatic: event.type === 'auto_compaction_end' || event.reason !== 'manual',
          aborted: event.aborted === true
        }
      ]
    case 'queue_update':
      return [
        {
          type: 'queue.changed',
          timestamp,
          steering: Array.isArray(event.steering) ? event.steering.length : 0,
          followUp: Array.isArray(event.followUp) ? event.followUp.length : 0
        }
      ]
    case 'thinking_level_changed':
      return [{ type: 'thinking.changed', timestamp, level: String(event.level ?? 'off') }]
    default:
      return []
  }
}

/**
 * Assistant turn completions carry the authoritative per-message usage:
 * tokens, estimated cost and model identity. This is the single source the
 * Run Registry accumulates — never a second bookkeeping pipeline.
 */
export type AssistantCompletion = Extract<
  HarnessEvent,
  { type: 'message.started' | 'message.completed' }
>

export function assistantCompletion(
  raw: unknown,
  timestamp: number
): AssistantCompletion | undefined {
  const message = raw as
    | { role?: unknown; model?: unknown; provider?: unknown; stopReason?: unknown; usage?: unknown }
    | undefined
  if (message?.role !== 'assistant') return
  return {
    type: 'message.completed',
    timestamp,
    outcome:
      message.stopReason === 'error'
        ? 'failed'
        : message.stopReason === 'aborted'
          ? 'aborted'
          : 'succeeded',
    usage: piUsage(message.usage),
    ...(typeof message.model === 'string' && message.model ? { model: message.model } : {}),
    ...(typeof message.provider === 'string' && message.provider
      ? { provider: message.provider }
      : {})
  }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0
}

// Pi already separates cache hits/writes from input and includes reasoning in output.
// Some adapters only supply a total, or exclude cached tokens from that total.
function piUsage(raw: unknown): AssistantCompletion['usage'] {
  if (!raw || typeof raw !== 'object') return
  const usage = raw as Record<string, unknown>
  const input = count(usage.input)
  const output = count(usage.output)
  const cacheRead = count(usage.cacheRead)
  const cacheWrite = count(usage.cacheWrite)
  const reasoning = count(usage.reasoning)
  const total = Math.max(
    input + output + cacheRead + cacheWrite,
    count(usage.totalTokens) || count(usage.total)
  )
  const cost = (usage.cost as { total?: unknown } | undefined)?.total
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    total,
    ...(reasoning && reasoning <= output ? { reasoning } : {}),
    cost:
      typeof cost === 'number' && Number.isFinite(cost) && (cost > 0 || (cost === 0 && total > 0))
        ? cost
        : null
  }
}
