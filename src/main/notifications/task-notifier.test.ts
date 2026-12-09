import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const isSupported = vi.fn(() => true)
  class FakeNotification {
    static instances: FakeNotification[] = []
    static isSupported = isSupported
    readonly handlers = new Map<string, () => void>()
    readonly show = vi.fn()
    constructor(public options: { title: string; body: string }) {
      FakeNotification.instances.push(this)
    }
    on(event: string, handler: () => void): this {
      this.handlers.set(event, handler)
      return this
    }
    click(): void {
      this.handlers.get('click')?.()
    }
  }
  return { FakeNotification, isSupported, Notification: FakeNotification }
})

vi.mock('electron', () => ({ Notification: mocks.Notification }))

import type { HarnessEvent } from '@shared/types/harness'
import {
  createTaskCompletionNotifier,
  promptPreview,
  sessionErrorContent,
  showTaskNotification,
  taskCompletionContent
} from './task-notifier'

const runStarted = (runId: string, prompt: string): HarnessEvent => ({
  type: 'run.started',
  timestamp: 1,
  runId,
  prompt
})
const runFailed = (runId: string, error?: string): HarnessEvent => ({
  type: 'run.failed',
  timestamp: 2,
  runId,
  ...(error ? { error } : {})
})
const runEnded = (runId: string): HarnessEvent => ({
  type: 'run.completed',
  timestamp: 2,
  runId,
  status: 'success'
})

function notifier(options: { language?: 'zh-CN' | 'en-US'; reveal?: () => void }) {
  const show = vi.fn()
  const instance = createTaskCompletionNotifier({
    language: () => options.language ?? 'en-US',
    appLocale: () => 'en-US',
    reveal: options.reveal ?? vi.fn(),
    show
  })
  return { instance, show }
}

beforeEach(() => {
  mocks.FakeNotification.instances = []
  mocks.isSupported.mockReturnValue(true)
  vi.clearAllMocks()
})

describe('task completion content', () => {
  it('localizes the title and previews the prompt', () => {
    expect(taskCompletionContent('zh-CN', 'en-US', '修复登录')).toEqual({
      title: '任务完成',
      body: '已完成：修复登录'
    })
    expect(taskCompletionContent('en-US', 'en-US', 'fix login')).toEqual({
      title: 'Task completed',
      body: 'Finished: fix login'
    })
    expect(taskCompletionContent('auto', 'zh-CN', null).title).toBe('任务完成')
    expect(taskCompletionContent('auto', 'en-US', null).title).toBe('Task completed')
  })

  it('falls back to an app-level body without a prompt', () => {
    expect(taskCompletionContent('zh-CN', 'zh-CN', null).body).toBe('Pi-Harness 任务已完成')
    expect(taskCompletionContent('en-US', 'en-US', '   ').body).toBe('Pi-Harness task completed')
  })

  it('flattens, redacts and truncates the preview', () => {
    expect(promptPreview('line one\n\nline  two')).toBe('line one line two')
    expect(promptPreview(null)).toBe('')
    const redacted = promptPreview('use key sk-abcdefghijklmnop')
    expect(redacted).not.toContain('sk-abcdefghijklmnop')
    const long = promptPreview('x'.repeat(400))
    expect(long).toHaveLength(120)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('task completion notifier', () => {
  it('notifies when the window is out of the way', () => {
    const { instance, show } = notifier({ language: 'zh-CN' })
    instance.handleEvent(runStarted('run-1', '生成报告'))
    instance.handleEvent(runEnded('run-1'))
    expect(show).toHaveBeenCalledOnce()
    expect(show).toHaveBeenCalledWith(
      { title: '任务完成', body: '已完成：生成报告' },
      expect.any(Function)
    )
  })

  it('attaches the app icon to the notification', () => {
    const show = vi.fn()
    const instance = createTaskCompletionNotifier({
      language: () => 'en-US',
      appLocale: () => 'en-US',
      icon: () => '/icons/classic.png',
      reveal: vi.fn(),
      show
    })
    instance.handleEvent(runStarted('run-1', 'ship it'))
    instance.handleEvent(runEnded('run-1'))
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({ icon: '/icons/classic.png' }),
      expect.any(Function)
    )
  })

  it('forwards the click to the reveal action', () => {
    const reveal = vi.fn()
    const { instance, show } = notifier({ reveal })
    instance.handleEvent(runStarted('run-1', '生成报告'))
    instance.handleEvent(runEnded('run-1'))
    const onClick = show.mock.calls[0][1] as () => void
    onClick()
    expect(reveal).toHaveBeenCalledOnce()
  })

  it('notifies a session error with the failed task and its reason', () => {
    const { instance, show } = notifier({ language: 'zh-CN' })
    instance.handleEvent(runStarted('run-1', '生成报告'))
    instance.handleEvent(runFailed('run-1', 'model quota exceeded'))
    expect(show).toHaveBeenCalledOnce()
    expect(show).toHaveBeenCalledWith(
      { title: '会话报错', body: '任务失败：生成报告 — model quota exceeded' },
      expect.any(Function)
    )
  })

  it('names the task from the prompt when the run started without one', () => {
    // A provider failure settles the run before Pi streamed a message, so the
    // derived run.started carries an empty prompt.
    const { instance, show } = notifier({ language: 'zh-CN' })
    instance.handleEvent({ type: 'prompt.started', timestamp: 1, message: '执行失败的任务' })
    instance.handleEvent({ type: 'run.started', timestamp: 1, runId: 'run-1', prompt: '' })
    instance.handleEvent({ type: 'runtime.error', timestamp: 2, message: '401 Unauthorized' })
    expect(show).toHaveBeenCalledWith(
      { title: '会话报错', body: '任务失败：执行失败的任务 — 401 Unauthorized' },
      expect.any(Function)
    )
  })

  it('reports a failed turn once, even when the runtime repeats the error', () => {
    const { instance, show } = notifier({ language: 'zh-CN' })
    instance.handleEvent(runStarted('run-1', '生成报告'))
    instance.handleEvent(runFailed('run-1', 'provider unreachable'))
    instance.handleEvent({ type: 'runtime.error', timestamp: 3, message: 'provider unreachable' })
    expect(show).toHaveBeenCalledOnce()
  })

  it('notifies a runtime error even when no run had started', () => {
    const { instance, show } = notifier({ language: 'zh-CN' })
    instance.handleEvent({ type: 'runtime.error', timestamp: 1, message: 'provider unreachable' })
    expect(show).toHaveBeenCalledWith(
      { title: '会话报错', body: '任务失败：provider unreachable' },
      expect.any(Function)
    )
  })

  it('notifies once per run and never for aborted runs', () => {
    const { instance, show } = notifier({})
    instance.handleEvent(runStarted('run-1', 'a'))
    instance.handleEvent(runEnded('run-1'))
    instance.handleEvent(runEnded('run-1'))
    instance.handleEvent(runStarted('run-2', 'b'))
    instance.handleEvent(runFailed('run-2', 'boom'))
    instance.handleEvent(runFailed('run-2', 'boom'))
    instance.handleEvent(runStarted('run-3', 'c'))
    instance.handleEvent({ type: 'run.aborted', timestamp: 4, runId: 'run-3' })
    expect(show).toHaveBeenCalledTimes(2)
    expect(show.mock.calls[0][0]).toMatchObject({ title: 'Task completed' })
    expect(show.mock.calls[1][0]).toMatchObject({ title: 'Session error' })
  })

  it('ignores events that are not part of a run verdict', () => {
    const { instance, show } = notifier({})
    instance.handleEvent({ type: 'prompt.completed', timestamp: 1 })
    instance.handleEvent({ type: 'runtime.idle', timestamp: 2 })
    expect(show).not.toHaveBeenCalled()
  })
})

describe('session error content', () => {
  it('localizes and keeps both the task and the reason', () => {
    expect(sessionErrorContent('zh-CN', 'zh-CN', '生成报告', 'network down').body).toBe(
      '任务失败：生成报告 — network down'
    )
    expect(sessionErrorContent('en-US', 'en-US', 'ship it', 'network down').body).toBe(
      'Task failed: ship it — network down'
    )
    expect(sessionErrorContent('en-US', 'en-US', null, 'network down').body).toBe(
      'Task failed: network down'
    )
    expect(sessionErrorContent('en-US', 'en-US', 'ship it', null).body).toBe('Task failed: ship it')
    expect(sessionErrorContent('zh-CN', 'zh-CN', null, null).body).toBe('Pi-Harness 对话执行出错')
  })

  it('redacts and truncates the reason', () => {
    const content = sessionErrorContent('en-US', 'en-US', null, `boom sk-abcdefghijklmnop`)
    expect(content.body).not.toContain('sk-abcdefghijklmnop')
    expect(sessionErrorContent('en-US', 'en-US', null, 'y'.repeat(500)).body.length).toBeLessThan(
      230
    )
  })
})

describe('native notification', () => {
  it('shows the notification and reopens the app on click', () => {
    const reveal = vi.fn()
    showTaskNotification({ title: '任务完成', body: 'done' }, reveal)
    const notification = mocks.FakeNotification.instances[0]
    expect(notification.options).toEqual({ title: '任务完成', body: 'done' })
    expect(notification.show).toHaveBeenCalledOnce()
    notification.click()
    expect(reveal).toHaveBeenCalledOnce()
  })

  it('does nothing when the platform cannot notify', () => {
    mocks.isSupported.mockReturnValue(false)
    expect(() => showTaskNotification({ title: 't', body: 'b' }, vi.fn())).not.toThrow()
    expect(mocks.FakeNotification.instances).toHaveLength(0)
  })
})
