/**
 * Prompt history for video turns.
 *
 * The Main task store keeps only what a restart needs to poll and download a
 * paid task, so it holds no prompts and no image bytes. The user's side of a
 * turn therefore lives here, in the renderer, next to the media sessions it
 * belongs to. Without it a reopened page could only rebuild the assistant's
 * result and would lose what was asked for.
 *
 * The reference image itself is never stored in this index: the renderer
 * downscales it, hands the bytes to Main (a file under the user-data directory)
 * and remembers only that the turn has one. `pi-media://turn/<operationId>` is
 * how the cached file is read back.
 */

import { callApi, getApi } from '@renderer/composables/useApi'

export interface VideoTurnRecord {
  /** The task the turn produced; one record per operation. */
  operationId: string
  prompt: string
  mode: 't2v' | 'i2v'
  sessionId: string
  /** True when Main cached a reference image for this operation. */
  hasReferenceImage?: boolean
  createdAt: number
}

export interface VideoTurnInput {
  operationId: string
  prompt: string
  mode: 't2v' | 'i2v'
  sessionId: string
  /** Reference image the user attached, as a data URL. */
  referenceImageUrl?: string
}

const DATABASE_NAME = 'pi-harness-video-turns'
const STORE_NAME = 'turns'
const THUMBNAIL_MAX_EDGE = 192

/** Address of the cached reference image; the protocol validates the id. */
export function videoTurnImageUrl(operationId: string): string {
  return `pi-media://turn/${operationId}`
}

async function openTurns(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 2)
    request.onupgradeneeded = () => {
      const database = request.result
      if (database.objectStoreNames.contains(STORE_NAME)) database.deleteObjectStore(STORE_NAME)
      database.createObjectStore(STORE_NAME, { keyPath: 'operationId' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function turnsRequest<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openTurns()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode)
      const request = run(transaction.objectStore(STORE_NAME))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
  } finally {
    database.close()
  }
}

export const readVideoTurns = () =>
  turnsRequest<VideoTurnRecord[]>('readonly', (store) => store.getAll())

/** Downscales the attached image; a browser that refuses returns `undefined`. */
async function thumbnailOf(dataUrl: string): Promise<string | undefined> {
  try {
    const image = new Image()
    image.src = dataUrl
    await image.decode()
    const scale = Math.min(
      1,
      THUMBNAIL_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight)
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.75)
  } catch {
    return undefined
  }
}

/** Writes the small JPEG to Main's user-data cache; false when that failed. */
async function cacheReferenceImage(operationId: string, dataUrl: string): Promise<boolean> {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  if (!base64) return false
  try {
    await callApi(() =>
      getApi().video.saveTurnImage({ operationId, mimeType: 'image/jpeg', base64 })
    )
    return true
  } catch {
    // A thumbnail that cannot be cached must not fail the generation itself.
    return false
  }
}

export async function writeVideoTurn(input: VideoTurnInput): Promise<void> {
  const thumbnail = input.referenceImageUrl
    ? await thumbnailOf(input.referenceImageUrl)
    : undefined
  const hasReferenceImage = thumbnail
    ? await cacheReferenceImage(input.operationId, thumbnail)
    : false
  await turnsRequest('readwrite', (store) =>
    store.put({
      operationId: input.operationId,
      prompt: input.prompt,
      mode: input.mode,
      sessionId: input.sessionId,
      ...(hasReferenceImage ? { hasReferenceImage: true } : {}),
      createdAt: Date.now()
    } satisfies VideoTurnRecord)
  )
}
