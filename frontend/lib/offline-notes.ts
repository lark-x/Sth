// Web 端离线速记队列：仅支持新建速记（diary.create），联网后严格先查 receipt 再补交，杜绝重复写入。
import { reactive } from 'vue'
import { AUTH } from '../auth/store'
import { ApiError, callOperation, describe, receiptFor } from '../api/invoke'
import { invalidateQueryCache } from '../api/query-cache'
import {
  deleteOfflineNote,
  putOfflineNote,
  readAllOfflineNotes,
  type OfflineNoteEntry,
  type OfflineNoteInput,
} from './local-cache'

export const OFFLINE_NOTES = reactive({
  items: [] as OfflineNoteEntry[],
  syncing: false,
  lastError: '',
})

export async function hydrateOfflineNotes(): Promise<void> {
  OFFLINE_NOTES.items = await readAllOfflineNotes()
}

export async function enqueueOfflineNote(stepId: string, input: OfflineNoteInput): Promise<OfflineNoteEntry> {
  const entry: OfflineNoteEntry = {
    stepId,
    input: {
      body: input.body,
      ...(input.title ? { title: input.title } : {}),
      ...(input.diaryDate ? { diaryDate: input.diaryDate } : {}),
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.tags?.length ? { tags: [...input.tags] } : {}),
    },
    createdAt: Date.now(),
  }
  await putOfflineNote(entry)
  const existing = OFFLINE_NOTES.items.findIndex(item => item.stepId === stepId)
  if (existing >= 0) OFFLINE_NOTES.items[existing] = entry
  else OFFLINE_NOTES.items.push(entry)
  return entry
}

export async function removeOfflineNote(stepId: string): Promise<void> {
  await deleteOfflineNote(stepId)
  OFFLINE_NOTES.items = OFFLINE_NOTES.items.filter(item => item.stepId !== stepId)
}

export function resetOfflineNotesState(): void {
  OFFLINE_NOTES.items = []
  OFFLINE_NOTES.syncing = false
  OFFLINE_NOTES.lastError = ''
}

export async function flushOfflineNotes(options?: { force?: boolean; onSynced?: () => void }): Promise<number> {
  if (OFFLINE_NOTES.syncing) return 0
  if (!AUTH.authenticated) return 0
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0
  if (!options?.force && typeof document !== 'undefined' && document.visibilityState !== 'visible') return 0
  if (!OFFLINE_NOTES.items.length) return 0

  OFFLINE_NOTES.syncing = true
  OFFLINE_NOTES.lastError = ''
  let synced = 0
  try {
    const queue = [...OFFLINE_NOTES.items].sort((a, b) => a.createdAt - b.createdAt)
    for (const entry of queue) {
      if (!AUTH.authenticated || (typeof navigator !== 'undefined' && navigator.onLine === false)) break
      try {
        // Always check receipt before replaying to guarantee idempotency across flaky connections.
        const existing = await receiptFor('diary.create', entry.stepId)
        if (existing) {
          await removeOfflineNote(entry.stepId)
          synced++
          continue
        }
        await callOperation('diary.create', entry.input, {
          write: true,
          stepId: entry.stepId,
          canReplay: () => AUTH.authenticated && (typeof navigator === 'undefined' || navigator.onLine !== false),
        })
        await removeOfflineNote(entry.stepId)
        synced++
      } catch (error) {
        if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'auth')) {
          break
        }
        const message = describe(error)
        if (error instanceof ApiError && (error.kind === 'input' || error.kind === 'too_large')) {
          const updated: OfflineNoteEntry = { ...entry, lastError: message }
          await putOfflineNote(updated)
          const idx = OFFLINE_NOTES.items.findIndex(item => item.stepId === entry.stepId)
          if (idx >= 0) OFFLINE_NOTES.items[idx] = updated
          OFFLINE_NOTES.lastError = message
          continue
        }
        OFFLINE_NOTES.lastError = message
        break
      }
    }
    if (synced > 0) {
      invalidateQueryCache(['today'])
      options?.onSynced?.()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sth:offline-notes-synced'))
      }
    }
  } finally {
    OFFLINE_NOTES.syncing = false
  }
  return synced
}

export function startOfflineNotesSync(): () => void {
  let stopped = false
  const wake = () => {
    if (!stopped && OFFLINE_NOTES.items.length > 0) void flushOfflineNotes()
  }
  const events = ['online', 'sth:resume', 'visibilitychange'] as const
  for (const name of events) window.addEventListener(name, wake)
  const timer = window.setInterval(wake, 30_000)
  void hydrateOfflineNotes().then(() => {
    if (!stopped && OFFLINE_NOTES.items.length > 0) void flushOfflineNotes()
  })
  return () => {
    stopped = true
    window.clearInterval(timer)
    for (const name of events) window.removeEventListener(name, wake)
  }
}
