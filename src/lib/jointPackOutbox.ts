import { useSyncExternalStore } from 'react'

/**
 * ARC-716: joint pack photos waiting to reach Drive, kept on this device in IndexedDB.
 *
 * Every save goes in here first and comes out only once Drive and the sheet have it, so photos
 * taken with no signal (or a tab closed mid-upload) are never lost. The upload itself lives in
 * api.ts (logJointPackPhotos / syncJointPackOutbox); this file only stores the entries and tells
 * the screen what's waiting.
 *
 * Two object stores: `items` holds the small part (pack, side thumbnails, errors) that the screen
 * reads all the time; `photos` holds the full-size images, read only when uploading.
 */

export type OutboxSide = 'Top' | 'Side' | 'Bottom'
export type OutboxPhoto = { side: OutboxSide; dataUrl: string }

export type OutboxItem = {
  id: string
  /** Project the photos belong to; they upload only while that project is open. */
  project: string
  createdAt: number
  building: string
  asset: string
  jointPackNumber: string
  sides: OutboxSide[]
  /** Small JPEG data URLs, one per side, so the pack can show what's waiting. */
  thumbs: Partial<Record<OutboxSide, string>>
  attempts: number
  lastError: string
  /** Earliest time an automatic retry runs again after a failure that wasn't the network. */
  nextTryAt: number
}

const DB_NAME = 'arcsite-offline'
const ITEMS = 'jp-outbox'
const PHOTOS = 'jp-outbox-photos'

let dbPromise: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('This browser can’t store photos offline.'))
        return
      }
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const d = req.result
        if (!d.objectStoreNames.contains(ITEMS)) d.createObjectStore(ITEMS, { keyPath: 'id' })
        if (!d.objectStoreNames.contains(PHOTOS)) d.createObjectStore(PHOTOS)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('Couldn’t open offline storage.'))
    }).catch((err) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Offline storage failed.'))
    tx.onabort = () => reject(tx.error ?? new Error('Offline storage failed.'))
  })
}
function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** A small preview, so the queue never has to hold full-size photos in memory just to show them. */
function makeThumb(dataUrl: string, maxDim = 320): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return resolve(dataUrl)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.7))
    }
    img.onerror = () => resolve('')
    img.src = dataUrl
  })
}

let askedPersist = false
/** Asks the browser not to clear this storage when space runs low (best effort). */
function askPersist() {
  if (askedPersist) return
  askedPersist = true
  void navigator.storage?.persist?.().catch(() => false)
}

export async function addToOutbox(entry: { project: string; building: string; asset: string; jointPackNumber: string; photos: OutboxPhoto[] }): Promise<OutboxItem> {
  const d = await db()
  const thumbs: Partial<Record<OutboxSide, string>> = {}
  for (const p of entry.photos) thumbs[p.side] = await makeThumb(p.dataUrl)
  const item: OutboxItem = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    project: entry.project,
    createdAt: Date.now(),
    building: entry.building,
    asset: entry.asset,
    jointPackNumber: entry.jointPackNumber,
    sides: entry.photos.map((p) => p.side),
    thumbs,
    attempts: 0,
    lastError: '',
    nextTryAt: 0,
  }
  // Claimed before it's written, so a background sync can't pick it up while the caller is
  // uploading it. The caller releases it (releaseOutboxItem) when done.
  claimOutboxItem(item.id)
  const tx = d.transaction([ITEMS, PHOTOS], 'readwrite')
  tx.objectStore(ITEMS).put(item)
  tx.objectStore(PHOTOS).put(entry.photos, item.id)
  try {
    await done(tx)
  } catch (err) {
    releaseOutboxItem(item.id)
    throw err
  }
  askPersist()
  void refreshOutbox()
  return item
}

export async function removeFromOutbox(id: string): Promise<void> {
  const d = await db()
  const tx = d.transaction([ITEMS, PHOTOS], 'readwrite')
  tx.objectStore(ITEMS).delete(id)
  tx.objectStore(PHOTOS).delete(id)
  await done(tx)
  void refreshOutbox()
}

/** Records a failed upload. Network failures retry as soon as the connection is back; others back off. */
export async function noteOutboxError(id: string, message: string, network: boolean): Promise<void> {
  const d = await db()
  const tx = d.transaction(ITEMS, 'readwrite')
  const store = tx.objectStore(ITEMS)
  const item = (await result(store.get(id))) as OutboxItem | undefined
  if (item) {
    const attempts = network ? item.attempts : item.attempts + 1
    const backoff = network ? 0 : Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, attempts - 1))
    store.put({ ...item, attempts, lastError: message, nextTryAt: Date.now() + backoff })
  }
  await done(tx)
  void refreshOutbox()
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const d = await db()
  const items = (await result(d.transaction(ITEMS, 'readonly').objectStore(ITEMS).getAll())) as OutboxItem[]
  return items.sort((a, b) => a.createdAt - b.createdAt)
}

export async function outboxPhotos(id: string): Promise<OutboxPhoto[] | null> {
  const d = await db()
  const photos = (await result(d.transaction(PHOTOS, 'readonly').objectStore(PHOTOS).get(id))) as OutboxPhoto[] | undefined
  return photos ?? null
}

// ---------------------------------------------------------------------------
// Entries being uploaded right now in this tab, so a background sync never sends one twice.
const inFlight = new Set<string>()
export function claimOutboxItem(id: string): boolean {
  if (inFlight.has(id)) return false
  inFlight.add(id)
  emit({ uploading: inFlight.size })
  return true
}
export function releaseOutboxItem(id: string) {
  inFlight.delete(id)
  emit({ uploading: inFlight.size })
}

// ---------------------------------------------------------------------------
// What the screen shows: the waiting entries, whether an upload is running, and the connection.

/** syncing: a background upload is running; uploading: entries being sent right now (either way). */
export type OutboxState = { items: OutboxItem[]; syncing: boolean; uploading: number; online: boolean; ready: boolean }
let state: OutboxState = { items: [], syncing: false, uploading: 0, online: typeof navigator === 'undefined' ? true : navigator.onLine !== false, ready: false }
const listeners = new Set<() => void>()
function emit(next: Partial<OutboxState>) {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

export async function refreshOutbox(): Promise<void> {
  try {
    emit({ items: await listOutbox(), ready: true })
  } catch {
    emit({ items: [], ready: true })
  }
}
export function setOutboxSyncing(syncing: boolean) {
  if (state.syncing !== syncing) emit({ syncing })
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => emit({ online: true }))
  window.addEventListener('offline', () => emit({ online: false }))
  // Other tabs can add or upload entries; pick their changes up when this tab is looked at again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshOutbox()
  })
  void refreshOutbox()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}
export function useJointPackOutbox(): OutboxState {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

/** Fired after a background upload lands something in Drive, so open screens reload. */
export const OUTBOX_UPLOADED_EVENT = 'arcsite:jp-outbox-uploaded'
