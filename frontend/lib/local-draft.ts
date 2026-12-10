/**
 * 轻量本地草稿（sessionStorage）：手机切后台被杀进程时保护未保存输入。
 * 按 scope + id + baseRevision 隔离；内容 JSON 校验；容量有限，写入失败静默忽略。
 */

export interface LocalDraftEnvelope<T> {
  scope: string
  id: string
  baseRevision: number
  savedAt: string
  data: T
}

const keyFor = (scope: string, id: string) => `sth:local-draft:${scope}:${id}`

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function writeLocalDraft<T>(scope: string, id: string, baseRevision: number, data: T): void {
  const store = storage()
  if (!store) return
  const envelope: LocalDraftEnvelope<T> = { scope, id, baseRevision, savedAt: new Date().toISOString(), data }
  try {
    store.setItem(keyFor(scope, id), JSON.stringify(envelope))
  } catch {
    // Quota or serialization failures must not break the editor.
  }
}

export function readLocalDraft<T>(scope: string, id: string, baseRevision: number): T | null {
  const store = storage()
  if (!store) return null
  let raw: string | null = null
  try {
    raw = store.getItem(keyFor(scope, id))
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const envelope = JSON.parse(raw) as LocalDraftEnvelope<T>
    if (envelope.scope !== scope || envelope.id !== id) return null
    // A draft saved against an older server revision is ambiguous; do not auto-restore it.
    if (envelope.baseRevision !== baseRevision) return null
    if (envelope.data === null || typeof envelope.data !== 'object') return null
    return envelope.data
  } catch {
    return null
  }
}

export function clearLocalDraft(scope: string, id: string): void {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(keyFor(scope, id))
  } catch {
    // Ignore storage failures.
  }
}
