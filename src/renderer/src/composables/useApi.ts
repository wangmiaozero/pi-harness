/**
 * Typed IPC accessor for the Electron desktop shell.
 * There is no browser / Vite-only mock — Pi-Harness is desktop-only.
 */

import type { PiSwitchAPI, IpcError } from '@shared/ipc/api-types'
import type { AppErrorPayload } from '@shared/types/errors'
import { isErrorPayload } from '@shared/types/errors'
import { inspectRuntimeError } from '@shared/workspace/runtime-error'
import { i18n } from '@renderer/i18n'

export function isBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.piSwitch !== 'undefined'
}

export function getApi(): PiSwitchAPI {
  if (!isBridgeAvailable() || !window.piSwitch) {
    throw Object.assign(
      new Error(
        'Pi-Harness IPC bridge unavailable. Launch via Electron (`pnpm dev`), not a browser.'
      ),
      {
        payload: {
          code: 'IPC_ERROR',
          message: 'Pi-Harness IPC bridge unavailable. Desktop shell required.'
        } satisfies AppErrorPayload
      }
    )
  }
  return window.piSwitch
}

export function isIpcError(error: unknown): error is IpcError {
  return error instanceof Error && 'payload' in error && isErrorPayload((error as IpcError).payload)
}

export function getErrorPayload(error: unknown): AppErrorPayload {
  if (isIpcError(error)) return error.payload
  if (isErrorPayload(error)) return error
  if (error instanceof Error) {
    return { code: 'APP_ERROR', message: error.message }
  }
  return { code: 'APP_ERROR', message: String(error) }
}

function missingPath(payload: AppErrorPayload): string | null {
  const details = payload.details as { reason?: unknown; target?: unknown } | undefined
  return payload.code === 'PATH_DENIED' &&
    details?.reason === 'not-found' &&
    typeof details.target === 'string'
    ? details.target
    : null
}

export function getErrorMessage(error: unknown): string {
  const payload = getErrorPayload(error)
  const path = missingPath(payload)
  if (path) return i18n.global.t('workspace.pathNotFound', { path })
  const raw = payload.userMessage?.trim() || payload.message
  return inspectRuntimeError(raw).userMessage
}

export function useApi() {
  return {
    api: getApi(),
    bridgeAvailable: isBridgeAvailable(),
    getErrorPayload,
    isIpcError
  }
}

export async function callApi<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    throw getErrorPayload(error)
  }
}
