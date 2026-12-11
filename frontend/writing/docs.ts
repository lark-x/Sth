// 读写页的数据缓存：从后端读到的场景、候选稿、资料、日记，按 key 存成一份「文稿」。
// 组件只读这里的数据，写入都经过 store 里的动作。
import { reactive } from 'vue'
import { invoke } from '../api/invoke'
import type { Chapter, Diary, Draft, DraftSummary, List, RecentItem, Scene, SceneSummary, Source, SourceSummary } from '../api/types'

export type DocKind = 'cand' | 'empty' | 'mat' | 'diary'
export interface Doc {
  key: string
  kind: DocKind
  /** 后端 id：draftId / sourceId / noteId。还没保存过的首稿没有 */
  id?: string
  sceneId?: string
  /** 候选稿写作时依据的场景修订 */
  sceneRevision?: number
  name: string
  rev: number
  body: string
  /** 历史修订快照（d:id@rev / n:id@rev key）：只读，编辑/保存/采用三层都拦截，绝不提交 */
  readonly?: boolean
  /** 最近一次从后端读到或保存成功的正文：离页「丢弃草稿」回退到这里 */
  baseline?: string
  /** 本次会话里最后一次保存成功的时间 */
  savedAt?: number
  diaryDate?: string
  /** 记录没有作者标题：name 是由正文推导的显示标题，保存时不能当成标题写回 */
  untitled?: boolean
  href?: string
}

export interface SceneInfo {
  sceneId: string
  title: string
  revision: number
  chapterId?: string
  projectId?: string
  adopted?: { draftId: string, revision: number }
  /** 列表里这一幕的行：候选稿 key，没有候选时是一个 empty 占位 */
  rows: string[]
  detail?: Scene
}

export interface ChapterInfo {
  chapterId: string
  projectId: string
  title: string
  sceneIds: string[]
  sourceKeys: string[]
  state: 'idle' | 'loading' | 'ready' | 'error'
}

export const DOCS = reactive<Record<string, Doc>>({})
export const SCENES = reactive<Record<string, SceneInfo>>({})
export const CHAPTERS = reactive<Record<string, ChapterInfo>>({})

export const keyOf = { draft: (id: string) => `d:${id}`, source: (id: string) => `s:${id}`, diary: (id: string) => `n:${id}`, empty: (sceneId: string) => `e:${sceneId}` }

/** 本页新建的首稿/日记保存后拿到真实 ID，之后读到同一份内容时要落回原来的 key（编辑状态跟 key 走，不能换 key） */
const ALIAS: Record<string, string> = {}
/** 别名必须显式带文档类型：本地 key（new:scene:1、new:diary:...）首字符是 'n'，绝不能从 key 推导命名空间（P1-5） */
export function aliasDoc(id: string, key: string, kind: 'd' | 'n') { ALIAS[`${kind}:${id}`] = key }
export function aliasDraft(draftId: string, key: string) { aliasDoc(draftId, key, 'd') }

/**
 * 写入一份从后端读到的文稿。正在编辑或有未保存改动的文稿由 store 管，
 * 这里只更新元数据，不覆盖本地正文（`keepBody` 为 true 时）。
 */
function put(key: string, fresh: Omit<Doc, 'key'>, keepBody: (key: string) => boolean) {
  const cur = DOCS[key]
  if (!cur) { DOCS[key] = { key, ...fresh, baseline: fresh.body }; return key }
  const { body, rev, ...meta } = fresh
  Object.assign(cur, meta)
  if (!keepBody(key)) Object.assign(cur, { body, rev, baseline: body })
  return key
}
let keepLocal: (key: string) => boolean = () => false
/** store 注册「哪些文稿有本地改动」，避免后台刷新覆盖作者正在写的内容 */
export function protectLocal(fn: (key: string) => boolean) { keepLocal = fn }
export function putDraft(d: Draft) {
  return put(ALIAS[`d:${d.draftId}`] ?? keyOf.draft(d.draftId), { kind: 'cand', id: d.draftId, sceneId: d.sceneId, sceneRevision: d.sceneRevision, name: d.title, rev: d.revision, body: d.body, href: d.href }, keepLocal)
}
export function putSource(s: Source) {
  return put(keyOf.source(s.sourceId), { kind: 'mat', id: s.sourceId, name: s.title, rev: s.revision, body: s.body, href: s.href }, keepLocal)
}
export function putDiary(n: Diary) {
  return put(ALIAS[`n:${n.noteId}`] ?? keyOf.diary(n.noteId), { kind: 'diary', id: n.noteId, name: n.title, untitled: n.untitled === true, rev: n.revision, body: n.body, diaryDate: n.diaryDate, href: n.href }, keepLocal)
}
/** 读日记不覆盖「列表读到之后、本地刚保存到更高修订」的缓存（批量列表往返慢，常落后于刚完成的保存） */
function putDiarySafe(n: Diary) {
  const curKey = ALIAS[`n:${n.noteId}`] ?? keyOf.diary(n.noteId)
  const cur = DOCS[curKey]
  if (cur && cur.rev > n.revision) return cur.key
  return putDiary(n)
}
function putEmpty(sceneId: string) {
  const key = keyOf.empty(sceneId)
  DOCS[key] ??= { key, kind: 'empty', sceneId, name: '开始写第一稿', rev: 0, body: '' }
  return key
}

/** 场景的元数据，不含候选稿 */
export function putScene(s: SceneSummary, chapterId?: string) {
  const cur = SCENES[s.sceneId]
  const info = { title: s.title, revision: s.revision, adopted: s.adopted, chapterId: chapterId ?? s.placement?.chapterId ?? cur?.chapterId, projectId: s.placement?.projectId ?? cur?.projectId }
  if (cur) Object.assign(cur, info)
  else SCENES[s.sceneId] = { sceneId: s.sceneId, rows: [], ...info }
  if ('characters' in s) SCENES[s.sceneId]!.detail = s as Scene
  return SCENES[s.sceneId]!
}

/** 分页接口每页最多 50 条，按页读到不满一页为止 */
export async function all<T>(operationId: string, input: object): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<T>>(operationId, { ...input, limit: 50, offset })
    out.push(...page.items)
    if (page.items.length < 50) return out
  }
}

/** chapter.read 的幕列表也是分页的，按页读全（chapter.arrange 是完整替换，绝不能把第一页当全量） */
export async function readChapterAll(chapterId: string): Promise<Chapter> {
  let chapter: Chapter | undefined
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<Chapter>('chapter.read', { chapterId, limit: 50, offset })
    if (!chapter) chapter = page
    else chapter.scenes.push(...page.scenes)
    if (page.scenes.length < 50) return chapter
  }
}

/** 读一幕的全部候选稿正文，刷新这一幕的行 */
export async function loadSceneDrafts(sceneId: string) {
  // 历史场景走 loadSceneAtRevision，不进共享 SCENES；这里先补一个最小占位，下面的行赋值才有对象可写
  SCENES[sceneId] ??= { sceneId, title: '', revision: 0, rows: [] }
  const list = await all<DraftSummary>('draft.list', { sceneId })
  const drafts = await Promise.all(list.map(d => invoke<Draft>('draft.read', { draftId: d.draftId })))
  const keys = drafts.map(putDraft)
  // 本页新建、还没保存的首稿不在后端列表里，保留在原位置
  const local = (SCENES[sceneId]?.rows ?? []).filter(k => DOCS[k]?.kind === 'cand' && !DOCS[k]!.id)
  const rows = [...keys, ...local]
  SCENES[sceneId]!.rows = rows.length ? rows : [putEmpty(sceneId)]
}

/** 历史修订的快照 key：与活跃编辑对象分开，绝不复用同一份稿件的编辑 key */
const snapshotKey = (draftId: string, revision: number) => `${keyOf.draft(draftId)}@${revision}`
const diarySnapshotKey = (noteId: string, revision: number) => `${keyOf.diary(noteId)}@${revision}`

/** 把某一份稿件按 revision 读成只读快照，放进独立的 id@revision 缓存。
 *  不写活跃编辑对象的 key、不过 ALIAS，所以不会污染作者正在写的最新稿；
 *  loadChapter/loadSceneDrafts 之后读它，也不会被最新版覆盖（key 不同）。 */
export async function loadDraftAtRevision(draftId: string, revision: number) {
  const draft = await invoke<Draft>('draft.read', { draftId, revision })
  const key = snapshotKey(draftId, revision)
  // 历史快照永远是只读副本：不存在「本地改动」，直接整份写入自己的 key
  DOCS[key] = { key, kind: 'cand', id: draft.draftId, sceneId: draft.sceneId, sceneRevision: draft.sceneRevision, name: draft.title, rev: draft.revision, body: draft.body, href: draft.href, readonly: true }
  return key
}

/** 日记的历史修订：同样放进独立的 id@revision 快照 key，只读，不进列表编辑位 */
export async function loadDiaryAtRevision(noteId: string, revision: number) {
  const note = await invoke<Diary>('diary.read', { noteId, revision })
  const key = diarySnapshotKey(noteId, revision)
  DOCS[key] = { key, kind: 'diary', id: note.noteId, name: note.title, rev: note.revision, body: note.body, diaryDate: note.diaryDate, untitled: note.untitled === true, href: note.href, readonly: true }
  return key
}

/** 历史快照是只读副本：编辑、保存必须先走「恢复为当前稿」动作 */
export function isReadonly(key: string) { return DOCS[key]?.readonly === true }

export async function loadChapter(chapterId: string, projectId: string, title: string) {
  const ch = (CHAPTERS[chapterId] ??= { chapterId, projectId, title, sceneIds: [], sourceKeys: [], state: 'idle' })
  if (ch.state === 'loading' || ch.state === 'ready') return
  ch.state = 'loading'
  try {
    const [chapter, sources] = await Promise.all([
      readChapterAll(chapterId),
      all<SourceSummary>('source.list', { projectId }),
    ])
    chapter.scenes.forEach(s => putScene(s, chapterId))
    await Promise.all(chapter.scenes.map(s => loadSceneDrafts(s.sceneId)))
    const bodies = await Promise.all(sources.map(s => invoke<Source>('source.read', { sourceId: s.sourceId })))
    ch.title = chapter.title
    ch.sceneIds = chapter.scenes.map(s => s.sceneId)
    ch.sourceKeys = bodies.map(putSource)
    ch.state = 'ready'
  } catch (error) {
    ch.state = 'error'
    throw error
  }
}

export async function loadSceneDetail(sceneId: string, revision?: number) {
  return putScene(await invoke<Scene>('scene.read', revision ? { sceneId, revision } : { sceneId }))
}

export interface SceneSnapshot {
  sceneId: string
  title: string
  revision: number
  chapterId?: string
  projectId?: string
  adopted?: { draftId: string, revision: number }
  detail?: Scene
}

/** 历史场景修订的不可变快照：不进共享 SCENES 对象，避免之后任何章节/场景读取用最新元数据覆盖历史采用记录 */
export async function loadSceneAtRevision(sceneId: string, revision: number): Promise<SceneSnapshot> {
  const s = await invoke<Scene>('scene.read', { sceneId, revision })
  return {
    sceneId: s.sceneId,
    title: s.title,
    revision: s.revision,
    chapterId: s.placement?.chapterId,
    projectId: s.placement?.projectId,
    adopted: s.adopted ? { ...s.adopted } : undefined,
    detail: s,
  }
}

export interface RecentGroup { head: string, rows: string[] }
export async function loadRecent(): Promise<RecentGroup[]> {
  const { items } = await invoke<{ items: RecentItem[] }>('manuscript.recent', { limit: 20 })
  const today = new Date().toDateString()
  const groups: RecentGroup[] = [{ head: '今天', rows: [] }, { head: '更早', rows: [] }]
  for (const item of items) {
    let key: string | undefined
    if (item.kind === 'draft') key = putDraft(await invoke<Draft>('draft.read', { draftId: item.id }))
    else if (item.kind === 'diary') key = putDiary(await invoke<Diary>('diary.read', { noteId: item.id }))
    if (!key) continue // 场景本身的修订不单独成行，它的候选稿会出现在列表里
    const d = DOCS[key]!
    if (d.kind === 'cand' && d.sceneId && !SCENES[d.sceneId]) await loadSceneDetail(d.sceneId)
    const fresh = item.updatedAt > 0 && new Date(item.updatedAt).toDateString() === today
    const group = groups[fresh ? 0 : 1]!
    if (!group.rows.includes(key)) group.rows.push(key)
  }
  return groups.filter(g => g.rows.length)
}

export async function loadDiaries(): Promise<RecentGroup[]> {
  const items = await all<Diary>('diary.list', {})
  const groups = new Map<string, string[]>()
  for (const n of items) {
    const [y, m] = (n.diaryDate ?? '').split('-')
    const head = n.diaryDate ? `${y} 年 ${Number(m)} 月` : '未标日期'
    groups.set(head, [...(groups.get(head) ?? []), putDiarySafe(n)])
  }
  return [...groups].map(([head, rows]) => ({ head, rows }))
}
