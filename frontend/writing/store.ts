// 读写页的状态与动作。组件只读这里的状态、调这里的动作。
// 交互规则见 docs/FRONTEND_DESIGN_GUIDELINES.md「交互模型」。
import { computed, reactive, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, UncertainError, describe, invoke, loggedPending, newStep, onceLogged, pendingWritesDelete, pendingWritesSet, receipt, reconcileDomain } from '../api/invoke'
import type { Diary, Draft, Scene, Source } from '../api/types'
import { LIBRARY, chapterLib, libForPath, libIds, libItem, loadLibrary } from '../library/library'
import { WRITING_HEADS, parsePath } from '../router'
import { CHAPTERS, DOCS, SCENES, aliasDoc, aliasDraft, isReadonly, keyOf, loadChapter, loadDiaries, loadDiaryAtRevision, loadDraftAtRevision, loadRecent, loadSceneAtRevision, loadSceneDetail, loadSceneDrafts, protectLocal, putDiary, putDraft, putScene, putSource, type RecentGroup } from './docs'

export type Col = 'lib' | 'list' | 'editor' | 'panel'
export type SaveState = 'saving' | 'conflict' | 'uncertain' | 'error'
export const VIEWS: [string, string][] = [['ov', '概览'], ['ev', '依据'], ['jd', '判断'], ['ch', '角色'], ['im', '插图'], ['bt', '对照稿'], ['pr', '提示词']]

export const S = reactive({
  focus: 'list' as Col,
  /** 视口档位：<40rem 手机、40-64rem 平板、≥64rem 桌面；与 theme.css 断点一致，由 App 的媒体查询维护 */
  tier: 'lg' as 'xs' | 'md' | 'lg',
  lib: 'recent',
  row: null as string | null,
  multi: null as string | null,
  /** 手机比稿显示哪一侧：0 = 当前稿，1 = 对照稿 */
  compareSide: 0 as 0 | 1,
  panel: true,
  view: 'ov',
  focusMode: false,
  editing: false,
  dirty: {} as Record<string, boolean>,
  save: {} as Record<string, SaveState | undefined>,
  /** 保存冲突时读到的最新版本，交给作者选择保留哪一份 */
  conflict: {} as Record<string, { rev: number, body: string } | undefined>,
  conflictLoad: {} as Record<string, 'loading' | 'error' | undefined>,
  /** 正在为这份稿件准备采用（保存、重读场景）。期间不能编辑，确认框里的修订号才可靠 */
  adoptPreparing: null as string | null,
  palette: false,
  help: false,
  adoptTarget: null as string | null,
  adoptPending: null as string | null,
  adopting: false,
  adoptNote: '',
  hot: null as string | null,
  recent: [] as RecentGroup[],
  diaries: [] as RecentGroup[],
  listState: {} as Record<string, 'loading' | 'ready' | 'error' | undefined>,
  /** 本次 applyPath 是否为未匹配任何已知形状的 404；影响列表落点的焦点（404 统一落可见 editor） */
  pathNotFound: false,
  tick: 0,
})

protectLocal(key => !!S.dirty[key] || !!S.save[key] || (S.editing && S.row === key))

// ---- 列表 ----
export interface Group { head: string, scene?: string, rows: string[] }
export const listModel = computed(() => {
  void S.tick
  const item = libItem(S.lib)
  const state = S.listState[S.lib]
  if (!item) return { title: '', groups: [] as Group[], page: undefined as string | undefined, state }
  if (item.page) return { title: item.label, groups: [] as Group[], page: item.page, state: 'ready' as const }
  if (item.chapter) {
    const ch = CHAPTERS[item.chapter.chapterId]
    const groups: Group[] = (ch?.sceneIds ?? []).map(s => ({ head: SCENES[s]!.title, scene: s, rows: SCENES[s]!.rows }))
    if (ch?.sourceKeys.length) groups.push({ head: '素材', rows: ch.sourceKeys })
    return { title: item.label, groups, page: undefined, state }
  }
  return { title: item.label, groups: (item.id === 'diary' ? S.diaries : S.recent) as Group[], page: undefined, state }
})
export const flatRows = computed(() => listModel.value.groups.flatMap(g => g.rows))
export const doc = computed(() => { void S.tick; return S.row ? DOCS[S.row] : undefined })
export const sceneOf = (key?: string | null) => { const d = key ? DOCS[key] : undefined; return d?.sceneId ? SCENES[d.sceneId] : undefined }

/** 加载资料库条目的列表内容。重复调用只加载一次，失败后可以再调 */
export async function ensureLib(id: string) {
  if (S.listState[id] === 'loading' || S.listState[id] === 'ready') return
  const item = libItem(id)
  if (!item || item.page) return
  S.listState[id] = 'loading'
  try {
    if (item.chapter) await loadChapter(item.chapter.chapterId, item.chapter.projectId, item.label)
    else if (id === 'diary') S.diaries = await loadDiaries()
    else S.recent = await loadRecent()
    S.listState[id] = 'ready'
  } catch (error) {
    S.listState[id] = 'error'
    toast.error('列表没有读出来', { description: describe(error) })
  }
}
export function reloadLib() {
  const item = libItem(S.lib)
  if (item?.chapter) { const ch = CHAPTERS[item.chapter.chapterId]; if (ch) ch.state = 'idle' }
  S.listState[S.lib] = undefined
  void selectAfterLoad(S.lib)
}
const firstReadable = () => { const rows = flatRows.value; return rows.find(r => DOCS[r]?.kind !== 'empty') ?? rows[0] ?? null }
async function selectAfterLoad(id: string) {
  const mine = navSeq
  await ensureLib(id)
  if (mine === navSeq && S.lib === id && (!S.row || !flatRows.value.includes(S.row))) S.row = firstReadable()
}

// ---- 采用 ----
/** 本幕采用记录指向这份稿件（不论哪个修订） */
export function isAdoptedDoc(key: string) {
  const d = DOCS[key]
  return !!d?.id && d.kind === 'cand' && sceneOf(key)?.adopted?.draftId === d.id
}
/** 本幕采用记录正好是这份稿件的当前修订，且没有未保存改动 */
export function isAdopted(key: string) {
  return isAdoptedDoc(key) && sceneOf(key)!.adopted!.revision === DOCS[key]!.rev && !S.dirty[key]
}
export function canAdopt(key?: string | null) {
  const d = key ? DOCS[key] : undefined
  // 历史快照只读：编辑/保存已被拦，采用入口同样不允许（P1-6）
  return !!d && d.kind === 'cand' && !isReadonly(d.key) && !!sceneOf(key) && (!!d.id || !!S.dirty[key!]) && !isAdopted(key!) && S.save[key!] !== 'conflict'
}

// ---- 保存：每份稿件各自一个定时器，换稿或结束编辑时立即提交 ----
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const inflight = new Map<string, Promise<boolean>>()
let discarding = false
/** 结果不明的写请求：下次提交时，输入没变就沿用 stepId 重发；输入变了先查它的回执。
 *  持久化日志以 `writing:<key>` 为命名空间，写作域只增删自己的条目，绝不整表覆盖其他领域（P1-1）。 */
const unresolved = new Map<string, { operationId: string, stepId: string, input: string }>()
const writingLogKey = (key: string) => `writing:${key}`
/** 共享日志的精准落盘：只动写作域自己的这一条 */
function persistPending(key: string) {
  const entry = unresolved.get(key)
  if (entry) pendingWritesSet(writingLogKey(key), entry)
  else pendingWritesDelete(writingLogKey(key))
}

export function markDirty(key: string) {
  if (isReadonly(key)) return // 历史快照是只读副本：任何输入都不进入保存管线（P1-6）
  S.dirty[key] = true
  if (S.save[key] === 'error' || S.save[key] === 'uncertain') S.save[key] = undefined
  schedule(key, 1100)
}
function schedule(key: string, ms: number) {
  if (discarding) return
  clearTimeout(timers.get(key))
  timers.set(key, setTimeout(() => { void commit(key) }, ms))
}

/** 提交这份文稿的未保存改动。返回是否已与后端一致 */
export async function commit(key: string | null | undefined): Promise<boolean> {
  if (!key) return true
  if (discarding) return false
  if (isReadonly(key)) return true // 只读快照没有可提交的改动（P1-6）
  clearTimeout(timers.get(key))
  timers.delete(key)
  const running = inflight.get(key)
  if (running) { await running; return S.dirty[key] ? commit(key) : !S.save[key] }
  if (!S.dirty[key] || S.save[key] === 'conflict') return !S.dirty[key]
  // 代次快照随任务共享：在途期间被丢弃（代次推进）时，迟到回调只结束保存、照常把已发送内容对账，不再动任何 UI/选中/地址状态（P1-7）
  const gen = docGeneration(key)
  const task = send(key, gen)
  inflight.set(key, task)
  try { return await task } finally { inflight.delete(key) }
}

/** 回执落地的结算：已发送的内容照常对账（缓存/别名/未确认日志），UI 状态只在代次还新鲜时才动（P1-7） */
function settleLanded(key: string, landed: Draft | Source | Diary, live: () => boolean) {
  applySaved(key, landed)
  unresolved.delete(key)
  persistPending(key)
  if (live()) S.save[key] = undefined
}

async function send(key: string, gen: number): Promise<boolean> {
  const live = () => !discarding && isDocGeneration(key, gen)
  const d = DOCS[key]
  if (!d || isReadonly(key)) return true // 只读快照不进保存管线（P1-6）
  if (!d.body.trim()) {
    // 后端不接受空正文。首稿还没落笔就保持本地状态，已有稿件提示作者
    if (d.id) { S.save[key] = 'error'; toast.error('正文不能为空', { description: '写点内容后会自动保存' }) }
    return false
  }
  S.save[key] = 'saving'
  try {
    let req = request(key)
    let stepId = newStep()
    const pending = unresolved.get(key)
    if (pending && pending.operationId === req.operationId && pending.input === JSON.stringify(req.input)) {
      stepId = pending.stepId // 同一份内容：原样重发，后端按 stepId 去重
    } else if (pending) {
      // 内容已经变了：先确认上一次有没有落地，落地了就以它的修订号为基础
      const landed = await receipt<Draft | Source | Diary>(pending.operationId, pending.stepId)
      if (landed) settleLanded(key, landed, live)
      else { unresolved.delete(key); persistPending(key) }
      if (!live()) return false
      // 等回执期间作者可能又改了，按此刻的正文重新组请求
      req = request(key)
      if (!DOCS[key]!.body.trim()) { if (live()) S.save[key] = undefined; return false }
    }
    // 判断「保存后有没有新改动」只能和实际发出去的正文比
    const sent = (req.input as { body: string }).body
    const creating = !d.id
    unresolved.set(key, { operationId: req.operationId, stepId, input: JSON.stringify(req.input) })
    persistPending(key)
    const result = await invoke<Draft | Source | Diary>(req.operationId, req.input, { stepId, write: true })
    settleLanded(key, result, live)
    if (!live()) return true // 在途期间已丢弃：对账照常做完（上面已做），UI 与地址一律不动（P1-7）
    // 建出来了：选中保持原 key（编辑状态跟 key 走）。身份与深链接补写必须在正文差异判断之前（P2-12）：
    // 若作者保存后继续输入，差异分支会提前返回、以后再保存 creating 已是 false，地址将永久停在新建态。
    // 迟到的创建响应只认「当前选中仍是这条 key」才改地址，绝不能改写已经切走的其他页面地址。
    if (creating && d.kind === 'diary' && DOCS[key]!.id) {
      if (S.row === key) {
        history.replaceState(null, '', `/diaries/${encodeURIComponent(DOCS[key]!.id!)}`)
        window.dispatchEvent(new CustomEvent('sth:navigate'))
      }
    }
    // 请求途中作者又改了，接着保存
    if (DOCS[key]!.body !== sent) { schedule(key, 300); return false }
    S.dirty[key] = false
    S.tick++
    return true
  } catch (error) {
    return onSaveError(key, gen, error)
  }
}

function request(key: string): { operationId: string, input: object } {
  const d = DOCS[key]!
  if (d.kind === 'cand' && !d.id) {
    const scene = SCENES[d.sceneId!]!
    return { operationId: 'draft.create', input: { sceneId: d.sceneId, sceneRevision: scene.revision, title: d.name, body: d.body } }
  }
  if (d.kind === 'cand') return { operationId: 'draft.revise', input: { draftId: d.id, expectedRevision: d.rev, body: d.body } }
  if (d.kind === 'mat') return { operationId: 'source.revise', input: { sourceId: d.id, expectedRevision: d.rev, body: d.body } }
  if (d.kind === 'diary' && !d.id) return { operationId: 'diary.create', input: { title: d.name, body: d.body, diaryDate: d.diaryDate } }
  return { operationId: 'diary.revise', input: { noteId: d.id, ...(d.untitled ? {} : { title: d.name }), body: d.body, diaryDate: d.diaryDate, expectedRevision: d.rev } }
}

function applySaved(key: string, result: Draft | Source | Diary) {
  // 没有修订号的结果不可信，按结果不明处理，保留这次请求的 stepId 等下次查回执
  if (!result || typeof result.revision !== 'number') throw new ApiError('network', 0, 'truncated', '网络没有响应')
  const d = DOCS[key]!
  if ('draftId' in result && !d.id) { aliasDraft(result.draftId, key); d.id = result.draftId; d.href = result.href; d.sceneRevision = result.sceneRevision }
  if ('noteId' in result && !d.id) {
    aliasDoc(result.noteId, key, 'n') // 日记 key 不换：编辑状态跟 key 走，读到同一篇时落回这个 key（P1-5：显式命名空间）
    d.id = result.noteId
    d.href = result.href
    S.listState.diary = undefined
    void ensureLib('diary')
  }
  d.rev = result.revision
  d.baseline = result.body ?? d.body // 已落盘基线：离页「丢弃草稿」回退到这里
  d.savedAt = Date.now()
}

async function onSaveError(key: string, gen: number, error: unknown): Promise<boolean> {
  // 代次已推进（在途期间被丢弃）：已发送内容的对账由丢弃前的 awaitInflight 兜底，这里不动任何 UI（P1-7）
  if (!isDocGeneration(key, gen)) return false
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    unresolved.delete(key)
    persistPending(key)
    S.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    // 回执和一次重发都没有确定结果。保留草稿和这次的 stepId，稍后先查回执再继续
    S.save[key] = 'uncertain'
    schedule(key, 5000)
    return false
  }
  unresolved.delete(key)
  persistPending(key)
  S.save[key] = 'error'
  toast.error('没有保存', { description: describe(error) })
  return false
}

/** 读取冲突的最新版本。失败时保留草稿，界面给出重试入口，几秒后也会自动再试一次 */
export async function loadConflict(key: string) {
  if (S.conflictLoad[key] === 'loading') return
  S.conflictLoad[key] = 'loading'
  try {
    const d = DOCS[key]!
    const latest = d.kind === 'cand' ? await invoke<Draft>('draft.read', { draftId: d.id })
      : d.kind === 'mat' ? await invoke<Source>('source.read', { sourceId: d.id })
      : await invoke<Diary>('diary.read', { noteId: d.id })
    S.conflict[key] = { rev: latest.revision, body: latest.body }
    S.conflictLoad[key] = undefined
  } catch {
    S.conflict[key] = undefined
    S.conflictLoad[key] = 'error'
    setTimeout(() => { if (S.save[key] === 'conflict' && S.conflictLoad[key] === 'error') void loadConflict(key) }, 5000)
  }
}

/** 冲突处理：用我的改动覆盖最新版本 */
export function keepMine(key: string) {
  const c = S.conflict[key]
  if (!c) return
  DOCS[key]!.rev = c.rev
  S.conflict[key] = undefined
  S.save[key] = undefined
  void commit(key)
}
/** 冲突处理：放弃本地改动，载入最新版本。正文、修订号、已落盘基线必须原子更新：
 *  只改正文不配基线，之后「丢弃草稿」会把旧正文配上最新修订号，绕过冲突保护（P1-8）。 */
export function takeTheirs(key: string) {
  const c = S.conflict[key]
  if (!c) return
  if (S.row === key) S.editing = false
  Object.assign(DOCS[key]!, { rev: c.rev, body: c.body, baseline: c.body })
  S.conflict[key] = undefined
  S.save[key] = undefined
  S.dirty[key] = false
  S.tick++
}

export const hasUnsaved = () => Object.values(S.dirty).some(Boolean) || inflight.size > 0

/** 离页弹窗选「丢弃草稿」：取消未发出的防抖任务（绝不主动发送）、清未保存标记与未确认写请求，并回退未落盘的正文（P2-3/P1-7）。
 *  本地正文是作者输入的唯一载体，不清正文等于没丢弃。409 冲突由编辑界面自己处理，不在这里动。
 *  调用前由 App 先 awaitInflight() 让在途请求结清对账；代次推进让丢弃后回来的迟到回调只落对账、不再改选中/地址/编辑状态。 */
const discardGen = new Map<string, number>()
/** 这次回调启动时的代次还新鲜吗；不新鲜说明中途被丢弃/换稿 */
export function isDocGeneration(key: string, gen: number) { return (discardGen.get(key) ?? 0) === gen }
export function docGeneration(key: string) { return discardGen.get(key) ?? 0 }

/** 丢弃草稿前的对账闸（P1-7）：只等已经在途的请求把已发送的内容结清（回执、别名、pending 日志），
 *  绝不主动发送还在防抖窗口里的输入——未发出的内容随丢弃消失，已发出的请求落地后由代次检查隔离迟到 UI。
 *  等待失败（网络断）照样继续丢弃：未确认的请求留在 pending 日志里照常对账，绝不拦在确认框前。 */
export async function freezeAndAwaitInflight(): Promise<void> {
  discarding = true
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  S.editing = false
  await Promise.allSettled(inflight.values())
}

export function discardAllDrafts() {
  for (const key of Object.keys(S.dirty)) {
    discardGen.set(key, (discardGen.get(key) ?? 0) + 1) // 丢弃动作让这份稿件的迟到回调失效
    S.dirty[key] = false
    clearTimeout(timers.get(key))
    timers.delete(key)
    const d = DOCS[key]
    if (d && !d.id && d.kind !== 'empty') {
      // 从未落盘的本地文稿（新日记、空场景首稿占位外的 new: 文档）：整份移除，回到它出现前的状态
      const scene = d.sceneId ? SCENES[d.sceneId] : undefined
      if (scene) scene.rows = scene.rows.filter(k => k !== key)
      if (S.row === key) S.row = scene?.rows[0] ?? null
      delete DOCS[key]
    } else if (d) {
      // 已有服务端正文的文稿：回退到上次保存/读取的基线内容
      d.body = d.baseline ?? d.body
    }
    if (S.save[key] !== 'conflict') S.save[key] = undefined
  }
  // 丢弃后必须让依赖 S.tick 的列表与正文重算、并退出编辑态：否则列表行仍显示被丢弃的正文，
  // 编辑中的 shown 也不会用回退后的基线重渲染（P1-8）
  S.editing = false
  discarding = false
  S.tick++
}
export function endEdit() {
  if (!S.editing) return
  S.editing = false
  void commit(S.row)
}
// 当前稿一换（任何入口），先结束编辑并提交旧稿
watch(() => S.row, (_n, old) => { S.editing = false; void commit(old) }, { flush: 'sync' })
// 焦点离开正文时结束编辑
watch(() => S.focus, f => { if (f !== 'editor') endEdit() }, { flush: 'sync' })

export function beginEdit() {
  const d = doc.value
  if (!d || listModel.value.page) return
  if (isReadonly(d.key)) { toast('这是历史快照，只能阅读；要基于它写作用「恢复为当前稿」'); return }
  if (S.save[d.key] === 'conflict') { toast('先处理保存冲突，再继续编辑'); return }
  if (S.adoptPreparing === d.key || S.adoptTarget === d.key) return
  if (d.kind === 'empty') createFirstDraft()
  S.editing = true
}

/** 空场景落笔：只替换「开始写第一稿」占位。第一次输入非空内容时才在后端建稿 */
let seq = 0
export function createFirstDraft() {
  const d = doc.value
  if (!d || d.kind !== 'empty') return
  const scene = SCENES[d.sceneId!]!
  const key = `new:${d.sceneId}:${++seq}`
  const n = scene.rows.filter(k => DOCS[k]?.kind === 'cand').length + 1
  DOCS[key] = { key, kind: 'cand', sceneId: d.sceneId, name: `候选 ${n}`, rev: 0, body: '' }
  scene.rows = [...scene.rows.filter(k => DOCS[k]?.kind !== 'empty'), key]
  navigate()
  S.row = key
  S.tick++
}

// ---- 创建入口 ----
// 日记与「本章新一幕」都有创建闭环；作品/章节本身仍只有后端与委托任务能建，空态文案明示，不摆死按钮。
let pendingCreate = false

/** 空日记列表（以及日记页任何时刻）的「写今天的日记」：今天已有就打开那一篇，不重复建 */
export async function createTodayDiary() {
  if (pendingCreate) return
  pendingCreate = true
  try {
    const date = new Date()
    const diaryDate = `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
    await ensureLib('diary')
    const existing = S.diaries.flatMap(g => g.rows).map(k => DOCS[k]!).find(d => d.diaryDate === diaryDate)
    if (existing) { await openDoc(existing.key, S.tier === 'xs' ? 'editor' : 'list'); return }
    // 后端不接受空正文：先落一篇本地未保存日记，首次非空输入时经 diary.create 建出来（见 request/applySaved）
    const key = `new:diary:${diaryDate}`
    DOCS[key] ??= { key, kind: 'diary', name: `${diaryDate} 日记`, rev: 0, body: '', diaryDate }
    S.listState.diary = undefined
    await ensureLib('diary')
    await openDoc(key, 'editor')
    pushPath('/diaries')
    toast('先写内容，首次输入后自动建成今天的日记')
  } finally { pendingCreate = false }
}

const chapterCreateKey = (chapterId: string) => 'chapter-create:' + chapterId

export async function createSceneInChapter() {
  const item = libItem(S.lib)
  if (!item?.chapter || pendingCreate) return
  pendingCreate = true
  const { chapterId } = item.chapter
  const originLib = item.id
  const mine = navSeq
  const key = chapterCreateKey(chapterId)
  try {
    const { result } = await onceLogged<Scene>(key, loggedPending(key), 'chapter.scene.create', { chapterId, title: '新的一幕' })
    const chapter = CHAPTERS[chapterId]
    if (chapter) chapter.state = 'idle'
    S.listState[originLib] = undefined
    if (superseded(mine) || S.lib !== originLib) return
    await ensureLib(originLib)
    if (superseded(mine) || S.lib !== originLib) return
    const first = SCENES[result.sceneId]?.rows[0]
    if (first) {
      S.row = first
      S.focus = S.tier === 'xs' ? 'editor' : 'list'
      pushPath('/scenes/' + encodeURIComponent(result.sceneId))
      toast.success('新的一幕建好了', { description: '按 ↩ 直接落笔' })
    }
  } catch (error) {
    if (error instanceof UncertainError) {
      toast('新建结果未确认', { description: '再点一次会先核对这次新建' })
    } else {
      toast.error('没有建好新的一幕', { description: describe(error) })
    }
  } finally { pendingCreate = false }
}

async function recoverChapterCreation() {
  const path = location.pathname
  const route = parsePath(path)
  if (route.invalid || route.head !== 'chapters' || !route.id) return
  const key = chapterCreateKey(route.id)
  const pending = loggedPending(key)
  if (!pending) return
  const mine = navSeq
  try {
    const scene = await receipt<Scene>(pending.operationId, pending.stepId)
    if (!scene || location.pathname !== path || superseded(mine) || hasUnsaved()) return
    history.replaceState(history.state, '', scene.href)
    window.dispatchEvent(new CustomEvent('sth:navigate', { detail: { identified: true } }))
    await applyPath(location.pathname + location.search)
    if (location.pathname === scene.href) pendingWritesDelete(key)
  } catch { /* Keep the original step available for an explicit retry. */ }
}

function pushPath(path: string) {
  if (location.pathname !== path) {
    history.pushState(null, '', path)
    // 内部导航通知：App 只同步 routePath，不重新 applyPath（store 已处理焦点与数据）
    window.dispatchEvent(new CustomEvent('sth:navigate'))
  }
}

/**
 * 导航意图序号。每个改变「看哪里」的入口都取一个新号；异步读取回来后号已经变了，
 * 说明作者又去了别处，这次读取的结果只进缓存，不再改当前页面。
 */
let navSeq = 0
const navigate = () => ++navSeq
const superseded = (mine: number) => mine !== navSeq

/** 导航必须先过保存守卫：先把当前稿提交出去，再改选中、地址（P1-7）。
 *  旧实现先 `S.row = null` 再 pushPath，watch 触发的提交和地址变更同帧竞速，
 *  在途保存的回执回来时会解引用已被换掉的选中项。 */
export async function pickLib(id: string, advance = true) {
  const item = libItem(id)
  if (!item) return
  await commit(S.row)
  navigate()
  S.lib = id
  // Arrow traversal keeps the library mounted; click/Enter enters the workbench.
  if (!advance && item.projectId && !item.chapter) { S.focus = 'lib'; return }
  S.multi = null
  S.compareSide = 0
  S.row = null
  // 手机上「点进条目」要落到可见栏：读写页落在列表，领域页（角色/研究/任务/设置等）落在正文。
  // 方向键（advance=false）只是移动资料库选择，仍留在资料库。
  const domainPage = !!item.page || !WRITING_HEADS.has(item.path.split('/')[1] ?? '')
  S.focus = S.tier === 'xs' && advance ? (domainPage ? 'editor' : 'list') : 'lib'
  pushPath(item.path)
  if (domainPage) {
    if (!advance) S.focus = 'lib'
    return
  }
  void selectAfterLoad(id)
  S.row = firstReadable()
}
export async function pickRow(key: string, shift = false) {
  const cur = S.row ? DOCS[S.row] : undefined
  const d = DOCS[key]!
  await commit(S.row)
  navigate()
  if (shift && cur && d.sceneId && d.sceneId === cur.sceneId && key !== S.row && d.kind === 'cand' && cur.kind === 'cand') { S.multi = key; S.compareSide = 0 }
  else { S.row = key; S.multi = null }
  S.focus = S.tier === 'xs' ? 'editor' : 'list'
}
/** 打开一份文稿：列表跟着回到它所在的章节 */
export async function openDoc(key: string, focus: Col = 'editor') {
  const d = DOCS[key]
  if (!d) return
  const mine = navigate()
  const chapterId = sceneOf(key)?.chapterId
  const lib = d.kind === 'diary' ? 'diary' : chapterId ? chapterLib(chapterId) : S.lib
  if (lib !== S.lib) {
    S.lib = lib
    pushPath(libItem(lib)?.path ?? '/recent')
    await ensureLib(lib)
    if (superseded(mine)) return
  }
  S.row = key
  S.multi = null
  S.compareSide = 0
  S.focusMode = false
  S.focus = focus
}
export async function openSource(sourceId: string) {
  const key = keyOf.source(sourceId)
  if (!DOCS[key]) {
    const mine = navigate()
    try { putSource(await invoke<Source>('source.read', { sourceId })) } catch (error) { toast.error('资料没有读出来', { description: describe(error) }); return }
    if (superseded(mine)) return
  }
  await openDoc(key)
}
export function jumpScene(sceneId: string) {
  const s = SCENES[sceneId]
  if (!s) return
  const adopted = s.adopted && s.rows.find(k => DOCS[k]?.id === s.adopted!.draftId)
  void openDoc(adopted ?? s.rows[0]!)
}
export function setView(v: string) { S.view = v; S.panel = true; S.focusMode = false; S.focus = 'panel' }
/** 顶出本稿面板的判断视图并高亮一条判断（Ctrl K 命中、?judgment= 深链接共用） */
export function showJudgment(judgmentId: string) { setView('jd'); S.hot = null; requestAnimationFrame(() => { S.hot = judgmentId }) }
export function hotJudgment(j: string) { showJudgment(j) }

const cands = (key: string) => (sceneOf(key)?.rows ?? []).filter(c => DOCS[c]?.kind === 'cand')
export const canCompare = computed(() => {
  const d = doc.value
  return !!d?.sceneId && d.kind === 'cand' && cands(d.key).some(c => c !== S.row)
})
export function compareNext() {
  if (!S.row || !canCompare.value) return
  navigate()
  S.multi = cands(S.row).filter(c => c !== S.row)[0]!
  S.compareSide = 0
  // 手机比稿占正文区（列表不可见）；平板/桌面并排，焦点回列表方便换第二稿
  S.focus = S.tier === 'xs' ? 'editor' : 'list'
}

// adoptTarget 控制对话框开合；adoptPending 记录要采用的稿件，不随对话框关闭被清空
export async function askAdopt(key?: string | null) {
  const target = key ?? S.row
  endEdit()
  if (!target || !canAdopt(target) || S.adoptPreparing) return
  // 准备期间锁住编辑：先保存，确认框里显示的修订号才是真实要采用的那个；再读一次场景，拿到最新的采用记录
  S.adoptPreparing = target
  try {
    if (!await commit(target)) { toast.error('这份稿件还没保存，暂时不能采用', { description: '保存成功后再采用' }); return }
    try { await loadSceneDetail(DOCS[target]!.sceneId!) } catch (error) { toast.error('读取这一幕失败', { description: describe(error) }); return }
    if (!canAdopt(target) || S.dirty[target]) return
    S.adoptNote = ''
    S.adoptPending = target
    S.adoptTarget = target
  } finally {
    S.adoptPreparing = null
  }
}
let adoptStep: { key: string, sceneRevision: number, draftRevision: number, stepId: string } | null = null
export async function doAdopt() {
  const key = S.adoptPending
  if (!key || !canAdopt(key) || S.adopting || isReadonly(key)) return
  const d = DOCS[key]!
  const scene = SCENES[d.sceneId!]!
  // 同一次确认的重试沿用 stepId；场景或稿件修订变了就是新的动作
  if (!adoptStep || adoptStep.key !== key || adoptStep.sceneRevision !== scene.revision || adoptStep.draftRevision !== d.rev) {
    adoptStep = { key, sceneRevision: scene.revision, draftRevision: d.rev, stepId: newStep() }
  }
  S.adopting = true
  try {
    const result = await invoke<Scene>('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: d.id, draftRevision: d.rev }, { stepId: adoptStep.stepId, write: true })
    adoptStep = null
    putScene(result)
    S.adoptTarget = null
    S.adoptPending = null
    await openDoc(key, S.focus)
    S.tick++
    toast.success(`已采用 ${d.name} · 修订 ${d.rev}`, { description: `「${scene.title}」的章节采用记录已更新` })
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'conflict') {
      adoptStep = null
      await loadSceneDetail(scene.sceneId).catch(() => {})
      S.adoptNote = '这一幕刚在别处更新过。上面是最新的采用记录，请再确认一次。'
      if (!canAdopt(key)) { S.adoptTarget = null; toast('这份稿件已经是本幕采用稿') }
    } else {
      S.adoptNote = describe(error)
    }
  } finally {
    S.adopting = false
  }
}

// ---- 键盘移动 ----
const ORDER: Col[] = ['lib', 'list', 'editor', 'panel']
export function moveCol(dir: number) {
  if (dir > 0 && S.focus === 'lib' && libItem(S.lib)?.projectId && !libItem(S.lib)?.chapter) { void pickLib(S.lib); return }
  const i = ORDER.indexOf(S.focus) + dir
  if (i < 0 || i >= ORDER.length) return
  const to = ORDER[i]!
  if (S.multi && to === 'panel') return
  if (to === 'editor' && listModel.value.page) return
  if (to !== 'editor' && S.focusMode) S.focusMode = false
  if (to === 'panel') S.panel = true
  S.focus = to
}
export function stepLib(dir: number) {
  const ids = libIds.value
  const k = ids.indexOf(S.lib) + dir
  if (k >= 0 && k < ids.length) void pickLib(ids[k]!, false)
}
/** 键盘换稿和改变比稿对象都是新的导航意图，迟到的异步打开不能再改选中项 */
export function stepList(dir: number, extend: boolean) {
  const rows = flatRows.value
  if (!rows.length) return
  navigate()
  if (extend && S.row) {
    const d = DOCS[S.row]!
    if (d.kind !== 'cand') return
    const sib = cands(S.row)
    const base = S.multi ?? S.row
    let k = sib.indexOf(base) + dir
    if (sib[k] === S.row) k += dir
    if (k >= 0 && k < sib.length) S.multi = sib[k]!
    return
  }
  S.multi = null
  S.compareSide = 0
  const k = Math.max(0, Math.min(rows.length - 1, rows.indexOf(S.row ?? '') + dir))
  S.row = rows[k]!
}
export function stepView(dir: number) {
  const k = VIEWS.findIndex(v => v[0] === S.view) + dir
  if (k >= 0 && k < VIEWS.length) S.view = VIEWS[k]![0]
}
export function exitCompare() {
  navigate()
  S.multi = null
  S.compareSide = 0
  // 手机比稿是从正文进来的，退出回正文；桌面比稿并排于列表，退出回列表选行
  S.focus = S.tier === 'xs' ? 'editor' : 'list'
}
/** 比稿当前侧（手机单栏显示哪一份；桌面两份并排时仅作 ← → 换序的语义） */
export function switchCompareSide() {
  if (!S.multi) return
  navigate()
  if (S.compareSide === 0) {
    // 手机：换到另一侧；桌面：维持「当前稿在左」，交换两份的角色
    if (S.tier === 'xs') { S.compareSide = 1; return }
    const cur = S.row!
    S.row = S.multi
    S.multi = cur
    return
  }
  S.compareSide = 0
}
export function escape() {
  if (S.multi) { exitCompare(); return }
  if (S.focus === 'panel') S.focus = 'editor'
  else if (S.focus === 'editor') { S.focusMode = false; S.focus = 'list' }
  else if (S.focus === 'list') S.focus = 'lib'
}

// ---- 启动与地址 ----
export async function applyPath(path: string) {
  const mine = navigate()
  // 与 App 路由共用唯一解析结果（P2-3）：段数/解码/revision 非法在这里判定，不再各自重解析。
  const { pathname, head, id, revision: parsedRevision, invalid } = parsePath(path)
  // 非法地址（段数超出、解码失败、非法 revision）不进入任何数据加载：
  // 固定可见 404 由 App 的 not-found 页渲染，这里只把焦点落到正文 pane，手机档也能看到。
  if (invalid) {
    S.pathNotFound = true
    S.multi = null
    S.compareSide = 0
    S.row = null
    S.focus = 'editor'
    return
  }
  if (!head) { S.pathNotFound = false; S.focus = 'editor'; return }
  // 角色与资料的集合和详情都在正文区；手机也只显示这个 pane，不落到读写页中栏
  if (['characters', 'sources', 'entities', 'projects'].includes(head)) {
    const target = libForPath(pathname)
    if (typeof target === 'string') S.lib = target
    S.pathNotFound = false
    S.multi = null
    S.compareSide = 0
    S.focus = 'editor'
    return
  }
  // 设置与连接页：正文区落点，手机也只显示这个 pane
  if (head === 'settings') {
    S.lib = 'settings'
    S.multi = null
    S.compareSide = 0
    S.focus = 'editor'
    return
  }
  // 判断领域路由：集合与详情都是正文区页面，统一落 editor。
  // 本稿面板里的判断高亮是另一个明确动作（命令面板 hotJudgment），不与领域路由混用。
  if (head === 'judgments') {
    S.lib = 'g-res'
    S.focus = 'editor'
    return
  }
  // 阶段四领域页：集合与详情都在正文区，只同步资料库选中与焦点，不触碰读写页稿件状态
  if (['tasks', 'jobs', 'generations', 'generation-batches', 'templates', 'writing-requirements', 'generation-plans', 'events', 'narratives', 'branches', 'media', 'compositions', 'research'].includes(head)) {
    const target = libForPath(pathname)
    if (typeof target === 'string') S.lib = target
    S.multi = null
    S.compareSide = 0
    S.focus = 'editor'
    return
  }
  const target = libForPath(pathname)
  // 不是任何已知路径头：404 页。落点在正文区，让 not-found 页在手机也可见。
  if (!WRITING_HEADS.has(head)) {
    S.pathNotFound = true
    S.focus = 'editor'
    return
  }
  // 读写页地址形状严格：只收 /head 与 /head/:id 两种；多余片段已在 invalid 分支 404。
  // 合法读写页地址进入领域加载：清掉 404 标记（日记/章节/稿件/场景的 404 由各 catch 分支各自落 editor/list）
  S.pathNotFound = false
  // 精确链接恢复 revision：parsePath 已保证它是合法正整数（非法会在上面 404）
  const revision = parsedRevision
  // 新地址与新选中稿都不带上一页的第二候选：比稿状态按地址归一化，恢复点清晰
  S.multi = null
  S.compareSide = 0
  // 日记深链接：/diaries/:id 按 noteId 精确打开，带 ?revision= 读成只读历史快照；/diaries 仍是列表
  const diaryNoteId = head === 'diaries' ? id : undefined
  if (head === 'diaries' && diaryNoteId) {
    S.lib = 'diary'
    try {
      // 带 revision 时这一读拿的就是历史修订；先读最新（列表需要），再按需读历史快照
      const latest = await invoke<Diary>('diary.read', { noteId: diaryNoteId })
      if (superseded(mine)) return
      const latestKey = putDiary(latest)
      await ensureLib('diary')
      if (superseded(mine)) return
      if (revision !== undefined) {
        // 显式版本入口永远用独立只读快照 key：即使与最新修订相等，也不能复用活跃编辑对象（P1-6）
        S.row = await loadDiaryAtRevision(diaryNoteId, revision)
      } else {
        // putDiary 会把本页新建后拿到真实 ID 的日记落回原来的 key（aliasDoc）；那里的编辑状态不能丢
        S.row = latestKey
      }
      if (superseded(mine)) return
      S.focus = 'editor'
    } catch (error) {
      if (superseded(mine)) return
      toast.error('这篇日记打不开', { description: describe(error) })
      navigate()
      S.row = null
      S.focus = 'list'
      await selectAfterLoad('diary')
    }
    return
  }
  if (typeof target === 'string') {
    S.lib = target
    S.row = null
    // 404 未匹配任何已知形状时统一落可见 editor；正常列表页（最近/日记/章）落 list。
    S.focus = S.pathNotFound ? 'editor' : 'list'
    await selectAfterLoad(target)
    return
  }
  // 精确链接恢复 revision：parsePath 已保证它是合法正整数
  const readDraft = (draftId: string) => invoke<Draft>('draft.read', revision ? { draftId, revision } : { draftId })
  try {
    if ('draftId' in target) {
      // 先确认它落在哪一幕、把章节读进内存（loadChapter 会用最新版覆盖缓存），
      // 最后按需把目标修订读回缓存——顺序不能反，否则历史版会被最新版覆盖。
      const draft = await readDraft(target.draftId)
      const scene = await loadSceneDetail(draft.sceneId)
      if (superseded(mine)) return
      if (scene.chapterId) {
        S.lib = chapterLib(scene.chapterId)
        await ensureLib(S.lib)
        if (superseded(mine)) return
      }
      // 章节未收编的场景不会经 loadChapter，这里补一次场景稿件
      if (!scene.chapterId) await loadSceneDrafts(draft.sceneId)
      // 过期检查放在历史读取之前：已经去了别处时，这次读取连缓存都不写
      if (superseded(mine)) return
      const key = revision !== undefined
        ? await loadDraftAtRevision(target.draftId, revision)
        : SCENES[draft.sceneId]?.rows.find(k => DOCS[k]?.id === target.draftId) ?? putDraft(draft)
      if (superseded(mine)) return
      S.row = key
      S.focus = 'editor'
      return
    }
    // 场景深链接：带 ?revision= 时用独立历史快照（不进共享 SCENES，之后章节加载不会把历史采用记录覆盖成最新）；
    // 不带时走共享缓存。地址带的场景修订把采用稿钉在当时的修订快照上
    const scene = revision !== undefined
      ? await loadSceneAtRevision(target.sceneId, revision)
      : await loadSceneDetail(target.sceneId)
    await loadSceneDrafts(target.sceneId)
    if (superseded(mine)) return
    if (scene.chapterId) {
      S.lib = chapterLib(scene.chapterId)
      await ensureLib(S.lib)
      if (superseded(mine)) return
    }
    const adopted = scene.adopted
    const rows = SCENES[target.sceneId]?.rows ?? []
    const pinnedKey = revision !== undefined && adopted
      // 显式版本入口永远用独立只读快照 key：即使采用稿修订与当前缓存相等，也不复用可编辑对象（P1-6）
      ? await loadDraftAtRevision(adopted.draftId, adopted.revision)
      : undefined
    if (superseded(mine)) return
    // 场景本身带 revision：落采用稿在那一版指向的稿件修订快照；不带 revision 落最新采用稿，都没有就第一行
    S.row = pinnedKey ?? rows.find(k => DOCS[k]?.id === adopted?.draftId) ?? rows[0] ?? null
    S.focus = 'editor'
  } catch (error) {
    if (superseded(mine)) return
    toast.error('这个链接打不开', { description: describe(error) })
    navigate()
    S.lib = 'recent'
    await selectAfterLoad('recent')
  }
}

export async function start() {
  // 启动先对账上次会话「结果未确认」的写请求：落地的补记回执（正文以下次列表读取为准），
  // 没有落地的装回运行中的 unresolved，下一次保存沿用原 stepId 安全重发。
  // 对账本身失败（网络没回来）同样装回并保留日志，本次会话继续按未确认处理。
  const retained = await reconcileDomain('writing', () => { /* 落地正文以下次列表读取为准，这里只清日志 */ })
  unresolved.clear()
  for (const [key, entry] of retained) unresolved.set(key, entry)
  try { await loadLibrary() } catch (error) { toast.error('资料库没有读出来', { description: describe(error) }) }
  await applyPath(location.pathname + location.search)
  void recoverChapterCreation()
}
export { LIBRARY, putDiary }
