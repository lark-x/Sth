// Web 端离线速记队列：仅支持新建速记（diary.create），联网后严格先查 receipt 再补交，杜绝重复写入。
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { AUTH, initializeAuth } from '../auth/store'
import { ApiError, callOperation, describe, newStep, receiptFor } from '../api/invoke'
import { readCheckpoint, writeCheckpoint } from './local-draft'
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

// A network failure never grants access to the authenticated workspace. This
// composer only knows its own unsent text, not the cached reading history.
export const offlineDraftKey = 'sth.today.quick-note.offline'

export function useOfflineCapture() {
  const key = offlineDraftKey
  const body = ref(readCheckpoint(key) ?? '')
  const error = ref('')
  const saving = ref(false)
  const connecting = ref(false)
  const saved = ref(false)
  let stepId = newStep()

  watch(body, text => {
    saved.value = false
    error.value = writeCheckpoint(key, text || null) ? '' : '草稿仅保留在当前页面，请点「存到本机」。'
  }, { flush: 'sync' })

  async function reconnect() {
    if (connecting.value || saving.value || body.value || !AUTH.offline) return
    connecting.value = true
    try { await initializeAuth() } finally { connecting.value = false }
  }

  async function save() {
    if (saving.value || connecting.value || !body.value.trim()) return
    saving.value = true
    try {
      await enqueueOfflineNote(stepId, { body: body.value })
      stepId = newStep()
      body.value = ''
      saved.value = true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '暂存失败，请重试。'
    } finally { saving.value = false }
    if (saved.value && navigator.onLine) await reconnect()
  }

  // Some suspended tabs and standalone browsers never receive an online event.
  // Back off while disconnected, and never interrupt text in the composer.
  let retry: ReturnType<typeof setTimeout>
  let retryMs = 3000
  function resume() {
    if (document.visibilityState === 'visible' && navigator.onLine) void reconnect()
  }
  function retryConnection() {
    resume()
    retryMs = Math.min(retryMs * 2, 30000)
    retry = setTimeout(retryConnection, retryMs)
  }

  onMounted(() => {
    void hydrateOfflineNotes()
    retry = setTimeout(retryConnection, retryMs)
    window.addEventListener('online', reconnect)
    document.addEventListener('visibilitychange', resume)
  })
  onUnmounted(() => {
    clearTimeout(retry)
    window.removeEventListener('online', reconnect)
    document.removeEventListener('visibilitychange', resume)
  })
  return { body, error, saving, connecting, saved, save, reconnect }
}

let queueChange = 0

export async function hydrateOfflineNotes(): Promise<void> {
  const ticket = ++queueChange
  const items = await readAllOfflineNotes()
  if (ticket === queueChange) OFFLINE_NOTES.items = items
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
  queueChange++
  const existing = OFFLINE_NOTES.items.findIndex(item => item.stepId === stepId)
  if (existing >= 0) OFFLINE_NOTES.items[existing] = entry
  else OFFLINE_NOTES.items.push(entry)
  return entry
}

export async function removeOfflineNote(stepId: string): Promise<void> {
  await deleteOfflineNote(stepId)
  queueChange++
  OFFLINE_NOTES.items = OFFLINE_NOTES.items.filter(item => item.stepId !== stepId)
}

export function resetOfflineNotesState(): void {
  queueChange++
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
        if (!AUTH.authenticated) break
        const saved = existing ?? await callOperation('diary.create', entry.input, {
          write: true,
          stepId: entry.stepId,
          canReplay: () => AUTH.authenticated && (typeof navigator === 'undefined' || navigator.onLine !== false),
        })
        if (!saved.noteId || saved.body !== entry.input.body) {
          OFFLINE_NOTES.lastError = '同步结果与速记不一致，原文已保留。'
          break
        }
        await removeOfflineNote(entry.stepId)
        synced++
      } catch (error) {
        if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'auth')) {
          break
        }
        const message = describe(error)
        if (error instanceof ApiError && (error.kind === 'input' || error.kind === 'too_large')) {
          const updated: OfflineNoteEntry = { ...entry, lastError: message }
          await putOfflineNote(updated).catch(() => { /* Original entry remains on this device. */ })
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
  const wake = async () => {
    if (stopped || document.visibilityState !== 'visible') return
    await hydrateOfflineNotes()
    if (!stopped) await flushOfflineNotes()
  }
  const events = ['online', 'sth:resume'] as const
  document.addEventListener('visibilitychange', wake)
  for (const name of events) window.addEventListener(name, wake)
  const timer = window.setInterval(wake, 30_000)
  void wake()
  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', wake)
    window.clearInterval(timer)
    for (const name of events) window.removeEventListener(name, wake)
  }
}
