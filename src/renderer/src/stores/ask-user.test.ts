// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { MAX_ANSWER, OTHER_ID, type AskRequest, type AskSnapshot } from '@shared/schemas/ask-user'
import { useAskUserStore } from './ask-user'
import { useSessionStore } from './sessions'

const RESUME_KEY = 'pi-harness:ask-user:reload'
const REQ_A = '11111111-1111-4111-8111-111111111111'
const REQ_B = '22222222-2222-4222-8222-222222222222'

function makeRequest(sessionId: string, requestId: string): AskRequest {
  return {
    sessionId,
    runId: `run-${sessionId}`,
    toolCallId: `call-${sessionId}`,
    agentId: `agent-${sessionId}`,
    requestId,
    status: 'pending',
    cwd: '/fixture',
    questions: [
      {
        questionId: 'q1',
        title: 'First?',
        selectionMode: 'single',
        options: [
          { optionId: 'o1', label: 'One' },
          { optionId: 'o2', label: 'Two' }
        ]
      },
      {
        questionId: 'q2',
        title: 'Second?',
        selectionMode: 'multiple',
        options: [{ optionId: 'o3', label: 'Three' }]
      }
    ]
  }
}

function mountStore(requests: AskRequest[]) {
  setActivePinia(createPinia())
  let dispatch!: (value: AskSnapshot) => void
  const snapshot: AskSnapshot = { revision: 1, requests }
  vi.stubGlobal('piSwitch', {
    on: (_name: string, handler: typeof dispatch) => {
      dispatch = handler
      return vi.fn()
    },
    agent: {
      pendingQuestions: () => Promise.resolve(snapshot),
      submitAnswers: vi.fn(async () => true)
    }
  })
  const store = useAskUserStore()
  const stop = store.setupListeners()
  return { store, stop, dispatch, sessions: useSessionStore() }
}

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

it('recovers valid draft A and active session when draft B exceeds MAX_ANSWER or is malformed', async () => {
  sessionStorage.setItem(
    RESUME_KEY,
    JSON.stringify({
      active: 'session-a',
      drafts: [
        {
          id: REQ_A,
          step: 1,
          collapsed: true,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
            {
              questionId: 'q2',
              skipped: false,
              selectedOptionIds: ['o3', OTHER_ID],
              customAnswer: 'keep me'
            }
          ]
        },
        {
          id: REQ_B,
          step: 0,
          collapsed: false,
          choices: [
            {
              questionId: 'q1',
              skipped: false,
              selectedOptionIds: [OTHER_ID],
              customAnswer: 'x'.repeat(MAX_ANSWER + 1)
            },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        },
        { id: 'not-a-uuid', step: 0, collapsed: false, choices: [] }
      ]
    })
  )
  const { store, stop } = mountStore([
    makeRequest('session-a', REQ_A),
    makeRequest('session-b', REQ_B)
  ])
  try {
    expect(await store.restoreSessions()).toBe('session-a')
    expect(store.current('session-a')).toMatchObject({
      step: 1,
      collapsed: true,
      choices: [
        { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
        {
          questionId: 'q2',
          skipped: false,
          selectedOptionIds: ['o3', OTHER_ID],
          customAnswer: 'keep me'
        }
      ]
    })
    expect(store.current('session-b')).toMatchObject({
      step: 0,
      collapsed: false,
      choices: [
        { questionId: 'q1', skipped: false, selectedOptionIds: [], customAnswer: '' },
        { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
      ]
    })
    expect(sessionStorage.getItem(RESUME_KEY)).toBeNull()
  } finally {
    stop()
  }
})

it('handles corrupt JSON, invalid root shapes, and non-string active without losing valid drafts', async () => {
  for (const bad of ['{broken', 'null', '[]', '"text"', JSON.stringify({ active: null, drafts: {} })]) {
    sessionStorage.setItem(RESUME_KEY, bad)
    const { store, stop } = mountStore([makeRequest('session-a', REQ_A)])
    try {
      expect(await store.restoreSessions()).toBeNull()
      expect(store.current('session-a')?.step).toBe(0)
    } finally {
      stop()
    }
  }

  sessionStorage.setItem(
    RESUME_KEY,
    JSON.stringify({
      active: 123,
      drafts: [
        {
          id: REQ_A,
          step: 1,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['o2'], customAnswer: '' },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        }
      ]
    })
  )
  const { store, stop } = mountStore([makeRequest('session-a', REQ_A)])
  try {
    expect(await store.restoreSessions()).toBeNull()
    expect(store.current('session-a')?.step).toBe(1)
    expect(store.current('session-a')?.choices[0].selectedOptionIds).toEqual(['o2'])
  } finally {
    stop()
  }
})

it('skips drafts with semantically invalid prior choices while keeping valid normalized ones', async () => {
  const invalidCases = [
    { questionId: 'q1', skipped: false, selectedOptionIds: ['o1', 'o2'], customAnswer: '' },
    { questionId: 'q1', skipped: false, selectedOptionIds: [OTHER_ID], customAnswer: '   ' },
    { questionId: 'q1', skipped: false, selectedOptionIds: [], customAnswer: '' }
  ]
  for (const prior of invalidCases) {
    sessionStorage.setItem(
      RESUME_KEY,
      JSON.stringify({
        active: 'session-a',
        drafts: [
          {
            id: REQ_A,
            step: 1,
            collapsed: false,
            choices: [
              prior,
              { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
            ]
          }
        ]
      })
    )
    const { store, stop } = mountStore([makeRequest('session-a', REQ_A)])
    try {
      expect(await store.restoreSessions()).toBeNull()
      expect(store.current('session-a')?.step).toBe(0)
      expect(store.current('session-a')?.choices[0].selectedOptionIds).toEqual([])
    } finally {
      stop()
    }
  }

  // Skip after selecting and leftover custom text after unselecting Other stay valid via answerFor().
  sessionStorage.setItem(
    RESUME_KEY,
    JSON.stringify({
      active: 'session-a',
      drafts: [
        {
          id: REQ_A,
          step: 1,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: true, selectedOptionIds: ['o1'], customAnswer: 'stale' },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        },
        {
          id: REQ_B,
          step: 1,
          collapsed: false,
          choices: [
            {
              questionId: 'q1',
              skipped: false,
              selectedOptionIds: ['o1'],
              customAnswer: 'leftover'
            },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        }
      ]
    })
  )
  const { store, stop } = mountStore([
    makeRequest('session-a', REQ_A),
    makeRequest('session-b', REQ_B)
  ])
  try {
    expect(await store.restoreSessions()).toBe('session-a')
    expect(store.current('session-a')?.step).toBe(1)
    expect(store.current('session-a')?.choices[0].skipped).toBe(true)
    expect(store.current('session-b')?.step).toBe(1)
    expect(store.current('session-b')?.choices[0]).toEqual({
      questionId: 'q1',
      skipped: false,
      selectedOptionIds: ['o1'],
      customAnswer: 'leftover'
    })
  } finally {
    stop()
  }
})

it('still rejects unknown request, out-of-range step, mismatched question, and unknown option', async () => {
  sessionStorage.setItem(
    RESUME_KEY,
    JSON.stringify({
      active: 'session-a',
      drafts: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          step: 0,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        },
        {
          id: REQ_A,
          step: 2,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
            { questionId: 'q2', skipped: false, selectedOptionIds: ['o3'], customAnswer: '' }
          ]
        },
        {
          id: REQ_A,
          step: 0,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' }
          ]
        },
        {
          id: REQ_A,
          step: 0,
          collapsed: false,
          choices: [
            { questionId: 'wrong', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        },
        {
          id: REQ_A,
          step: 0,
          collapsed: false,
          choices: [
            { questionId: 'q1', skipped: false, selectedOptionIds: ['missing'], customAnswer: '' },
            { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
          ]
        }
      ]
    })
  )
  const { store, stop } = mountStore([makeRequest('session-a', REQ_A)])
  try {
    expect(await store.restoreSessions()).toBeNull()
    expect(store.current('session-a')?.step).toBe(0)
    expect(store.current('session-a')?.choices[0].selectedOptionIds).toEqual([])
  } finally {
    stop()
  }
})

it('preserves existing reload key on pagehide before recovery completes', async () => {
  const existing = JSON.stringify({
    active: 'session-a',
    drafts: [
      {
        id: REQ_A,
        step: 1,
        collapsed: false,
        choices: [
          { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
          { questionId: 'q2', skipped: false, selectedOptionIds: [], customAnswer: '' }
        ]
      }
    ]
  })
  sessionStorage.setItem(RESUME_KEY, existing)
  setActivePinia(createPinia())
  let release!: (value: AskSnapshot) => void
  vi.stubGlobal('piSwitch', {
    on: () => vi.fn(),
    agent: {
      pendingQuestions: () =>
        new Promise<AskSnapshot>((resolve) => {
          release = resolve
        }),
      submitAnswers: vi.fn(async () => true)
    }
  })
  const store = useAskUserStore()
  const stop = store.setupListeners()
  try {
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(RESUME_KEY)).toBe(existing)
    release({ revision: 1, requests: [makeRequest('session-a', REQ_A)] })
    expect(await store.restoreSessions()).toBe('session-a')
    expect(store.current('session-a')?.step).toBe(1)
  } finally {
    stop()
  }
})

it('saves valid draft A on pagehide while skipping oversized draft B', async () => {
  const { store, stop, sessions } = mountStore([
    makeRequest('session-a', REQ_A),
    makeRequest('session-b', REQ_B)
  ])
  try {
    await store.restoreSessions()
    sessions.currentId = 'session-a'
    const draftA = store.current('session-a')!
    draftA.step = 1
    draftA.collapsed = true
    draftA.choices[0].selectedOptionIds = ['o1']
    draftA.choices[1].selectedOptionIds = [OTHER_ID]
    draftA.choices[1].customAnswer = 'valid note'
    const draftB = store.current('session-b')!
    draftB.choices[0].selectedOptionIds = [OTHER_ID]
    draftB.choices[0].customAnswer = 'x'.repeat(MAX_ANSWER + 1)

    window.dispatchEvent(new Event('pagehide'))
    const stored = JSON.parse(sessionStorage.getItem(RESUME_KEY)!)
    expect(stored.active).toBe('session-a')
    expect(stored.drafts).toHaveLength(1)
    expect(stored.drafts[0].id).toBe(REQ_A)
  } finally {
    stop()
  }

  const reloaded = mountStore([makeRequest('session-a', REQ_A), makeRequest('session-b', REQ_B)])
  try {
    expect(await reloaded.store.restoreSessions()).toBe('session-a')
    expect(reloaded.store.current('session-a')).toMatchObject({
      step: 1,
      collapsed: true,
      choices: [
        { questionId: 'q1', skipped: false, selectedOptionIds: ['o1'], customAnswer: '' },
        {
          questionId: 'q2',
          skipped: false,
          selectedOptionIds: [OTHER_ID],
          customAnswer: 'valid note'
        }
      ]
    })
    expect(reloaded.store.current('session-b')?.step).toBe(0)
  } finally {
    reloaded.stop()
  }
})

it('removes old key only after recovery when all in-memory drafts are invalid', async () => {
  const existing = JSON.stringify({ active: 'session-a', drafts: [] })
  sessionStorage.setItem(RESUME_KEY, existing)
  setActivePinia(createPinia())
  let dispatch!: (value: AskSnapshot) => void
  let release!: (value: AskSnapshot) => void
  vi.stubGlobal('piSwitch', {
    on: (_name: string, handler: typeof dispatch) => {
      dispatch = handler
      return vi.fn()
    },
    agent: {
      pendingQuestions: () =>
        new Promise<AskSnapshot>((resolve) => {
          release = resolve
        }),
      submitAnswers: vi.fn(async () => true)
    }
  })
  const store = useAskUserStore()
  const stop = store.setupListeners()
  try {
    dispatch({ revision: 1, requests: [makeRequest('session-b', REQ_B)] })
    const draftB = store.current('session-b')!
    draftB.choices[0].selectedOptionIds = [OTHER_ID]
    draftB.choices[0].customAnswer = 'x'.repeat(MAX_ANSWER + 1)

    // Before recover() runs, do not delete the unconsumed reload key.
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(RESUME_KEY)).toBe(existing)

    release({ revision: 0, requests: [] })
    await store.restoreSessions()
    // After recover() consumes the key, saving only invalid drafts clears it.
    sessionStorage.setItem(RESUME_KEY, existing)
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(RESUME_KEY)).toBeNull()
  } finally {
    stop()
  }
})

it('puts active draft first and falls back to active draft on storage quota error', async () => {
  const { store, stop, sessions } = mountStore([
    makeRequest('session-b', REQ_B),
    makeRequest('session-a', REQ_A)
  ])
  try {
    await store.restoreSessions()
    sessions.currentId = 'session-a'
    store.current('session-a')!.step = 1
    store.current('session-a')!.choices[0].selectedOptionIds = ['o1']
    store.current('session-b')!.choices[0].selectedOptionIds = ['o2']

    const origSetItem = Storage.prototype.setItem
    const calls: string[] = []
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      calls.push(value)
      if (calls.length === 1) throw new DOMException('Quota exceeded', 'QuotaExceededError')
      return origSetItem.call(this, key, value)
    })
    try {
      window.dispatchEvent(new Event('pagehide'))
    } finally {
      setItemSpy.mockRestore()
    }
    expect(calls).toHaveLength(2)
    expect(JSON.parse(calls[0]).drafts.map((d: { id: string }) => d.id)).toEqual([REQ_A, REQ_B])
    expect(JSON.parse(calls[1]).drafts.map((d: { id: string }) => d.id)).toEqual([REQ_A])
    expect(JSON.parse(sessionStorage.getItem(RESUME_KEY)!).drafts).toHaveLength(1)
  } finally {
    stop()
  }
})
