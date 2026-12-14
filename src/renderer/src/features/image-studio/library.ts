export interface StudioImage {
  id: string
  prompt: string
  modelId: string
  createdAt: number
  image: Blob
  fallbackModelId?: string
  /** Where the image was made. Older records have no origin and came from the image page. */
  origin?: 'studio' | 'chat'
  /** The image this one was edited from. */
  parentId?: string
  /** The first image of an edit chain. Versions share it. */
  rootId?: string
}

async function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pi-harness-image-library', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function libraryRequest<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openLibrary()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('images', mode)
      const request = run(transaction.objectStore('images'))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
  } finally {
    db.close()
  }
}

export const readImageLibrary = () =>
  libraryRequest<StudioImage[]>('readonly', (store) => store.getAll())

export const writeStudioImage = (work: StudioImage) =>
  libraryRequest('readwrite', (store) => store.put(work))

export const removeStudioImage = (id: string) =>
  libraryRequest('readwrite', (store) => store.delete(id))

export function imageVersionRoot(work: Pick<StudioImage, 'id' | 'rootId'>): string {
  return work.rootId ?? work.id
}

export function createStudioImage(input: {
  prompt: string
  modelId: string
  base64: string
  mimeType: string
  fallbackModelId?: string
  origin: NonNullable<StudioImage['origin']>
  parent?: Pick<StudioImage, 'id' | 'rootId'> | null
}): StudioImage {
  const id = crypto.randomUUID()
  return {
    id,
    prompt: input.prompt,
    modelId: input.modelId,
    createdAt: Date.now(),
    image: new Blob(
      [Uint8Array.from(atob(input.base64), (character) => character.charCodeAt(0))],
      { type: input.mimeType }
    ),
    ...(input.fallbackModelId ? { fallbackModelId: input.fallbackModelId } : {}),
    origin: input.origin,
    ...(input.parent
      ? { parentId: input.parent.id, rootId: imageVersionRoot(input.parent) }
      : { rootId: id })
  }
}
