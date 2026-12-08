/**
 * Prompt Studio history — every generated prompt, kept locally.
 *
 * Entries live in IndexedDB (not localStorage) and the reference images are
 * stored in a separate object store: listing the history must not pull
 * megabytes of base64 into memory, and a prompt is only restored (with its
 * images) when the user clicks it. Nothing leaves the machine and nothing is
 * written to Pi's config.
 */

import type { PromptStudioImage, PromptStudioResult } from '@shared/prompt-studio/types'

export interface PromptHistoryEntry {
  id: string
  createdAt: number
  modelSlug: string
  /** What the user asked for. */
  description: string
  /** What the writer model produced. */
  result: PromptStudioResult
}

interface PromptHistoryImages {
  entryId: string
  images: PromptStudioImage[]
}

/** Enough history to browse without letting the browser store grow forever. */
export const MAX_PROMPT_HISTORY = 100

const DB_NAME = 'pi-harness-prompt-history'
const DB_VERSION = 2
const ENTRIES = 'entries'
const IMAGES = 'images'

function openHistory(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      const transaction = request.transaction
      if (!db.objectStoreNames.contains(ENTRIES)) {
        const store = db.createObjectStore(ENTRIES, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt')
      } else if (transaction) {
        const store = transaction.objectStore(ENTRIES)
        if (!store.indexNames.contains('createdAt')) store.createIndex('createdAt', 'createdAt')
      }
      if (!db.objectStoreNames.contains(IMAGES))
        db.createObjectStore(IMAGES, { keyPath: 'entryId' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function historyRequest<T>(
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction) => IDBRequest<T>
): Promise<T> {
  const db = await openHistory()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([ENTRIES, IMAGES], mode)
      const request = run(transaction)
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
  } finally {
    db.close()
  }
}

function isEntry(value: unknown): value is PromptHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<PromptHistoryEntry>
  return (
    typeof record.id === 'string' &&
    typeof record.createdAt === 'number' &&
    typeof record.description === 'string' &&
    !!record.result &&
    typeof record.result.prompt === 'string'
  )
}

export async function readPromptHistory(): Promise<PromptHistoryEntry[]> {
  const entries = await historyRequest<unknown[]>('readonly', (transaction) =>
    transaction.objectStore(ENTRIES).getAll()
  )
  return entries.filter(isEntry).sort((a, b) => b.createdAt - a.createdAt)
}

export function writePromptHistory(
  entry: PromptHistoryEntry,
  images: PromptStudioImage[]
): Promise<unknown> {
  return historyRequest('readwrite', (transaction) => {
    transaction.objectStore(ENTRIES).put(entry)
    if (images.length)
      transaction.objectStore(IMAGES).put({ entryId: entry.id, images } satisfies PromptHistoryImages)
    else transaction.objectStore(IMAGES).delete(entry.id)
    return transaction.objectStore(ENTRIES).count()
  })
}

export async function readPromptHistoryImages(id: string): Promise<PromptStudioImage[]> {
  const record = await historyRequest<PromptHistoryImages | undefined>('readonly', (transaction) =>
    transaction.objectStore(IMAGES).get(id)
  )
  return Array.isArray(record?.images) ? record.images : []
}

export function removePromptHistory(id: string): Promise<unknown> {
  return historyRequest('readwrite', (transaction) => {
    transaction.objectStore(ENTRIES).delete(id)
    transaction.objectStore(IMAGES).delete(id)
    return transaction.objectStore(ENTRIES).count()
  })
}

/** Drop every saved prompt, including the stored reference images. */
export function clearPromptHistory(): Promise<unknown> {
  return historyRequest('readwrite', (transaction) => {
    transaction.objectStore(ENTRIES).clear()
    transaction.objectStore(IMAGES).clear()
    return transaction.objectStore(ENTRIES).count()
  })
}

/**
 * Keep the newest entries. The cursor walks the `createdAt` index from newest
 * to oldest, so images are only touched for the entries being deleted.
 */
export async function prunePromptHistory(): Promise<void> {
  const db = await openHistory()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([ENTRIES, IMAGES], 'readwrite')
      const entries = transaction.objectStore(ENTRIES)
      const images = transaction.objectStore(IMAGES)
      let seen = 0
      const cursor = entries.index('createdAt').openCursor(null, 'prev')
      cursor.onsuccess = () => {
        const position = cursor.result
        if (!position) return
        seen += 1
        if (seen > MAX_PROMPT_HISTORY) {
          images.delete(position.primaryKey)
          position.delete()
        }
        position.continue()
      }
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error ?? cursor.error)
    })
  } finally {
    db.close()
  }
}
