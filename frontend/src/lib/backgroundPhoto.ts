/**
 * The user's own background photo (Settings > Appearance > Background > Your photo). It is shrunk in the browser to
 * at most 1600 px on its longer side, saved in this browser's IndexedDB, and never uploaded anywhere.
 */
const DB = 'psx-briefing'
const STORE = 'files'
const KEY = 'background-photo'
export const MAX_SIDE = 1600
export const MAX_INPUT_BYTES = 15 * 1024 * 1024

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser cannot store a photo.'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('The photo store could not be opened.'))
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error ?? new Error('The photo could not be saved.'))
  }).finally(() => db.close())
}

export const loadPhoto = () => run<Blob | undefined>('readonly', (s) => s.get(KEY)).catch(() => undefined)
export const removePhoto = () => run<undefined>('readwrite', (s) => s.delete(KEY))

/** Shrink, re-encode as JPEG (drops any location data inside the photo) and save. Throws a plain-language Error. */
export async function savePhoto(file: File): Promise<void> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not a picture. Choose a JPG, PNG or WebP image.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('That picture is larger than 15 MB. Choose a smaller one.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('That picture could not be opened. Try a JPG or PNG.')
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  if (!blob) throw new Error('That picture could not be prepared.')
  await run('readwrite', (s) => s.put(blob, KEY))
  window.dispatchEvent(new Event('psx-background-photo'))
}
