import { describe, expect, it, vi } from 'vitest'
import {
  MAX_ANSWER,
  OTHER_ID,
  askSubmissionSchema,
  normalizeQuestions,
  type AskRequest,
  type AskSnapshot,
  type AskSubmission
} from '@shared/schemas/ask-user'
import { AskUserService } from './ask-user'

const input = { questions: [{ title: 'Plan?', options: [{ optionId: 'a', label: 'Alpha' }] }] }
function fixture() {
  const events: AskSnapshot[] = []
  const runs = new Map(
    ['A', 'B'].map((id) => [
      id,
      { id: 'run-' + id, agentId: 'agent-' + id, status: 'tool-calling' as const, userWaitMs: 0 }
    ])
  )
  const service = new AskUserService(
    (id) => runs.get(id) ?? null,
    (snapshot) => events.push(snapshot)
  )
  const execute = (session = 'A', tool = 'call', params: unknown = input, signal?: AbortSignal) =>
    service.tool(session, '/fixture').execute(tool, params, signal)
  return { events, runs, service, execute }
}
function submission(request: AskRequest): AskSubmission {
  const { sessionId, agentId, runId, toolCallId, requestId } = request
  return {
    sessionId,
    agentId,
    runId,
    toolCallId,
    requestId,
    answers: request.questions.map((q) => ({
      questionId: q.questionId,
      selectedOptionIds: ['a'],
      skipped: false
    }))
  }
}

describe('ask_user protocol', () => {
  it('adds exactly one reserved last choice for every question and stays stable on the renderer', () => {
    const questions = normalizeQuestions({
      questions: [
        { questionId: 'q', title: 'Write in' },
        {
          questionId: 'q',
          title: 'Choose',
          selectionMode: 'multiple',
          options: [
            ...[
              '自定义',
              'Other',
              'E. 其他（自定义输入）',
              '自定义输入',
              '其他（自定义输入）',
              'Custom answer',
              'Sonstiges',
              'その他',
              '기타',
              'Другое',
              'Autre',
              ' '
            ].map((label) => ({ label })),
            { optionId: OTHER_ID, label: 'Other services' },
            { optionId: 'x', label: 'Red' },
            { optionId: 'x', label: 'Blue' }
          ]
        },
        { title: 'Max', options: Array.from({ length: 25 }, (_, i) => ({ label: String(i) })) }
      ]
    })
    expect(questions.map((q) => q.options.length)).toEqual([1, 4, 26])
    expect(new Set(questions.map((q) => q.questionId)).size).toBe(3)
    for (const q of questions) {
      expect(q.options.at(-1)?.optionId).toBe(OTHER_ID)
      expect(new Set(q.options.map((o) => o.optionId)).size).toBe(q.options.length)
    }
    expect(normalizeQuestions({ questions })).toEqual(questions)
  })
  it.each([
    {},
    { questions: [] },
    { questions: [{ title: ' ' }] },
    { questions: [{ title: 'x'.repeat(4001) }] },
    { questions: [{ title: 'x', options: [{ label: 'x'.repeat(501) }] }] },
    {
      questions: [
        { title: 'x', options: Array.from({ length: 26 }, (_, i) => ({ label: String(i) })) }
      ]
    }
  ])('rejects malformed or oversized input without a waiter %#', async (bad) => {
    const { service, execute } = fixture()
    await expect(execute('A', 'call', bad)).rejects.toThrow('Invalid ask_user')
    expect(service.snapshot().requests).toHaveLength(0)
  })
  it('preserves mixed free text byte for byte and returns a structured skip', async () => {
    const { execute, service } = fixture()
    const waiter = execute('A', 'call', {
      questions: [{ ...input.questions[0], selectionMode: 'multiple' }, { title: 'Skip' }]
    })
    const response = submission(service.snapshot().requests[0])
    const customAnswer = ' \t保持原样\n' + '🦊'.repeat(15000) + '  '
    response.answers[0].selectedOptionIds.push(OTHER_ID)
    response.answers[0].customAnswer = customAnswer
    response.answers[1].selectedOptionIds = []
    response.answers[1].skipped = true
    expect(service.submit(askSubmissionSchema.parse(response))).toBe(true)
    expect(service.submit(response)).toBe(false)
    const result = await waiter
    expect(result.content[0]).toEqual({
      type: 'text',
      text: JSON.stringify(result.details.askUser)
    })
    expect(result.details.askUser).toMatchObject({
      status: 'submitted',
      answers: [
        { selectedOptions: [{ optionId: 'a', label: 'Alpha' }], customAnswer },
        { skipped: true, selectedOptions: [] }
      ]
    })
  })
  it('rejects invalid answers and mismatched identities without consuming a pending call', async () => {
    const { service, execute } = fixture()
    const waiter = execute()
    const valid = submission(service.snapshot().requests[0])
    for (const field of ['agentId', 'sessionId', 'runId', 'toolCallId', 'requestId'])
      expect(service.submit({ ...valid, [field]: 'wrong' })).toBe(false)
    for (const change of [
      { questionId: 'wrong' },
      { selectedOptionIds: [] },
      { selectedOptionIds: ['unknown'] },
      { selectedOptionIds: ['a', 'a'] },
      { skipped: true },
      { customAnswer: 'hidden' },
      { selectedOptionIds: [OTHER_ID], customAnswer: ' \n' },
      { selectedOptionIds: [OTHER_ID], customAnswer: 'x'.repeat(MAX_ANSWER + 1) },
      { selectedOptionIds: ['a', OTHER_ID], customAnswer: 'x' }
    ]) {
      expect(() =>
        service.submit({ ...valid, answers: [{ ...valid.answers[0], ...change }] })
      ).toThrow('Invalid answer')
    }
    await expect(execute()).rejects.toThrow('Duplicate')
    expect(service.submit(valid)).toBe(true)
    await waiter
  })
  it('isolates concurrent agents, computes the union of waits and cancels once', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100)
    try {
      const { service, runs, execute, events } = fixture()
      const abort = new AbortController()
      const first = execute('A', 'first', input, abort.signal)
      const second = execute('B', 'first')
      clock.mockReturnValue(200)
      const third = execute('A', 'third')
      const [, b, c] = service.snapshot().requests
      expect(service.submit(submission(b))).toBe(true)
      await second
      abort.abort()
      expect((await first).details.askUser.status).toBe('cancelled')
      expect(service.waitingFor('A')).toBe(true)
      expect(service.waitingFor('B')).toBe(false)
      clock.mockReturnValue(3_600_100)
      const answer = submission(c)
      answer.answers[0].skipped = true
      answer.answers[0].selectedOptionIds = []
      service.submit(answer)
      expect((await third).details.askUser.status).toBe('skipped')
      expect(runs.get('A')?.userWaitMs).toBe(3_600_000)
      expect(runs.get('B')?.userWaitMs).toBe(100)
      expect(events.map((e) => e.requests.length)).toEqual([1, 2, 3, 2, 1, 0])
    } finally {
      clock.mockRestore()
    }
  })
  it('reaps an abandoned call only when its own run terminates', async () => {
    const { service, runs, execute } = fixture()
    const pending = execute()
    expect(runs.get('A')?.status).toBe('waiting')
    service.endRun('B', 'run-A', true)
    service.endRun('A', 'previous', false)
    expect(service.waitingFor('A')).toBe(true)
    service.endRun('A', 'run-A', true)
    expect((await pending).details.askUser.status).toBe('cancelled')
    expect(service.snapshot().requests).toHaveLength(0)
  })
  it('expires replaced runs and releases all other waiters on shutdown or bridge disconnect', async () => {
    const { service, runs, execute } = fixture()
    const abort = new AbortController()
    const first = execute()
    const second = execute('B', 'second', input, abort.signal)
    const third = execute('B', 'third')
    const late = submission(service.snapshot().requests[0])
    runs.delete('A')
    expect(service.submit(late)).toBe(false)
    abort.abort('interrupted')
    service.close()
    expect(
      (await Promise.all([first, second, third])).map((r) => r.details.askUser.status)
    ).toEqual(['expired', 'interrupted', 'interrupted'])
    expect(service.snapshot().requests).toHaveLength(0)
    await expect(execute('B')).rejects.toThrow('No active run')
  })
})
