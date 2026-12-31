import { z } from 'zod'

export const ASK_USER = 'ask_user'
export const OTHER_ID = '__other__'
// Even 12 answers consisting entirely of JSON escapes must fit the 16 MiB RPC frame.
export const MAX_ANSWER = 80_000
const id = z.string().trim().min(1).max(128)
const option = z
  .object({
    optionId: id.optional(),
    label: z.string().max(500),
    description: z.string().max(2000).optional()
  })
  .strict()
const question = z
  .object({
    questionId: id.optional(),
    title: z.string().trim().min(1).max(4000),
    description: z.string().max(8000).optional(),
    selectionMode: z.enum(['single', 'multiple']).default('single'),
    options: z.array(option).max(64).default([])
  })
  .strict()
const input = z
  .object({
    requestId: id.optional(),
    questions: z.array(question).min(1).max(12)
  })
  .strict()

// Match only complete option labels, never conversation text or "other features".
const customLabel =
  /^(?:[a-z][.、)]\s*)?(?:其[他它](?:选项|選項|答案|方案|内容|內容)?|(?:自定义|自訂|自定義)(?:输入|輸入|答案|内容|內容|选项|選項)?|others?|custom|other option|other answer|custom answer|custom input|custom option|free text|write in|その他|カスタム|기타|직접 입력|другое|autre|sonstiges|andere[rs]?|benutzerdefiniert)(?:\s*(?:[(:/、,，·\-–—].*|\.{1,3}|…))?$/iu

function uniqueId(proposed: string | undefined, base: string, used: Set<string>) {
  let key = proposed || base
  for (let n = 1; used.has(key); n++) key = base + '-' + n
  used.add(key)
  return key
}

export function normalizeQuestions(value: unknown) {
  const parsed = input.parse(value)
  const questions = new Set<string>()
  const normalized = parsed.questions.map((item, i) => {
    const questionId = uniqueId(item.questionId, 'q' + (i + 1), questions)
    const used = new Set([OTHER_ID])
    const options = item.options.flatMap((entry, index) => {
      const label = entry.label.trim()
      if (!label || customLabel.test(label.normalize('NFKC'))) return []
      const optionId = uniqueId(entry.optionId, 'o' + (index + 1), used)
      return [{ ...entry, label, optionId }]
    })
    if (options.length > 25) throw new Error('Use at most 25 regular options per question')
    options.push({ optionId: OTHER_ID, label: 'Other' })
    return { ...item, questionId, options }
  })
  if (JSON.stringify(normalized).length > 120_000)
    throw new Error('Questions exceed the input limit')
  return normalized
}
export type AskQuestion = ReturnType<typeof normalizeQuestions>[number]

const identity = z
  .object({
    sessionId: z.string().min(1).max(512),
    runId: z.string().min(1).max(512),
    agentId: z.string().min(1).max(512),
    toolCallId: z.string().min(1).max(1024),
    requestId: z.string().uuid()
  })
  .strict()
export type AskIdentity = z.infer<typeof identity>
export type AskRequest = AskIdentity & { cwd: string; questions: AskQuestion[]; status: 'pending' }
export type AskSnapshot = { revision: number; requests: AskRequest[] }
const choice = z
  .object({
    questionId: id,
    selectedOptionIds: z.array(id).max(26),
    customAnswer: z.string().max(MAX_ANSWER).optional(),
    skipped: z.boolean()
  })
  .strict()
export const askSubmissionSchema = identity
  .extend({
    answers: z.array(choice).min(1).max(12)
  })
  .strict()
export type AskSubmission = z.infer<typeof askSubmissionSchema>
export type AskChoice = z.infer<typeof choice>

export function validChoice(question: AskQuestion, answer: AskChoice): boolean {
  const ids = answer.selectedOptionIds
  if (question.questionId !== answer.questionId || new Set(ids).size !== ids.length) return false
  if (answer.skipped) return !ids.length && answer.customAnswer === undefined
  if (!ids.length || (question.selectionMode === 'single' && ids.length !== 1)) return false
  if (!ids.every((id) => question.options.some((option) => option.optionId === id))) return false
  return ids.includes(OTHER_ID)
    ? Boolean(answer.customAnswer?.trim()) && answer.customAnswer!.length <= MAX_ANSWER
    : answer.customAnswer === undefined
}

export const askResultSchema = z.object({
  version: z.literal(1),
  requestId: z.string().uuid(),
  status: z.enum(['submitted', 'skipped', 'cancelled', 'interrupted', 'expired']),
  answers: z
    .array(
      choice.extend({
        title: z.string().max(4000),
        selectedOptions: z.array(z.object({ optionId: id, label: z.string().max(500) })).max(25)
      })
    )
    .max(12)
})
export type AskResult = z.infer<typeof askResultSchema>

export function buildAnswers(request: AskRequest, submission: AskSubmission): AskResult | null {
  if (request.questions.length !== submission.answers.length) return null
  const answers: AskResult['answers'] = []
  for (const [index, q] of request.questions.entries()) {
    const answer = submission.answers[index]
    if (!validChoice(q, answer)) return null
    const selectedOptions = q.options
      .filter((o) => o.optionId !== OTHER_ID && answer.selectedOptionIds.includes(o.optionId))
      .map(({ optionId, label }) => ({ optionId, label }))
    answers.push({ ...answer, title: q.title, selectedOptions })
  }
  return {
    version: 1,
    requestId: request.requestId,
    status: answers.every((a) => a.skipped) ? 'skipped' : 'submitted',
    answers
  }
}
