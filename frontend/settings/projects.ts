import { reactive } from 'vue'
import { ApiError, describe, invoke } from '../api/invoke'
import { editorWrites } from '../api/editor-writes'
import { registerLeaveGuard } from '../navigation/guards'
import type { ImageAsset, PackCheck, ProfileDraft, ProjectProfile } from './project-types'

const storageKey = 'sth.profileDrafts'
type DraftRecord = { value: ProfileDraft, revision: number }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
function stored(): Record<string, DraftRecord> { try { return JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') } catch { return {} } }
export const PROJECTS = reactive({
  profiles: {} as Record<string, ProjectProfile>, drafts: stored(),
  state: {} as Record<string, 'loading' | 'ready' | 'error'>, error: {} as Record<string, string>,
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>, conflict: {} as Record<string, ProjectProfile | undefined>,
  assets: [] as ImageAsset[], assetsError: '',
  checks: {} as Record<string, PackCheck | undefined>, checking: {} as Record<string, boolean>, checkError: {} as Record<string, string>,
})
const writes = editorWrites('projectProfile')
const reads = new Map<string, number>()
function persist() { try { sessionStorage.setItem(storageKey, JSON.stringify(PROJECTS.drafts)) } catch { /* memory remains protected by beforeunload */ } }
export const hasUnsaved = () => Object.keys(PROJECTS.drafts).length > 0 || Object.values(PROJECTS.save).some(x => x === 'saving' || x === 'uncertain')
export function fromProfile(p: ProjectProfile): ProfileDraft { return { kind: p.kind, slug: p.slug ?? '', parentProjectId: p.parentProjectId ?? '', summary: p.summary, styleBible: clone(p.styleBible ?? {}) } }
export function saveDraft(id: string, value: ProfileDraft) {
  PROJECTS.drafts[id] = { value: clone(value), revision: PROJECTS.drafts[id]?.revision ?? PROJECTS.profiles[id]!.revision }
  writes.edit(id, value); persist()
}
export function discardDraft(id: string) { delete PROJECTS.drafts[id]; persist() }
export function cancelEdit(id: string) { writes.discardDraft(id); discardDraft(id); PROJECTS.save[id] = undefined; PROJECTS.conflict[id] = undefined; PROJECTS.error[id] = '' }
export function discardAllDrafts() { writes.discardAllDrafts(); for (const id of Object.keys(PROJECTS.drafts)) cancelEdit(id) }
export async function loadProfile(id: string) {
  const seq = (reads.get(id) ?? 0) + 1
  reads.set(id, seq); PROJECTS.state[id] = 'loading'; PROJECTS.error[id] = ''
  try {
    const profile = await invoke<ProjectProfile>('project.profile.read', { projectId: id, resolveInheritance: true })
    if (reads.get(id) !== seq) return
    PROJECTS.profiles[id] = profile; PROJECTS.state[id] = 'ready'
  } catch (error) { if (reads.get(id) === seq) { PROJECTS.state[id] = 'error'; PROJECTS.error[id] = describe(error) } }
}
export async function loadAssets() {
  try {
    const items: ImageAsset[] = []
    for (let offset = 0; ; offset += 50) {
      const page = await invoke<{ items: ImageAsset[] }>('asset.list', { kind: 'image', limit: 50, offset })
      items.push(...page.items)
      if (page.items.length < 50) break
    }
    PROJECTS.assets = items; PROJECTS.assetsError = ''
  } catch (error) { PROJECTS.assetsError = describe(error) }
}
let restoring: Promise<void> | undefined
export function restorePendingWrites() {
  return restoring ??= writes.restore((owner, entry, result) => {
    const saved = result as ProjectProfile | undefined
    const input = JSON.parse(entry.input)
    if (saved) PROJECTS.profiles[owner.key] = saved
    if (!saved || entry.edited) {
      const value = entry.payload ? JSON.parse(entry.payload) : PROJECTS.drafts[owner.key]?.value
      if (value) PROJECTS.drafts[owner.key] = { value, revision: saved?.revision ?? entry.confirmedRevision ?? input.expectedRevision }
    } else discardDraft(owner.key)
    if (!saved && entry.confirmedRevision === undefined) PROJECTS.save[owner.key] = 'uncertain'
    persist(); return owner.key
  })
}
export async function loadConflict(id: string) {
  const owner = writes.ownerOf(id)
  try {
    const latest = await invoke<ProjectProfile>('project.profile.read', { projectId: id, resolveInheritance: true })
    if (writes.owns(owner) && PROJECTS.save[id] === 'conflict') PROJECTS.conflict[id] = latest
  } catch (error) { if (writes.owns(owner)) PROJECTS.error[id] = describe(error) }
}
export function keepMine(id: string) {
  const latest = PROJECTS.conflict[id]
  if (!latest) return
  if (PROJECTS.drafts[id]) PROJECTS.drafts[id]!.revision = latest.revision
  PROJECTS.profiles[id] = latest; PROJECTS.save[id] = undefined; PROJECTS.error[id] = ''; PROJECTS.conflict[id] = undefined; persist()
}
export function takeTheirs(id: string) {
  const latest = PROJECTS.conflict[id]
  if (!latest) return
  cancelEdit(id); PROJECTS.profiles[id] = latest
}
export async function saveProfile(id: string, value: ProfileDraft) {
  if (!PROJECTS.profiles[id] || PROJECTS.save[id] === 'saving' || PROJECTS.save[id] === 'conflict') return
  const owner = writes.ownerOf(id)
  const sent = JSON.stringify(value)
  PROJECTS.save[id] = 'saving'; PROJECTS.error[id] = ''
  try {
    const input = { ...clone(value), slug: value.slug || null, parentProjectId: value.parentProjectId || null, styleBible: Object.keys(value.styleBible).length ? clone(value.styleBible) : null }
    const result = await writes.save<ProjectProfile>(owner, id, 'projectId', 'project.profile.revise', 'project.profile.revise', input, input,
      PROJECTS.drafts[id]?.revision ?? PROJECTS.profiles[id]!.revision, () => PROJECTS.drafts[id]?.value, () => true)
    if (!result || !writes.owns(owner)) return
    const later = PROJECTS.drafts[id]?.value
    writes.clear(owner); discardDraft(id); PROJECTS.save[id] = undefined
    PROJECTS.profiles[id] = result; PROJECTS.checks[id] = undefined
    if (later && JSON.stringify(later) !== sent) saveDraft(id, later)
    await loadProfile(id)
  } catch (error) {
    if (!writes.owns(owner)) return
    if (error instanceof ApiError && error.kind === 'network') { PROJECTS.save[id] = 'uncertain'; return }
    writes.clear(owner); PROJECTS.error[id] = describe(error)
    if (error instanceof ApiError && error.code === 'project_profile_revision_conflict') { PROJECTS.save[id] = 'conflict'; await loadConflict(id) }
    else PROJECTS.save[id] = 'error'
  }
}
export async function checkPack(id: string) {
  if (PROJECTS.checking[id]) return
  PROJECTS.checking[id] = true; PROJECTS.checkError[id] = ''; PROJECTS.checks[id] = undefined
  try { PROJECTS.checks[id] = await invoke<PackCheck>('export.pack.snapshot', { projectId: id }) }
  catch (error) { PROJECTS.checkError[id] = describe(error) }
  finally { PROJECTS.checking[id] = false }
}

registerLeaveGuard({
  id: 'project-profile',
  isDirty: hasUnsaved,
  discard: discardAllDrafts,
  allowTransition: from => from.name === 'projects',
})
