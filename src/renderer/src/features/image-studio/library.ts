import { detectImageMimeType, IMAGE_HEADER_BYTES, imageHeaderSize } from '@shared/image-mime'

export interface StudioImage {
  id: string
  prompt: string
  modelId: string
  createdAt: number
  image: Blob
  /** Transient byte-signature evidence, excluded from the stored record. */
  detectedMimeType?: string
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

export const writeStudioImage = ({ detectedMimeType: _detectedMimeType, ...work }: StudioImage) =>
  libraryRequest('readwrite', (store) => store.put(work))

export const removeStudioImage = (id: string) =>
  libraryRequest('readwrite', (store) => store.delete(id))

export function imageVersionRoot(work: Pick<StudioImage, 'id' | 'rootId'>): string {
  return work.rootId ?? work.id
}

function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

export async function restoreStudioImageType(work: StudioImage): Promise<StudioImage> {
  const { image } = work
  let bytes = await readBytes(image.slice(0, IMAGE_HEADER_BYTES))
  const headerSize = imageHeaderSize(bytes, image.size)
  if (headerSize > bytes.length) bytes = await readBytes(image.slice(0, headerSize))
  const mimeType = detectImageMimeType(bytes)
  return {
    ...work,
    detectedMimeType: mimeType,
    image: mimeType && mimeType !== image.type ? image.slice(0, image.size, mimeType) : image
  }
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
  const bytes = Uint8Array.from(atob(input.base64), (character) => character.charCodeAt(0))
  const detectedMimeType = detectImageMimeType(bytes)
  return {
    id,
    prompt: input.prompt,
    modelId: input.modelId,
    createdAt: Date.now(),
    detectedMimeType,
    image: new Blob([bytes], { type: detectedMimeType ?? input.mimeType }),
    ...(input.fallbackModelId ? { fallbackModelId: input.fallbackModelId } : {}),
    origin: input.origin,
    ...(input.parent
      ? { parentId: input.parent.id, rootId: imageVersionRoot(input.parent) }
      : { rootId: id })
  }
}
