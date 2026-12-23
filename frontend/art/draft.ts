export type LocalArtDraft = {
  text: string
  baseRevision: number | null
  conflict: boolean
}

function textKey(branchId: string): string {
  return `sth.art.draft.${branchId}`
}

function metaKey(branchId: string): string {
  return `sth.art.draft.meta.${branchId}`
}

export function readLocalDraft(branchId: string): LocalArtDraft | null {
  try {
    const text = localStorage.getItem(textKey(branchId))
    if (text === null) return null
    let baseRevision: number | null = null
    let conflict = false
    const rawMeta = localStorage.getItem(metaKey(branchId))
    if (rawMeta) {
      try {
        const meta = JSON.parse(rawMeta) as { text?: unknown; baseRevision?: unknown; conflict?: unknown } | null
        if (meta && typeof meta === 'object' && meta.text === text) {
          if (typeof meta.baseRevision === 'number' && Number.isInteger(meta.baseRevision) && meta.baseRevision >= 0) {
            baseRevision = meta.baseRevision
          }
          conflict = meta.conflict === true
        }
      } catch { /* keep legacy text without meta */ }
    }
    return { text, baseRevision, conflict }
  } catch {
    return null
  }
}

export function writeLocalDraft(branchId: string, text: string, baseRevision: number | null, conflict = false): void {
  try {
    localStorage.setItem(textKey(branchId), text)
    localStorage.setItem(metaKey(branchId), JSON.stringify({ text, baseRevision, conflict }))
  } catch { /* private mode */ }
}

export function removeLocalDraft(branchId: string): void {
  try {
    localStorage.removeItem(textKey(branchId))
    localStorage.removeItem(metaKey(branchId))
  } catch { /* private mode */ }
}

export function removeLocalDraftIfMatch(branchId: string, text: string): void {
  try {
    if (localStorage.getItem(textKey(branchId)) === text) removeLocalDraft(branchId)
  } catch { /* private mode */ }
}

export type LocalArtPreview = {
  open: boolean
  prompt: string
  touched: boolean
  job?: string
}

function previewKey(branchId: string): string {
  return `sth.art.preview.${branchId}`
}

export function readLocalPreview(branchId: string): LocalArtPreview | null {
  try {
    const raw = localStorage.getItem(previewKey(branchId))
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<LocalArtPreview> | null
    if (!value || typeof value !== 'object' || typeof value.prompt !== 'string') return null
    return {
      open: value.open === true,
      prompt: value.prompt,
      touched: value.touched === true,
      ...(typeof value.job === 'string' && value.job ? { job: value.job } : {}),
    }
  } catch {
    return null
  }
}

export function writeLocalPreview(branchId: string, preview: LocalArtPreview): void {
  try {
    if (!preview.open && !preview.prompt && !preview.touched) {
      localStorage.removeItem(previewKey(branchId))
      return
    }
    localStorage.setItem(previewKey(branchId), JSON.stringify(preview))
  } catch { /* private mode */ }
}
