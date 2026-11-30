// 角色领域状态与动作。不放进 writing/docs 的 DOCS，避免污染稿件保存与采用。
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ApiError, describe, invoke, newStep } from '../api/invoke'
import type { Character, CharacterEntry, List } from './types'

export const CHARACTERS = reactive({
  list: [] as Character[],
  state: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '' as string,
  current: null as Character | null,
  detailState: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  detailError: '' as string,
  /** 正在编辑的角色 key。创建时用 'new' */
  editing: null as string | null,
  dirty: {} as Record<string, boolean>,
  save: {} as Record<string, 'saving' | 'conflict' | 'uncertain' | 'error' | undefined>,
  conflict: {} as Record<string, { revision: number, name: string, description?: string, persona?: string, entries: CharacterEntry[] } | undefined>,
})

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
    CHARACTERS.list = all
    CHARACTERS.state = 'ready'
  } catch (error) {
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
  CHARACTERS.detailState = 'loading'
  CHARACTERS.detailError = ''
  // 打开另一个角色或历史快照时复位编辑状态，避免上一次的编辑残留挡住按钮
  if (CHARACTERS.editing !== null && CHARACTERS.editing !== characterId) CHARACTERS.editing = null
  try {
    const input: Record<string, unknown> = { characterId }
    if (revision !== undefined) input.revision = revision
    CHARACTERS.current = await invoke<Character>('character.read', input)
    CHARACTERS.detailState = 'ready'
    return CHARACTERS.current
  } catch (error) {
    CHARACTERS.detailState = 'error'
    CHARACTERS.detailError = describe(error)
    throw error
  }
}

export function beginEdit(characterId: string | 'new') {
  CHARACTERS.editing = characterId
}

export function cancelEdit() {
  CHARACTERS.editing = null
}

export function markDirty(key: string) {
  CHARACTERS.dirty[key] = true
  if (CHARACTERS.save[key] === 'error' || CHARACTERS.save[key] === 'uncertain') CHARACTERS.save[key] = undefined
}

/** 保存创建或修订。无变化时不提交；409 保留草稿并读取最新版本。 */
export async function saveCharacter(
  key: string,
  input: { name?: string, description?: string, persona?: string, projectId?: string, entries?: CharacterEntry[] },
  expectedRevision?: number,
): Promise<Character | null> {
  if (CHARACTERS.save[key] === 'conflict') return null
  const stepId = newStep()
  CHARACTERS.save[key] = 'saving'
  try {
    let result: Character
    if (key === 'new') {
      result = await invoke<Character>('character.create', input, { stepId, write: true })
    } else {
      result = await invoke<Character>('character.revise', { characterId: key, expectedRevision, ...input }, { stepId, write: true })
    }
    applySaved(key, result)
    CHARACTERS.dirty[key] = false
    CHARACTERS.save[key] = undefined
    // 保存成功后回到只读视图；新建与已有角色一致
    CHARACTERS.editing = null
    if (CHARACTERS.current?.characterId === result.characterId) CHARACTERS.current = result
    return result
  } catch (error) {
    await onSaveError(key, error)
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
    CHARACTERS.save[key] = 'conflict'
    await loadConflict(key)
    return false
  }
  if (error instanceof ApiError && error.kind === 'network') {
    CHARACTERS.save[key] = 'uncertain'
    // 结果不明时不自动重发；由作者再次触发保存。这里只清状态，避免一直卡住。
    setTimeout(() => { if (CHARACTERS.save[key] === 'uncertain') CHARACTERS.save[key] = undefined }, 5000)
    return false
  }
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
  CHARACTERS.dirty[characterId] = false
}

export function displayName(c: Character | null | undefined): string {
  return c?.authorName ?? c?.name ?? '未命名角色'
}
