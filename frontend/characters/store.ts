// 角色领域状态与动作。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke, newStep, pendingWritesLoad, pendingWritesSave, receipt, reconcileDomain } from '../api/invoke'
import { replaceCreatedRoute } from '../router'
import type { Character, CharacterEntry, List } from './types'

export const CHARACTERS = reactive({
  list: [] as Character[],
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  current: null as Character | null,
  selectedId: null as string | null,
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  detailError: '' as string,
  /** 正在编辑的角色 key。创建时用 'new' */
  editing: null as string | null,
  dirty: {} as Record<string, boolean>,
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>,
  conflict: {} as Record<string, { revision: number, name: string, description?: string, persona?: string, entries: CharacterEntry[] } | undefined>,
  /** 草稿按角色 key 存这里：切换条目、离页后再回来（含 beforeunload 判断）都不丢 */
  drafts: {} as Record<string, { name: string, persona: string, entries: CharacterEntry[] }>,
})

let listSeq = 0
let detailSeq = 0

export const hasUnsaved = () => Object.values(CHARACTERS.dirty).some(Boolean)
  || Object.values(CHARACTERS.save).some(state => state === 'uncertain' || state === 'saving')

async function readAll(input: Record<string, unknown> = {}): Promise<Character[]> {
  const out: Character[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<Character>>('character.list', { limit: 50, offset, ...input })
    out.push(...page.items)
    if (page.items.length < 50) return out
  }
}

/** 分页读全。projectId 提供时先读该作品角色，再读个人角色并去重。 */
export async function loadCharacters(projectId?: string, force = false) {
  if (!force && (CHARACTERS.state === 'loading' || CHARACTERS.state === 'ready')) return
  const mine = ++listSeq
  CHARACTERS.state = 'loading'
  CHARACTERS.error = ''
  try {
    let all: Character[]
    if (projectId) {
      const scoped = await readAll({ projectId })
      const personal = (await readAll()).filter(c => !c.projectId)
      all = dedupe([...scoped, ...personal])
    } else {
      all = await readAll()
    }
    if (mine !== listSeq) return
    CHARACTERS.list = all
    CHARACTERS.state = 'ready'
  } catch (error) {
    if (mine !== listSeq) return
    CHARACTERS.state = 'error'
    CHARACTERS.error = describe(error)
    throw error
  }
}

function dedupe(items: Character[]): Character[] {
  const seen = new Set<string>()
  return items.filter(c => {
    if (seen.has(c.characterId)) return false
    seen.add(c.characterId)
    return true
  })
}

export async function loadCharacter(characterId: string, revision?: number) {
  const mine = ++detailSeq
  CHARACTERS.detailState = 'loading'
  CHARACTERS.detailError = ''
  // 打开另一个角色或历史快照时复位编辑状态，避免上一次的编辑残留挡住按钮
  if (CHARACTERS.editing !== null && CHARACTERS.editing !== characterId) CHARACTERS.editing = null
  try {
    const input: Record<string, unknown> = { characterId }
    if (revision !== undefined) input.revision = revision
    const fresh = await invoke<Character>('character.read', input)
    if (mine !== detailSeq) return CHARACTERS.current
    // 旧读取不得覆盖作者正在编辑的当前版本；只更新列表元数据
    if (CHARACTERS.editing === characterId && CHARACTERS.current?.characterId === characterId && revision === undefined) {
      const i = CHARACTERS.list.findIndex(c => c.characterId === characterId)
      if (i >= 0) {
        const { characterId: id, name, href, projectId } = fresh
        Object.assign(CHARACTERS.list[i]!, { characterId: id, name, href, projectId })
      }
      CHARACTERS.detailState = 'ready'
      return CHARACTERS.current
    }
    CHARACTERS.current = fresh
    CHARACTERS.detailState = 'ready'
    return fresh
  } catch (error) {
    if (mine !== detailSeq) return CHARACTERS.current
    CHARACTERS.detailState = 'error'
    CHARACTERS.detailError = describe(error)
    throw error
  }
}

export function beginEdit(characterId: string | 'new') {
  CHARACTERS.editing = characterId
}

export function cancelEdit(key?: string) {
  CHARACTERS.editing = null
  // 只有明确的取消动作才传 key：取消表示作者丢弃当前草稿；切换条目不传 key，不能静默清掉旧草稿的未保存保护
  if (key) discardDraft(key)
}

/** 草稿写 store：切换条目、换页、刷新前都还能找到 */
export function saveDraft(key: string, draft: { name: string, persona: string, entries: CharacterEntry[] }) {
  CHARACTERS.drafts[key] = draft
}
export function draftOf(key: string) {
  return CHARACTERS.drafts[key]
}
/** 明确放弃草稿（取消、改用最新版本）：真实草稿与未保存标记一起清 */
export function discardDraft(key: string) {
  delete CHARACTERS.drafts[key]
  CHARACTERS.dirty[key] = false
}

export function markDirty(key: string) {
  CHARACTERS.dirty[key] = true
  if (CHARACTERS.save[key] === 'error' || CHARACTERS.save[key] === 'uncertain') CHARACTERS.save[key] = undefined
}

/** 结果不明的写请求：同输入沿用 stepId；输入变化先查回执，再基于真实结果提交。 */
const unresolved = new Map<string, { operationId: string, stepId: string, input: string }>()

/** 启动恢复（P1-6）：上次会话没确认的写请求装回运行态；落地的补进列表，没落地的下次保存沿用原 stepId 安全重发。
 *  对账本身失败（网络没回来）保留日志并全部装回，本次会话继续按未确认处理。 */
let restoringWrites: Promise<void> | undefined

export function restorePendingWrites() {
  restoringWrites = (async () => {
    const retained = await reconcileDomain('character', (key, result) => {
      if (!result || typeof result !== 'object' || typeof (result as Character).revision !== 'number') return
      const saved = result as Character
      applySaved(key, saved)
      if (key === 'new') moveCreatedDraft(saved.characterId)
    })
    for (const [key, entry] of retained) unresolved.set(key, entry)
  })()
  return restoringWrites
}

function moveCreatedDraft(id: string) {
  const draft = CHARACTERS.drafts.new
  if (draft) {
    CHARACTERS.drafts[id] = draft
    CHARACTERS.dirty[id] = CHARACTERS.dirty.new ?? false
    if (CHARACTERS.editing === 'new' || CHARACTERS.dirty[id]) CHARACTERS.editing = id
  }
  delete CHARACTERS.drafts.new
  delete CHARACTERS.dirty.new
  delete CHARACTERS.save.new
  delete CHARACTERS.conflict.new
  replaceCreatedRoute('characters', id)
}

/** 离页弹窗选「丢弃草稿」：明确丢弃这个领域的全部草稿与未保存标记，不动未确认写请求（结果仍需对账） */
export function discardAllDrafts() {
  for (const key of Object.keys(CHARACTERS.drafts)) delete CHARACTERS.drafts[key]
  for (const key of Object.keys(CHARACTERS.dirty)) CHARACTERS.dirty[key] = false
  for (const key of Object.keys(CHARACTERS.save)) CHARACTERS.save[key] = undefined
  for (const key of Object.keys(CHARACTERS.conflict)) CHARACTERS.conflict[key] = undefined
  CHARACTERS.editing = null
}

/** 每次 unresolved 变化都写共享日志：刷新后启动恢复才能找回这笔未确认写请求 */
function persistUnresolved() {
  const log = new Map(Object.entries(pendingWritesLoad()))
  for (const key of [...log.keys()]) if (key.startsWith('character:')) log.delete(key)
  for (const [key, entry] of unresolved) log.set(`character:${key}`, entry)
  pendingWritesSave(log)
}

/** 保存创建或修订。无变化时不提交；409 保留草稿并读取最新版本。 */
export async function saveCharacter(
  key: string,
  input: { name?: string, description?: string, persona?: string, projectId?: string, entries?: CharacterEntry[] },
  expectedRevision?: number,
): Promise<Character | null> {
  await restoringWrites
  if (key === 'new' && location.pathname !== '/characters/new') return null
  if (CHARACTERS.save[key] === 'conflict' || CHARACTERS.save[key] === 'saving') return null
  CHARACTERS.save[key] = 'saving'
  let recoveredId: string | undefined
  try {
    let operationId = key === 'new' ? 'character.create' : 'character.revise'
    let reqInput: Record<string, unknown> = key === 'new' ? { ...input } : { characterId: key, expectedRevision, ...input }
    let stepId = newStep()
    const pending = unresolved.get(key)
    if (pending && pending.operationId === operationId && pending.input === JSON.stringify(reqInput)) {
      stepId = pending.stepId
    } else if (pending) {
      let landed = await receipt<Character>(pending.operationId, pending.stepId)
      if (!landed && key === 'new' && pending.operationId === 'character.create') {
        landed = await invoke<Character>(pending.operationId, JSON.parse(pending.input), { stepId: pending.stepId, write: true })
      }
      unresolved.delete(key)
      persistUnresolved()
      if (landed) {
        if (key === 'new') recoveredId = landed.characterId
        applySaved(key, landed)
        if (key === 'new' || CHARACTERS.current?.characterId === landed.characterId) CHARACTERS.current = landed
        if (key === 'new') {
          operationId = 'character.revise'
          const { projectId: _projectId, ...revisionInput } = input
          reqInput = { characterId: landed.characterId, expectedRevision: landed.revision, ...revisionInput }
        } else {
          reqInput = { ...reqInput, expectedRevision: landed.revision }
        }
      }
    }
    unresolved.set(key, { operationId, stepId, input: JSON.stringify(reqInput) })
    persistUnresolved()
    const result = await invoke<Character>(operationId, reqInput, { stepId, write: true })
    applySaved(key, result)
    unresolved.delete(key)
    persistUnresolved()
    CHARACTERS.dirty[key] = false
    // 已发出的内容进了服务器：对应的本地草稿快照清掉（保存期间的新输入由组件重新存成新草稿）
    delete CHARACTERS.drafts[key]
    CHARACTERS.save[key] = undefined
    // 若作者在请求途中继续输入，组件会立即恢复编辑并保留新草稿
    CHARACTERS.editing = null
    if (key === 'new' || CHARACTERS.current?.characterId === result.characterId) CHARACTERS.current = result
    return result
  } catch (error) {
    if (recoveredId) {
      const pending = unresolved.get(key)
      unresolved.delete(key)
      if (pending) unresolved.set(recoveredId, pending)
      persistUnresolved()
      const handling = onSaveError(recoveredId, error)
      moveCreatedDraft(recoveredId)
      await handling
    } else await onSaveError(key, error)
    return null
  }
}

function applySaved(key: string, result: Character) {
  if (!result || typeof result.revision !== 'number') throw new ApiError('network', 0, 'truncated', '网络没有响应')
  if (key === 'new') {
    CHARACTERS.list = dedupe([result, ...CHARACTERS.list])
  } else {
    const i = CHARACTERS.list.findIndex(c => c.characterId === key)
    if (i >= 0) CHARACTERS.list.splice(i, 1, result)
  }
}

async function onSaveError(key: string, error: unknown): Promise<boolean> {
  if (error instanceof ApiError && error.kind === 'conflict' && error.code !== 'operation_step_conflict') {
    unresolved.delete(key)
    persistUnresolved()
    CHARACTERS.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    // 保留 unresolved 和草稿；下一次保存按输入是否变化决定原样重发或先查回执
    CHARACTERS.save[key] = 'uncertain'
    return false
  }
  unresolved.delete(key)
  persistUnresolved()
  CHARACTERS.save[key] = 'error'
  toast.error('没有保存', { description: describe(error) })
  return false
}

export async function loadConflict(characterId: string) {
  try {
    const latest = await invoke<Character>('character.read', { characterId })
    CHARACTERS.conflict[characterId] = { revision: latest.revision, name: latest.name, description: latest.description, persona: latest.persona, entries: latest.entries }
  } catch {
    CHARACTERS.conflict[characterId] = undefined
    setTimeout(() => { if (CHARACTERS.save[characterId] === 'conflict' && !CHARACTERS.conflict[characterId]) void loadConflict(characterId) }, 5000)
  }
}

export function keepMine(characterId: string) {
  const c = CHARACTERS.conflict[characterId]
  if (!c) return
  // 本地草稿不动，只把下一次提交的 expectedRevision 推到已读到的最新版本
  const listed = CHARACTERS.list.find(x => x.characterId === characterId)
  if (listed) listed.revision = c.revision
  if (CHARACTERS.current?.characterId === characterId) CHARACTERS.current.revision = c.revision
  CHARACTERS.conflict[characterId] = undefined
  CHARACTERS.save[characterId] = undefined
}
export function takeTheirs(characterId: string) {
  const c = CHARACTERS.conflict[characterId]
  if (!c) return
  const cur = CHARACTERS.list.find(x => x.characterId === characterId)
  if (cur) Object.assign(cur, { revision: c.revision, name: c.name, description: c.description, persona: c.persona, entries: c.entries })
  if (CHARACTERS.current?.characterId === characterId) Object.assign(CHARACTERS.current, { revision: c.revision, name: c.name, description: c.description, persona: c.persona, entries: c.entries })
  CHARACTERS.conflict[characterId] = undefined
  CHARACTERS.save[characterId] = undefined
  // 明确改用最新版本：连真实草稿一起丢弃
  discardDraft(characterId)
}

export function displayName(c: Character | null | undefined): string {
  return c?.authorName ?? c?.name ?? '未命名角色'
}
