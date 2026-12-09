/**
 * Native OS notification for the end of a task: completion or failure.
 *
 * Runs in the main process so the notification still arrives while the window
 * is hidden in the tray. Clicking it brings Pi-Harness back.
 */

import { Notification } from 'electron'
import type { AppSettings } from '@shared/ipc/api-types'
import type { HarnessEvent } from '@shared/types/harness'
import { APP_NAME } from '@shared/constants/index'
import { isChineseLocale, resolveAppLocale } from '@shared/constants/language'
import { log, redactSecretText } from '../services/logger'

const PROMPT_PREVIEW_LIMIT = 120
const DETAIL_PREVIEW_LIMIT = 200
const MAX_TRACKED_RUNS = 64

/** Notifications stay referenced until dismissed so the OS keeps them visible. */
const liveNotifications = new Set<Notification>()

export interface TaskNotificationContent {
  title: string
  body: string
  /** App icon shown by the OS notification (the Windows toast logo). */
  icon?: string
}

/** Kept for call sites that only ever describe a finished task. */
export type TaskCompletionContent = TaskNotificationContent

/** Single-line, redacted, length-capped preview of a prompt or an error. */
export function textPreview(text: string | null | undefined, limit = PROMPT_PREVIEW_LIMIT): string {
  if (!text) return ''
  const flat = redactSecretText(text).replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
}

export function promptPreview(prompt: string | null | undefined): string {
  return textPreview(prompt)
}

export function taskCompletionContent(
  language: AppSettings['language'],
  appLocale: string,
  prompt: string | null | undefined
): TaskNotificationContent {
  const preview = promptPreview(prompt)
  if (isChineseLocale(resolveAppLocale(language, appLocale))) {
    return {
      title: '任务完成',
      body: preview ? `已完成：${preview}` : `${APP_NAME} 任务已完成`
    }
  }
  return {
    title: 'Task completed',
    body: preview ? `Finished: ${preview}` : `${APP_NAME} task completed`
  }
}

/**
 * A session error is worth interrupting the user for: the turn stopped without
 * a result, so the notification names both the failed task and the reason.
 */
export function sessionErrorContent(
  language: AppSettings['language'],
  appLocale: string,
  prompt: string | null | undefined,
  error: string | null | undefined
): TaskNotificationContent {
  const detail = textPreview(error, DETAIL_PREVIEW_LIMIT)
  const task = promptPreview(prompt)
  if (isChineseLocale(resolveAppLocale(language, appLocale))) {
    return {
      title: '会话报错',
      body: detail
        ? task
          ? `任务失败：${task} — ${detail}`
          : `任务失败：${detail}`
        : task
          ? `任务失败：${task}`
          : `${APP_NAME} 对话执行出错`
    }
  }
  return {
    title: 'Session error',
    body: detail
      ? task
        ? `Task failed: ${task} — ${detail}`
        : `Task failed: ${detail}`
      : task
        ? `Task failed: ${task}`
        : `${APP_NAME} could not run the conversation`
  }
}

export function showTaskNotification(content: TaskNotificationContent, onClick: () => void): void {
  if (!Notification.isSupported()) {
    log.app.warn('this system cannot show notifications; the task outcome stays in-app')
    return
  }
  const notification = new Notification({
    title: content.title,
    body: content.body,
    ...(content.icon ? { icon: content.icon } : {})
  })
  const release = (): void => {
    liveNotifications.delete(notification)
  }
  notification.on('click', () => {
    release()
    onClick()
  })
  notification.on('close', release)
  notification.on('failed', (_event, error) => {
    release()
    log.app.warn('the system rejected the task notification:', error)
  })
  liveNotifications.add(notification)
  notification.show()
}

/** Backwards-compatible alias. */
export const showTaskCompletionNotification = showTaskNotification

export interface TaskNotifierOptions {
  language(): AppSettings['language']
  appLocale(): string
  /** Icon the OS notification shows next to the task summary. */
  icon?(): string | null
  /** Brings Pi-Harness back: shows/activates it, or reopens it when closed. */
  reveal(): void
  /** Test seam; defaults to a native Electron notification. */
  show?(content: TaskNotificationContent, onClick: () => void): void
}

export interface TaskCompletionNotifier {
  handleEvent(event: HarnessEvent): void
}

export function createTaskCompletionNotifier(options: TaskNotifierOptions): TaskCompletionNotifier {
  const prompts = new Map<string, string>()
  const show = options.show ?? showTaskNotification
  // One report per failed turn: a failed run ends with run.failed *and* a
  // runtime.error carrying the same message.
  let lastError: { message: string; at: number } | null = null
  // Prompt text of the turn currently in flight: a run that fails before Pi
  // streams anything still has to name the task it was given.
  let activePrompt: string | null = null
  const isDuplicateError = (message: string): boolean => {
    const duplicate =
      lastError !== null && lastError.message === message && Date.now() - lastError.at < 10_000
    lastError = { message, at: Date.now() }
    return duplicate
  }
  const notify = (content: TaskNotificationContent, onClick: () => void): void => {
    const icon = options.icon?.()
    show(icon ? { ...content, icon } : content, onClick)
  }
  return {
    handleEvent(event: HarnessEvent): void {
      // The run registry derives run.started from prompt.started, so the task
      // text is captured first and a run may already be known by then.
      if (event.type === 'prompt.started') {
        activePrompt = event.message ?? null
        return
      }
      if (event.type === 'run.started') {
        if (prompts.size >= MAX_TRACKED_RUNS) {
          const oldest = prompts.keys().next().value
          if (oldest !== undefined) prompts.delete(oldest)
        }
        prompts.set(event.runId, event.prompt || activePrompt || '')
        return
      }
      if (
        event.type === 'run.completed' ||
        event.type === 'run.failed' ||
        event.type === 'run.aborted'
      ) {
        const prompt = prompts.get(event.runId)
        if (prompt === undefined) return
        prompts.delete(event.runId)
        if (event.type === 'run.completed')
          notify(taskCompletionContent(options.language(), options.appLocale(), prompt), () =>
            options.reveal()
          )
        else if (event.type === 'run.failed') {
          const error = event.error ?? null
          if (error && isDuplicateError(error)) return
          notify(sessionErrorContent(options.language(), options.appLocale(), prompt, error), () =>
            options.reveal()
          )
        }
        return
      }
      // A session that dies before a run settles leaves no verdict event, so the
      // raw runtime error is the only signal the user ever gets.
      if (event.type === 'runtime.error') {
        if (isDuplicateError(event.message)) return
        notify(
          sessionErrorContent(options.language(), options.appLocale(), activePrompt, event.message),
          () => options.reveal()
        )
      }
    }
  }
}
