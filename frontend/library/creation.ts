import { reactive } from 'vue'
import { describe, loggedPending, UncertainError } from '../api/invoke'
import { createChapter, createProject, LIBRARY } from './library'
import { parsePath, workbenchHref } from '../router'

type CreationKind = 'project' | 'chapter'
export const CREATION = reactive({
  open: false, kind: 'project' as CreationKind, title: '', projectId: '', busy: false, error: '', uncertain: false,
})
let trigger: HTMLElement | null = null
let destination = ''
let fromWorkbench = false

export function openCreation(kind: CreationKind, projectId = '', origin = document.activeElement as HTMLElement | null) {
  if (CREATION.busy) return
  const pending = loggedPending(`library:${kind}.create`)
  const input = pending?.input as { title?: string, projectId?: string } | undefined
  trigger = origin
  destination = ''
  fromWorkbench = parsePath(location.pathname).head === 'projects'
  Object.assign(CREATION, {
    open: true, kind, title: input?.title ?? '',
    projectId: input?.projectId ?? (LIBRARY.projects.some(p => p.projectId === projectId) ? projectId : LIBRARY.projects[0]?.projectId ?? ''),
    error: pending ? '上次创建结果未确认，请重试以核对结果。' : '', uncertain: !!pending,
  })
}

export function closeCreation() { CREATION.open = false }
export function takeCreationTarget() {
  const target = { path: destination, trigger }
  destination = ''; trigger = null
  return target
}

export async function submitCreation() {
  if (CREATION.busy) return
  const title = CREATION.title.trim()
  if (!title || title.length > 300) { CREATION.error = '请输入标题，最多 300 个字符。'; return }
  if (CREATION.kind === 'chapter' && !CREATION.projectId) { CREATION.error = '请选择所属作品。'; return }
  CREATION.busy = true; CREATION.error = ''
  try {
    let path: string
    if (CREATION.kind === 'project') path = workbenchHref((await createProject(title)).projectId)
    else {
      const chapter = await createChapter(CREATION.projectId, title)
      path = fromWorkbench ? workbenchHref(chapter.projectId, 'story') : `/chapters/${encodeURIComponent(chapter.chapterId)}`
    }
    // Esc 可以关闭在途表单；迟到结果只刷新资料库，不拉走已经离开的作者。
    if (CREATION.open) { destination = path; closeCreation() }
  } catch (error) {
    CREATION.uncertain = error instanceof UncertainError
    CREATION.error = CREATION.uncertain ? '创建结果未确认，请重试以核对结果。' : describe(error)
  } finally { CREATION.busy = false }
}
