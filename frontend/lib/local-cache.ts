// 只读快照可以降级为未命中，速记必须等写事务提交后才算保存。
export interface SnapshotRecord<T = unknown> {
  key: string
  data: T
  savedAt: number
}

export interface OfflineNoteInput {
  body: string
  title?: string
  diaryDate?: string
  projectId?: string
  tags?: string[]
}

export interface OfflineNoteEntry {
  stepId: string
  input: OfflineNoteInput
  createdAt: number
  lastError?: string
}

const DB_NAME = 'sth.local.v1'
const DB_VERSION = 1
const STORE_SNAPSHOTS = 'snapshots'
const STORE_OFFLINE_NOTES = 'offlineNotes'
const DEFAULT_MAX_AGE_MS = 7 * 24 * 3600_000

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise(resolve => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains(STORE_OFFLINE_NOTES)) {
          db.createObjectStore(STORE_OFFLINE_NOTES, { keyPath: 'stepId' })
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        resolve(db)
      }
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  const attempt = dbPromise
  void attempt.then(db => {
    if (!db && dbPromise === attempt) dbPromise = null
  })
  return attempt
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  return openDb().then(db => {
    if (!db) return null
    return new Promise<T | null>(resolve => {
      try {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        const req = executor(store)
        tx.oncomplete = () => resolve(req.result)
        tx.onabort = () => resolve(null)
        req.onerror = () => resolve(null)
        tx.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  })
}

export async function readSnapshot<T>(key: string, maxAgeMs = DEFAULT_MAX_AGE_MS): Promise<T | null> {
  const record = await runTx<SnapshotRecord<T> | undefined>(STORE_SNAPSHOTS, 'readonly', store => store.get(key))
  if (!record || typeof record !== 'object' || !('data' in record)) return null
  if (typeof record.savedAt !== 'number' || Date.now() - record.savedAt > maxAgeMs) return null
  return record.data
}

export async function writeSnapshot<T>(key: string, data: T): Promise<void> {
  const payload: SnapshotRecord<T> = { key, data: cloneForStorage(data), savedAt: Date.now() }
  await runTx(STORE_SNAPSHOTS, 'readwrite', store => store.put(payload))
}

export async function clearAllSnapshots(): Promise<void> {
  await runTx(STORE_SNAPSHOTS, 'readwrite', store => store.clear())
}

export async function readAllOfflineNotes(): Promise<OfflineNoteEntry[]> {
  const rows = await runTx<OfflineNoteEntry[]>(STORE_OFFLINE_NOTES, 'readonly', store => store.getAll())
  if (!Array.isArray(rows)) return []
  return rows.sort((a, b) => a.createdAt - b.createdAt)
}

export async function putOfflineNote(entry: OfflineNoteEntry): Promise<void> {
  const payload: OfflineNoteEntry = {
    stepId: entry.stepId,
    input: cloneForStorage(entry.input),
    createdAt: entry.createdAt,
    ...(entry.lastError ? { lastError: entry.lastError } : {}),
  }
  const key = await runTx(STORE_OFFLINE_NOTES, 'readwrite', store => store.put(payload))
  if (key !== entry.stepId) throw new Error('本机存储不可用或空间不足。请保留输入，联网后重试。')
}

export async function deleteOfflineNote(stepId: string): Promise<void> {
  const result = await runTx(STORE_OFFLINE_NOTES, 'readwrite', store => store.delete(stepId))
  if (result === null) throw new Error('本机队列更新失败，请重试。')
}

export async function clearAllOfflineNotes(): Promise<void> {
  await runTx(STORE_OFFLINE_NOTES, 'readwrite', store => store.clear())
}

function cloneForStorage<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

export function _resetLocalCacheDbForTest(): void {
  dbPromise = null
}
