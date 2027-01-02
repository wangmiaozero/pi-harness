import { z } from 'zod'
import { defineStore } from 'pinia'
import { reactive, shallowReactive } from 'vue'
import { getApi } from '@renderer/composables/useApi'
import { useSessionStore } from './sessions'
import {
  normalizeQuestions,
  validChoice,
  OTHER_ID,
  MAX_ANSWER,
  type AskChoice,
  type AskRequest,
  type AskSnapshot
} from '@shared/schemas/ask-user'

export interface AskDraft {
  request: AskRequest
  step: number
  collapsed: boolean
  sending: boolean
  failed: boolean
  choices: (AskChoice & { customAnswer: string })[]
}

export function answerFor(choice: AskDraft['choices'][number]): AskChoice {
  const { questionId, skipped, selectedOptionIds, customAnswer } = choice
  return {
    questionId,
    skipped,
    selectedOptionIds: skipped ? [] : [...selectedOptionIds],
    ...(!skipped && selectedOptionIds.includes(OTHER_ID) ? { customAnswer } : {})
  }
}

// A reload can precede the first JSONL flush. Store only editable fields in
// this tab, once on pagehide. Always recover the identity from Main.
const resumeKey = 'pi-harness:ask-user:reload'
const draftSchema = z.object({
  id: z.string().uuid(),
  step: z.number().int().min(0),
  collapsed: z.boolean(),
  choices: z
    .array(
      z.object({
        questionId: z.string(),
        skipped: z.boolean(),
        selectedOptionIds: z.array(z.string()).max(26),
        customAnswer: z.string().max(MAX_ANSWER)
      })
    )
    .max(12)
})

type SavedDraft = z.infer<typeof draftSchema>

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function matchesDraft(draft: AskDraft, item: SavedDraft) {
  if (item.step >= draft.choices.length || draft.choices.length !== item.choices.length)
    return false
  return item.choices.every(
    (c, i) =>
      c.questionId === draft.choices[i].questionId &&
      c.selectedOptionIds.every((id) =>
        draft.request.questions[i].options.some((o) => o.optionId === id)
      ) &&
      (i >= item.step || validChoice(draft.request.questions[i], answerFor(c)))
  )
}

export const useAskUserStore = defineStore('ask-user', () => {
  const drafts = shallowReactive(new Map<string, AskDraft>())
  let revision = -1
  let ready = Promise.resolve()
  let resumeSession: string | null = null
  let recovered = false

  function saveForReload() {
    if (!drafts.size) return
    const active = useSessionStore().currentId
    const saved: { sessionId: string; entry: SavedDraft }[] = []
    for (const draft of drafts.values()) {
      const parsed = draftSchema.safeParse({
        id: draft.request.requestId,
        step: draft.step,
        collapsed: draft.collapsed,
        choices: draft.choices
      })
      if (!parsed.success || !matchesDraft(draft, parsed.data)) continue
      saved.push({ sessionId: draft.request.sessionId, entry: parsed.data })
    }
    if (!saved.length) {
      if (recovered) {
        try {
          sessionStorage.removeItem(resumeKey)
        } catch {
          /* Main still owns the live request if tab storage is unavailable. */
        }
      }
      return
    }
    saved.sort((a, b) => Number(b.sessionId === active) - Number(a.sessionId === active))
    const write = (entries: SavedDraft[]) =>
      sessionStorage.setItem(resumeKey, JSON.stringify({ active, drafts: entries }))
    try {
      write(saved.map((item) => item.entry))
    } catch {
      const activeDraft = saved.find((item) => item.sessionId === active)
      if (activeDraft && saved.length > 1) {
        try {
          write([activeDraft.entry])
        } catch {
          /* Main still owns the live request if tab storage is unavailable. */
        }
      }
    }
  }

  function recover() {
    let raw: string | null
    try {
      raw = sessionStorage.getItem(resumeKey)
      sessionStorage.removeItem(resumeKey)
    } catch {
      return
    }
    recovered = true
    if (!raw || !drafts.size) return
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (!isPlainObject(parsed) || !Array.isArray(parsed.drafts)) return
    const active = typeof parsed.active === 'string' ? parsed.active : null
    for (const rawItem of parsed.drafts) {
      const result = draftSchema.safeParse(rawItem)
      if (!result.success) continue
      const item = result.data
      const draft = drafts.get(item.id)
      if (!draft || !matchesDraft(draft, item)) continue
      draft.choices = item.choices
      draft.step = item.step
      draft.collapsed = item.collapsed
      if (draft.request.sessionId === active) resumeSession = active
    }
  }

  async function restoreSessions() {
    await ready
    const sessions = useSessionStore()
    for (const { request } of drafts.values()) {
      sessions.addTransientSession(request.sessionId, request.cwd, request.questions[0].title)
    }
    const previous = resumeSession
    resumeSession = null
    return previous && current(previous) ? previous : null
  }

  function reconcile(snapshot: AskSnapshot) {
    if (snapshot.revision <= revision) return
    revision = snapshot.revision
    const live = new Set(snapshot.requests.map((item) => item.requestId))
    for (const key of drafts.keys()) if (!live.has(key)) drafts.delete(key)
    for (const request of snapshot.requests) {
      if (drafts.has(request.requestId)) continue
      // The renderer also reserves the last slot, even across bridge versions.
      const questions = normalizeQuestions({ questions: request.questions })
      drafts.set(
        request.requestId,
        reactive({
          request: { ...request, questions },
          sending: false,
          failed: false,
          collapsed: false,
          step: 0,
          choices: questions.map(({ questionId }) => ({
            questionId,
            selectedOptionIds: [],
            customAnswer: '',
            skipped: false
          }))
        })
      )
    }
  }

  function setupListeners() {
    const api = getApi()
    const unsubscribe = api.on('ask-user-changed', reconcile)
    window.addEventListener('pagehide', saveForReload)
    ready = api.agent
      .pendingQuestions()
      .then(reconcile)
      .then(recover)
      .catch(() => {})
    return () => {
      window.removeEventListener('pagehide', saveForReload)
      unsubscribe()
    }
  }

  function current(sessionId: string | null) {
    for (const draft of drafts.values()) if (draft.request.sessionId === sessionId) return draft
    return null
  }

  async function submit(draft: AskDraft) {
    const { requestId, runId, agentId, sessionId, toolCallId } = draft.request
    if (draft.sending || !drafts.has(requestId)) return
    draft.sending = true
    draft.failed = false
    try {
      const accepted = await getApi().agent.submitAnswers({
        requestId,
        runId,
        agentId,
        sessionId,
        toolCallId,
        answers: draft.choices.map(answerFor)
      })
      drafts.delete(requestId)
      return accepted
    } catch {
      draft.failed = true
      return false
    } finally {
      draft.sending = false
    }
  }
  return { current, submit, setupListeners, restoreSessions }
})
