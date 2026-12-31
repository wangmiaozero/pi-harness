import { randomUUID } from 'node:crypto'
import { Type } from 'typebox'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import {
  ASK_USER,
  buildAnswers,
  normalizeQuestions,
  type AskRequest,
  type AskResult,
  type AskSubmission,
  type AskSnapshot
} from '@shared/schemas/ask-user'
import type { HarnessRun } from '@shared/types/harness'
import { AgentError, ValidationError } from '../services/errors'

const optionalId = Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
const parameters = Type.Object(
  {
    requestId: optionalId,
    questions: Type.Array(
      Type.Object(
        {
          questionId: optionalId,
          title: Type.String({ minLength: 1, maxLength: 4000 }),
          description: Type.Optional(Type.String({ maxLength: 8000 })),
          selectionMode: Type.Optional(Type.String({ enum: ['single', 'multiple'] })),
          options: Type.Optional(
            Type.Array(
              Type.Object(
                {
                  optionId: optionalId,
                  label: Type.String({ maxLength: 500 }),
                  description: Type.Optional(Type.String({ maxLength: 2000 }))
                },
                { additionalProperties: false }
              ),
              { maxItems: 64 }
            )
          )
        },
        { additionalProperties: false }
      ),
      { minItems: 1, maxItems: 12 }
    )
  },
  { additionalProperties: false }
)

type Pending = {
  request: AskRequest
  finish: (result: AskResult) => void
  cancel: (status: 'expired' | 'cancelled' | 'interrupted') => void
}
type Run = Pick<HarnessRun, 'id' | 'agentId' | 'status' | 'userWaitMs' | 'userWaitStartedAt'>

/** Owns only live Pi invocations. JSONL replay never creates a waiter. */
export class AskUserService {
  private readonly pending = new Map<string, Pending>()
  private revision = 0
  private closed = false

  constructor(
    private readonly currentRun: (sessionId: string) => Run | null,
    private readonly notify: (snapshot: AskSnapshot) => void
  ) {}

  tool(sessionId: string, cwd: string) {
    return {
      name: ASK_USER,
      label: 'Ask User',
      description:
        'Pause for an explicit user decision when missing information materially changes the outcome. Group related questions, give concise trade-offs, use single or multiple selection, or omit options for free text. The desktop always adds Other. Never ask for secrets, permissions or safety approval.',
      promptSnippet: 'Request a consequential user decision and wait for the actual answer.',
      promptGuidelines: [
        'Use ask_user for material ambiguities or design and business choices that cannot be resolved from context. Do not ask about routine details, already answered questions or choices delegated to you. Do not repeat skipped questions or treat answers as permission to use tools.'
      ],
      parameters,
      execute: async (toolCallId, args, signal) => {
        const result = await this.ask(sessionId, cwd, toolCallId, args, signal)
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          details: { askUser: result }
        }
      }
    } satisfies ToolDefinition
  }

  waitingFor(sessionId: string) {
    for (const { request } of this.pending.values())
      if (request.sessionId === sessionId) return true
    return false
  }

  snapshot(): AskSnapshot {
    return { revision: this.revision, requests: [...this.pending.values()].map((p) => p.request) }
  }

  private changed() {
    this.revision++
    try {
      this.notify(this.snapshot())
    } catch {
      // The renderer can disappear between isDestroyed() and send(). A new
      // renderer retrieves the live snapshot without rejecting a Pi call.
    }
  }

  private ask(
    sessionId: string,
    cwd: string,
    toolCallId: string,
    args: unknown,
    signal?: AbortSignal
  ) {
    const run = this.currentRun(sessionId)
    signal?.throwIfAborted()
    if (this.closed || !run || !toolCallId || toolCallId.length > 1024)
      throw new AgentError('No active run for this question')
    for (const entry of this.pending.values()) {
      if (entry.request.runId === run.id && entry.request.toolCallId === toolCallId)
        throw new AgentError('Duplicate question call')
    }
    let questions
    try {
      questions = normalizeQuestions(args)
    } catch {
      throw new ValidationError(
        'Invalid ask_user questions. Use 1–12 concise questions with up to 25 options each.'
      )
    }
    const request: AskRequest = {
      sessionId,
      cwd,
      agentId: run.agentId ?? sessionId,
      runId: run.id,
      toolCallId,
      requestId: randomUUID(),
      questions,
      status: 'pending'
    }
    return new Promise<AskResult>((resolve) => {
      const finish = (result: AskResult) => {
        if (!this.pending.delete(request.requestId)) return
        signal?.removeEventListener('abort', abort)
        if (![...this.pending.values()].some((p) => p.request.runId === run.id)) {
          const start = run.userWaitStartedAt ?? Date.now()
          delete run.userWaitStartedAt
          run.userWaitMs = (run.userWaitMs ?? 0) + Math.max(0, Date.now() - start)
          if (run.status === 'waiting') run.status = 'tool-calling'
        }
        resolve(result)
        this.changed()
      }
      const cancel = (status: 'expired' | 'cancelled' | 'interrupted') =>
        finish({ version: 1, requestId: request.requestId, status, answers: [] })
      const abort = () => cancel(signal?.reason === 'interrupted' ? 'interrupted' : 'cancelled')
      run.userWaitStartedAt ??= Date.now()
      run.status = 'waiting'
      this.pending.set(request.requestId, { request, finish, cancel })
      signal?.addEventListener('abort', abort, { once: true })
      this.changed()
    })
  }

  submit(submission: AskSubmission): boolean {
    const entry = this.pending.get(submission.requestId)
    if (!entry) return false
    const { request } = entry
    if (
      request.sessionId !== submission.sessionId ||
      request.agentId !== submission.agentId ||
      request.runId !== submission.runId ||
      request.toolCallId !== submission.toolCallId
    )
      return false
    if (this.currentRun(request.sessionId)?.id !== request.runId) {
      entry.cancel('expired')
      return false
    }
    const result = buildAnswers(request, submission)
    if (!result) throw new ValidationError('Invalid answer for this question')
    entry.finish(result)
    return true
  }

  endRun(sessionId: string, runId: string, cancelled: boolean) {
    for (const entry of this.pending.values()) {
      if (entry.request.sessionId === sessionId && entry.request.runId === runId)
        entry.cancel(cancelled ? 'cancelled' : 'interrupted')
    }
  }

  close() {
    this.closed = true
    for (const entry of this.pending.values()) entry.cancel('interrupted')
  }
}
