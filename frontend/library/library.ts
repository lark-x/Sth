// 资料库：作品、章列表与新建作品/章操作。
import { reactive } from 'vue'
import type { ChapterSummary, ProjectSummary } from '../api/types'
import { loggedPending, onceLogged } from '../api/invoke'
import { all } from '../api/paginate'
import { readSnapshot, writeSnapshot } from '../lib/local-cache'

export const LIBRARY = reactive({
  state: 'loading' as 'loading' | 'ready' | 'error',
  projects: [] as ProjectSummary[],
  chapters: {} as Record<string, ChapterSummary[]>,
})

export const projectTitle = (projectId?: string) => LIBRARY.projects.find(p => p.projectId === projectId)?.title

export async function loadLibrary() {
  LIBRARY.state = 'loading'
  if (LIBRARY.projects.length === 0) {
    void readSnapshot<{ projects: ProjectSummary[]; chapters: Record<string, ChapterSummary[]> }>('project:list').then(snapshot => {
      if (!snapshot?.projects?.length || LIBRARY.projects.length > 0) return
      LIBRARY.projects = snapshot.projects
      LIBRARY.chapters = snapshot.chapters ?? {}
      LIBRARY.state = 'ready'
    })
  }
  try {
    const items = await all<ProjectSummary>('project.list', {})
    const chapters = await Promise.all(items.map(p => all<ChapterSummary>('chapter.list', { projectId: p.projectId })))
    LIBRARY.projects = items
    LIBRARY.chapters = Object.fromEntries(items.map((p, i) => [p.projectId, chapters[i]!]))
    LIBRARY.state = 'ready'
    void writeSnapshot('project:list', { projects: items, chapters: LIBRARY.chapters })
  } catch (error) {
    if (LIBRARY.projects.length === 0) LIBRARY.state = 'error'
    throw error
  }
}

/** 新动作由 onceLogged 分配 fresh stepId 并调用 invoke({ write: true })；
 *  结果不明时保留原输入，重试先查回执，避免重复创建。 */
export async function createProject(title: string): Promise<ProjectSummary> {
  const key = 'library:project.create'
  const pending = loggedPending(key)
  const { result } = await onceLogged<ProjectSummary>(key, pending, 'project.create', pending?.input ?? { title })
  if (!LIBRARY.projects.some(p => p.projectId === result.projectId)) LIBRARY.projects.push(result)
  // 创建已成功，列表读取失败不能变成“创建失败”而诱发重复提交；列表保留重试入口。
  await loadLibrary().catch(() => {})
  return result
}

export async function createChapter(projectId: string, title: string): Promise<ChapterSummary> {
  const key = 'library:chapter.create'
  const pending = loggedPending(key)
  const { result } = await onceLogged<ChapterSummary>(key, pending, 'chapter.create', pending?.input ?? { projectId, title })
  const chapters = LIBRARY.chapters[result.projectId] ??= []
  if (!chapters.some(c => c.chapterId === result.chapterId)) chapters.push(result)
  await loadLibrary().catch(() => {})
  return result
}
