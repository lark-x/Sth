// Keep the tab's own working copy. A closed tab can recover its last checkpoint
// from this origin, without a second tab clearing a newer copy on successful save.
const prefix = 'sth.checkpoint:'
const lastLocal = new Map<string, string>()

export function readCheckpoint(key: string): string | null {
  try {
    const current = sessionStorage.getItem(key)
    if (current !== null) return current
  } catch { /* Session storage may be restricted. */ }
  try {
    const saved = localStorage.getItem(prefix + key)
    if (saved !== null) {
      try { sessionStorage.setItem(key, saved) } catch { lastLocal.set(key, saved) }
    }
    return saved
  } catch { return null }
}

export function writeCheckpoint(key: string, data: string | null): boolean {
  let previous: string | null = null
  try {
    previous = sessionStorage.getItem(key)
    if (data === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, data)
  } catch { previous = lastLocal.get(key) ?? previous }
  try {
    const saved = localStorage.getItem(prefix + key)
    if (saved !== null && saved !== previous && saved !== data) return false
    if (data === null) {
      localStorage.removeItem(prefix + key)
      lastLocal.delete(key)
    } else {
      localStorage.setItem(prefix + key, data)
      lastLocal.set(key, data)
    }
    return true
  } catch { return false }
}

export function clearCheckpoints() {
  lastLocal.clear()
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) localStorage.removeItem(key)
    }
  } catch { /* Storage unavailable. */ }
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('sth:local-draft:') || key.startsWith('sth.story-workbench.local:') ||
          key.startsWith('sth.today.quick-note.') || key === 'sth.pendingWrites') sessionStorage.removeItem(key)
    }
  } catch { /* Storage unavailable. */ }
}

export interface LocalDraftEnvelope<T> {
  scope: string
  id: string
  baseRevision: number
  savedAt: string
  data: T
}

const keyFor = (scope: string, id: string) => `sth:local-draft:${scope}:${id}`

export function writeLocalDraft<T>(scope: string, id: string, baseRevision: number, data: T): void {
  const envelope: LocalDraftEnvelope<T> = { scope, id, baseRevision, savedAt: new Date().toISOString(), data }
  writeCheckpoint(keyFor(scope, id), JSON.stringify(envelope))
}

export function readLocalDraft<T>(scope: string, id: string, baseRevision: number): T | null {
  const raw = readCheckpoint(keyFor(scope, id))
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
  writeCheckpoint(keyFor(scope, id), null)
}
