// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { OTHER_ID, type AskRequest, type AskSnapshot } from '@shared/schemas/ask-user'
import { useAskUserStore } from './ask-user'

afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it('ignores stale startup snapshots, preserves live drafts and coalesces double confirmation', async () => {
  setActivePinia(createPinia())
  let dispatch!: (value: AskSnapshot) => void
  let release!: (value: AskSnapshot) => void
  const initial = new Promise<AskSnapshot>((resolve) => {
    release = resolve
  })
  const submitAnswers = vi.fn(async () => true)
  const unsubscribe = vi.fn()
  vi.stubGlobal('piSwitch', {
    on: (_name: string, handler: typeof dispatch) => {
      dispatch = handler
      return unsubscribe
    },
    agent: { pendingQuestions: () => initial, submitAnswers }
  })
  const store = useAskUserStore()
  const stop = store.setupListeners()
  const request: AskRequest = {
    sessionId: 'one',
    runId: 'run',
    toolCallId: 'call',
    agentId: 'agent',
    requestId: 'e3363cf9-def3-4ce2-bf92-bd40b60189bf',
    status: 'pending',
    cwd: '/fixture',
    questions: [{ questionId: 'first', title: 'Task?', selectionMode: 'single', options: [] }]
  }
  try {
    const snapshot = { revision: 1, requests: [request] }
    dispatch(snapshot)
    const draft = store.current('one')!
    expect(draft.request.questions[0].options).toEqual([{ label: 'Other', optionId: OTHER_ID }])
    draft.choices[0].selectedOptionIds.push(OTHER_ID)
    draft.choices[0].customAnswer = ' keep this '
    dispatch(snapshot)
    release({ revision: 0, requests: [] })
    await flushPromises()
    expect(store.current('one')).toBe(draft)
    expect(store.current('two')).toBeNull()
    await Promise.all([store.submit(draft), store.submit(draft)])
    expect(submitAnswers).toHaveBeenCalledTimes(1)
    expect(submitAnswers).toHaveBeenCalledWith(
      expect.objectContaining({
        answers: [expect.objectContaining({ customAnswer: ' keep this ' })]
      })
    )
    dispatch({ revision: 2, requests: [] })
    dispatch(snapshot)
    expect(store.current('one')).toBeNull()
  } finally {
    stop()
  }
  expect(unsubscribe).toHaveBeenCalledTimes(1)
})
