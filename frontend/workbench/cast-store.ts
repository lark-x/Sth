// 角色与地点设定持久化 Store：按 project / kind / entity 管理草稿缓存、三路冲突合并、关系编辑与跨标签离开保护。
import { reactive } from 'vue'
import { ApiError, UncertainError, describe, invoke, loggedPending, onceLogged, pendingWritesLoad } from '../api/invoke'
import type { Character } from '../characters/types'
import type { Entity, EntityKind, Relation, RelationKind } from '../entities/types'
import { newUuid } from '../lib/uuid'
import { createVersionedWriter, createWriteState, type VersionedWriter, type VersionedWriteState } from '../lib/versioned-draft'
import { registerLeaveGuard } from '../navigation/guards'
import { addSimpleNote, cardModelToEntries, entriesToCardModel, isCardModelEqual, type CardMediaModel } from '../projects/card-mapper'

export type CastKind = 'character' | 'entity'
export type CastDocument = Character | Entity
export type CastForm = {
  name: string
  intro: string
  kind: EntityKind
  slug: string
  parentEntityId: string
  media: CardMediaModel
}

export interface CastEditor {
  key: string
  projectId: string
  kind: CastKind
  id?: string
  document?: CastDocument
  base: CastForm
  form: CastForm
  write: VersionedWriteState<CastDocument>
  restored?: boolean
  relations: Relation[]
  relationLoading: boolean
  relationBusy: boolean
  relationPending: boolean
  relationError: string
}

export const copyValue = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const draftStorageKey = 'sth.workbench.castDrafts.v1'

export const documentId = (item: CastDocument) => ('entityId' in item ? item.entityId : item.characterId)

export function blankForm(): CastForm {
  return { name: '', intro: '', kind: 'location', slug: '', parentEntityId: '', media: entriesToCardModel([]) }
}

export function documentForm(document: CastDocument): CastForm {
  return {
    name: document.name,
    intro: 'entityId' in document ? document.summary : document.persona ?? document.description ?? '',
    kind: 'entityId' in document ? document.kind : 'location',
    slug: 'entityId' in document ? document.slug ?? '' : '',
    parentEntityId: 'entityId' in document ? document.parentEntityId ?? '' : '',
    media: entriesToCardModel(document.entries),
  }
}

export function sameForm(a: CastForm, b: CastForm): boolean {
  return (
    a.name === b.name &&
    a.intro === b.intro &&
    a.kind === b.kind &&
    a.slug === b.slug &&
    a.parentEntityId === b.parentEntityId &&
    isCardModelEqual(a.media, b.media)
  )
}

export function dirtyEditor(editor: CastEditor): boolean {
  return !sameForm(editor.form, editor.base)
}

type StoredLegacyCastEditor = Partial<CastEditor> & {
  saving?: boolean
  uncertain?: boolean
  conflict?: boolean
  error?: string
  latest?: CastDocument
}

function storedEditors(): Record<string, CastEditor> {
  try {
    const stored = JSON.parse(sessionStorage.getItem(draftStorageKey) ?? '{}') as Record<string, StoredLegacyCastEditor>
    const result: Record<string, CastEditor> = {}
    for (const [key, entry] of Object.entries(stored)) {
      if (!entry?.form?.media || !entry.base?.media || !entry.projectId || !['character', 'entity'].includes(entry.kind ?? '')) continue
      const write = createWriteState<CastDocument>()
      if (entry.write) {
        write.uncertain = Boolean(entry.write.uncertain || entry.write.saving)
        write.conflict = Boolean(entry.write.conflict)
        write.error = entry.write.error ?? ''
        write.latest = entry.write.latest
      } else {
        write.uncertain = Boolean(entry.uncertain || entry.saving)
        write.conflict = Boolean(entry.conflict)
        write.error = entry.error ?? ''
        write.latest = entry.latest
      }
      result[key] = {
        key,
        projectId: entry.projectId,
        kind: entry.kind as CastKind,
        id: entry.id,
        document: entry.document,
        base: entry.base,
        form: entry.form,
        write,
        restored: true,
        relations: Array.isArray(entry.relations) ? entry.relations : [],
        relationLoading: false,
        relationBusy: false,
        relationPending: Boolean(entry.relationPending || entry.relationBusy),
        relationError: entry.relationError ?? '',
      }
    }
    return result
  } catch {
    return {}
  }
}

// Module-level store survives tab unmounts without leaking unsaved edits.
export const castEditors = reactive(storedEditors())

export function persistEditors(): void {
  try {
    const kept = Object.entries(castEditors).filter(
      ([, e]) =>
        dirtyEditor(e) ||
        !e.id ||
        e.write.saving ||
        e.write.uncertain ||
        e.write.conflict ||
        e.relationBusy ||
        e.relationPending,
    )
    if (kept.length) sessionStorage.setItem(draftStorageKey, JSON.stringify(Object.fromEntries(kept)))
    else sessionStorage.removeItem(draftStorageKey)
  } catch {
    /* Memory drafts and unload guard remain available. */
  }
}

export function createCastEditor(projectId: string, kind: CastKind, document?: CastDocument): CastEditor {
  const base = document ? documentForm(document) : blankForm()
  const key = JSON.stringify([projectId, kind, document ? documentId(document) : newUuid()])
  castEditors[key] = {
    key,
    projectId,
    kind,
    id: document ? documentId(document) : undefined,
    document: document ? copyValue(document) : undefined,
    base: copyValue(base),
    form: copyValue(base),
    write: createWriteState<CastDocument>(),
    relations: [],
    relationLoading: false,
    relationBusy: false,
    relationPending: false,
    relationError: '',
  }
  return castEditors[key]!
}

export function contentInput(e: CastEditor): Record<string, unknown> {
  const value = e.form
  const common = { name: value.name, entries: cardModelToEntries(value.media) }
  if (e.kind === 'character') return { ...common, persona: value.intro }
  return {
    ...common,
    kind: value.kind,
    summary: value.intro,
    ...(e.id
      ? { slug: value.slug || null, parentEntityId: value.parentEntityId || null }
      : {
          ...(value.slug ? { slug: value.slug } : {}),
          ...(value.parentEntityId ? { parentEntityId: value.parentEntityId } : {}),
        }),
  }
}

/** 三路合并角色与地点冲突：仅合入本地相对 base 改动过的字段与笔记条。 */
export function mergeCastConflict(base: CastForm, local: CastForm, latest: CastDocument): CastForm {
  const next = documentForm(latest)
  for (const key of ['name', 'intro', 'kind', 'slug', 'parentEntityId'] as const) {
    if (local[key] !== base[key]) Object.assign(next, { [key]: local[key] })
  }
  if (local.media.appearanceSpec !== base.media.appearanceSpec) next.media.appearanceSpec = local.media.appearanceSpec
  for (const key of ['visualRefAssetIds', 'voiceRefAssetIds'] as const) {
    const removed = base.media[key].filter(id => !local.media[key].includes(id))
    const added = local.media[key].filter(id => !base.media[key].includes(id))
    next.media[key] = [...new Set([...next.media[key].filter(id => !removed.includes(id)), ...added])]
  }
  const identity = (note: CardMediaModel['notes'][number]) => note.entryId ?? note.key
  const noteData = (note: CardMediaModel['notes'][number]) => JSON.stringify([note.label, note.text, note.isWip])
  for (const before of base.media.notes) {
    const ours = local.media.notes.find(note => identity(note) === identity(before))
    const index = next.media.notes.findIndex(note => identity(note) === identity(before))
    if (!ours) {
      if (index >= 0) next.media.notes.splice(index, 1)
      continue
    }
    if (noteData(ours) === noteData(before)) continue
    if (index < 0) next.media.notes.push(copyValue(ours))
    else {
      const target = next.media.notes[index]!
      for (const key of ['label', 'text', 'isWip'] as const) {
        if (ours[key] !== before[key]) Object.assign(target, { [key]: ours[key] })
      }
      if (ours.isWip !== before.isWip) {
        if (ours.isWip) target.exportPolicy = 'exclude'
        else if (target.exportPolicy === 'exclude') delete target.exportPolicy
      }
    }
  }
  for (const note of local.media.notes) {
    if (!base.media.notes.some(before => identity(before) === identity(note))) {
      const added = copyValue(note)
      added.key = addSimpleNote(next.media).key
      next.media.notes.push(added)
    }
  }
  return next
}

export const writeKey = (e: CastEditor) => `castContent:${e.key}`
export const relationKey = (e: CastEditor) => `castRelation:${e.projectId}:${e.id}`

export interface CastSaveHooks {
  onAccepted?: (e: CastEditor, saved: CastDocument) => void
  onTakeLatest?: (e: CastEditor, latest: CastDocument) => void
  shouldContinue?: (e: CastEditor) => boolean
}

const hooksByEditor = new WeakMap<CastEditor, CastSaveHooks>()
const writers = new WeakMap<CastEditor, VersionedWriter>()

export function acceptCastSaved(e: CastEditor, saved: CastDocument, sent?: CastForm): void {
  if (!saved || !Number.isSafeInteger(saved.revision) || !documentId(saved)) {
    throw new ApiError('network', 0, 'truncated', '保存结果未确认')
  }
  const unchanged = sent && sameForm(e.form, sent)
  e.id = documentId(saved)
  e.document = copyValue(saved)
  e.base = documentForm(saved)
  if (unchanged) e.form = copyValue(e.base)
  e.write.uncertain = false
  e.write.error = ''
  persistEditors()
  hooksByEditor.get(e)?.onAccepted?.(e, saved)
}

function writerFor(e: CastEditor): VersionedWriter {
  const existing = writers.get(e)
  if (existing) return existing
  const writer = createVersionedWriter<{ saved: CastDocument; sent?: CastForm }, CastDocument>({
    state: e.write,
    isDirty: () => dirtyEditor(e),
    hasPending: () => !!loggedPending(writeKey(e)),
    shouldContinue: () => hooksByEditor.get(e)?.shouldContinue?.(e) ?? true,
    commit: async () => {
      const key = writeKey(e)
      const pending = loggedPending(key)
      if (pending) {
        const payload = pendingWritesLoad()[key]?.payload
        const sent = payload ? (JSON.parse(payload) as CastForm) : undefined
        const { result } = await onceLogged<CastDocument>(key, pending, pending.operationId, pending.input, payload)
        return { saved: result, sent }
      }
      const sent = copyValue(e.form)
      const input = e.id
        ? { ...contentInput(e), [e.kind === 'character' ? 'characterId' : 'entityId']: e.id, expectedRevision: e.document!.revision }
        : { ...contentInput(e), projectId: e.projectId }
      const { result } = await onceLogged<CastDocument>(key, undefined, `${e.kind}.${e.id ? 'revise' : 'create'}`, input, JSON.stringify(sent))
      return { saved: result, sent }
    },
    onCommitted: ({ saved, sent }) => acceptCastSaved(e, saved, sent),
    isConflict: error => error instanceof ApiError && error.code === `${e.kind}_revision_conflict`,
    conflictMessage: '',
    uncertainMessage: '保存结果未确认。请重试保存，系统会先核对上次回执。',
    readLatestErrorPrefix: '最新版本读取失败：',
    readLatest: () => {
      if (!e.id) throw new Error('Item has not landed yet')
      return invoke<CastDocument>(`${e.kind}.read`, { [e.kind === 'character' ? 'characterId' : 'entityId']: e.id })
    },
    applyResolution: (latest, keepMine) => {
      if (keepMine) {
        const next = mergeCastConflict(e.base, e.form, latest)
        e.document = copyValue(latest)
        e.base = documentForm(latest)
        e.form = next
      } else {
        e.document = copyValue(latest)
        e.base = documentForm(latest)
        e.form = copyValue(e.base)
        hooksByEditor.get(e)?.onTakeLatest?.(e, latest)
      }
    },
    onStateChange: persistEditors,
  })
  writers.set(e, writer)
  return writer
}

export function setCastHooks(e: CastEditor, hooks: CastSaveHooks): void {
  hooksByEditor.set(e, hooks)
}

export function saveCastEditor(e: CastEditor, hooks: CastSaveHooks): Promise<boolean> {
  setCastHooks(e, hooks)
  return writerFor(e).flush()
}

export function loadCastConflict(e: CastEditor, hooks?: CastSaveHooks): Promise<void> {
  if (!e.id) return Promise.resolve()
  if (hooks) setCastHooks(e, hooks)
  return writerFor(e).reloadLatest()
}

export function resolveCastConflict(e: CastEditor, keepMine: boolean, hooks: CastSaveHooks): Promise<boolean> {
  setCastHooks(e, hooks)
  return writerFor(e).resolve(keepMine)
}

export function resetCastWrite(e: CastEditor): void {
  writers.get(e)?.reset()
}

export function applyRelationError(e: CastEditor, error: unknown, action: 'add' | 'remove', toEntityId: string, relation: RelationKind): void {
  void action
  void toEntityId
  void relation
  e.relationPending = Boolean(loggedPending(relationKey(e)))
  if (error instanceof ApiError && error.code === 'entity_revision_conflict') {
    e.write.conflict = true
    void loadCastConflict(e)
  } else {
    e.relationError = error instanceof UncertainError ? '关系操作结果未确认，请先核对上次操作。' : describe(error)
  }
}

registerLeaveGuard({
  id: 'cast-workbench',
  isDirty: () =>
    Object.values(castEditors).some(
      e => dirtyEditor(e) || e.write.saving || e.write.uncertain || e.relationBusy || e.relationPending,
    ),
  discard: () => {},
  allowTransition: () => true,
})
