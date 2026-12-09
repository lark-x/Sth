// 资料库：最近写过、日记、各作品的章、全书浏览入口、任务与设置。
import { computed, reactive } from 'vue'
import type { ChapterSummary, ProjectSummary } from '../api/types'
import { loggedPending, onceLogged } from '../api/invoke'
import { all } from '../writing/docs'

export type LibIcon = 'clock' | 'diary' | 'people' | 'grid' | 'img' | 'tasks' | 'gear' | 'book' | 'entity'
export interface LibItem {
  id: string
  label: string
  icon?: LibIcon
  /** 章：缩进显示，属于某个作品 */
  chapter?: { chapterId: string, projectId: string }
  projectId?: string
  /** 尚未重建的页面：列表栏显示占位说明 */
  page?: string
  path: string
  n?: string
}
export interface LibSection { cap?: string, items: LibItem[], emptyProjectId?: string }

export const LIBRARY = reactive({
  state: 'loading' as 'loading' | 'ready' | 'error',
  projects: [] as ProjectSummary[],
  chapters: {} as Record<string, ChapterSummary[]>,
})

const TOP: LibItem[] = [
  { id: 'recent', label: '最近写过', icon: 'clock', path: '/recent' },
  { id: 'diary', label: '日记', icon: 'diary', path: '/diaries' },
]
const BROWSE: LibItem[] = [
  { id: 'g-chars', label: '角色', icon: 'people', path: '/characters' },
  { id: 'g-sources', label: '资料', icon: 'diary', path: '/sources' },
  { id: 'g-entities', label: '设定实体', icon: 'entity', path: '/entities' },
  { id: 'g-res', label: '研究', icon: 'grid', path: '/research' },
  { id: 'g-media', label: '插画与媒体', icon: 'img', path: '/media' },
]
export const CATALOG_LINKS = [
  { path: '/characters', label: '角色' },
  { path: '/sources', label: '资料' },
  { path: '/entities', label: '实体' },
] as const
export const FOOT: LibItem[] = [
  { id: 'tasks', label: '任务', icon: 'tasks', path: '/jobs' },
  { id: 'settings', label: '设置', icon: 'gear', path: '/settings' },
]

export const chapterLib = (chapterId: string) => `ch:${chapterId}`
export const projectLib = (projectId: string) => `project:${projectId}`

export const sections = computed<LibSection[]>(() => {
  const works: LibSection[] = LIBRARY.projects.map(p => ({
    cap: p.title,
    emptyProjectId: LIBRARY.chapters[p.projectId]?.length ? undefined : p.projectId,
    items: [{ id: projectLib(p.projectId), label: '作品总览', icon: 'book', projectId: p.projectId, path: `/projects/${encodeURIComponent(p.projectId)}` }, ...(LIBRARY.chapters[p.projectId] ?? []).map(c => ({
      id: chapterLib(c.chapterId), label: c.title, chapter: { chapterId: c.chapterId, projectId: p.projectId },
      path: `/chapters/${encodeURIComponent(c.chapterId)}`, n: c.sceneCount ? `${c.sceneCount} 幕` : undefined,
    }))],
  }))
  return [{ items: TOP }, ...works, { cap: '全书浏览', items: BROWSE }]
})
export const allItems = computed(() => [...sections.value.flatMap(s => s.items), ...FOOT])
export const libIds = computed(() => allItems.value.map(x => x.id))
export const libItem = (id: string) => allItems.value.find(x => x.id === id)
export const projectTitle = (projectId?: string) => LIBRARY.projects.find(p => p.projectId === projectId)?.title

export async function loadLibrary() {
  LIBRARY.state = 'loading'
  try {
    const items = await all<ProjectSummary>('project.list', {})
    const chapters = await Promise.all(items.map(p => all<ChapterSummary>('chapter.list', { projectId: p.projectId })))
    LIBRARY.projects = items
    LIBRARY.chapters = Object.fromEntries(items.map((p, i) => [p.projectId, chapters[i]!]))
    LIBRARY.state = 'ready'
  } catch (error) {
    LIBRARY.state = 'error'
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

/** 地址 → 资料库条目。后端产出 href 的全部路径头都在这里；未重建的页面由 App.vue 的 pending 页承接地址。
 *  段解码失败不抛 URIError：该段按空串处理（head 可能为空 → recent；id 为空的链接不反查领域条目）。 */
export function libForPath(path: string): string | { draftId: string } | { sceneId: string } {
  const segs = path.split('?')[0]!.split('/').filter(Boolean).map(seg => { try { return decodeURIComponent(seg) } catch { return '' } })
  const [head, id] = segs
  if (!head) return 'recent'
  if (head === 'diaries') return 'diary'
  if (head === 'chapters' && id) return chapterLib(id)
  if (head === 'projects' && id) return projectLib(id)
  if (head === 'drafts' && id) return { draftId: id }
  if (head === 'scenes' && id) return { sceneId: id }
  if (head === 'characters') return 'g-chars'
  if (head === 'sources') return 'g-sources'
  if (head === 'entities') return 'g-entities'
  if (['judgments', 'research'].includes(head)) return 'g-res'
  if (['media', 'compositions'].includes(head)) return 'g-media'
  if (['jobs', 'tasks', 'generations', 'generation-batches'].includes(head)) return 'tasks'
  // 尚未重建的链接页（IF、事件、讲述、生成定义、判断等）：资料库先落在最近写过，地址由 App.vue 的 pending 承接
  if (['branches', 'events', 'narratives', 'templates', 'writing-requirements', 'generation-plans'].includes(head)) return 'recent'
  if (head === 'settings') return 'settings'
  return 'recent'
}
