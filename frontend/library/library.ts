// 资料库：最近写过、日记、各作品的章、全书浏览入口、任务与设置。
import { computed, reactive } from 'vue'
import { invoke } from '../api/invoke'
import type { ChapterSummary, List, ProjectSummary } from '../api/types'

export type LibIcon = 'clock' | 'diary' | 'people' | 'grid' | 'img' | 'tasks' | 'gear'
export interface LibItem {
  id: string
  label: string
  icon?: LibIcon
  /** 章：缩进显示，属于某个作品 */
  chapter?: { chapterId: string, projectId: string }
  /** 尚未重建的页面：列表栏显示占位说明 */
  page?: string
  path: string
  n?: string
}
export interface LibSection { cap?: string, items: LibItem[] }

export const LIBRARY = reactive({
  state: 'loading' as 'loading' | 'ready' | 'error',
  projects: [] as ProjectSummary[],
  chapters: {} as Record<string, ChapterSummary[]>,
})

const TOP: LibItem[] = [
  { id: 'recent', label: '最近写过', icon: 'clock', path: '/' },
  { id: 'diary', label: '日记', icon: 'diary', path: '/diaries' },
]
const BROWSE: LibItem[] = [
  { id: 'g-chars', label: '角色与资料', icon: 'people', page: '角色与资料', path: '/characters' },
  { id: 'g-res', label: '研究', icon: 'grid', page: '研究', path: '/research' },
  { id: 'g-media', label: '插画与媒体', icon: 'img', page: '插画与媒体', path: '/media' },
]
export const FOOT: LibItem[] = [
  { id: 'tasks', label: '任务', icon: 'tasks', page: '任务', path: '/jobs' },
  { id: 'settings', label: '设置', icon: 'gear', page: '设置', path: '/settings' },
]

export const chapterLib = (chapterId: string) => `ch:${chapterId}`

export const sections = computed<LibSection[]>(() => {
  const works = LIBRARY.projects.map(p => ({
    cap: LIBRARY.projects.length > 1 ? p.title : '章节',
    items: (LIBRARY.chapters[p.projectId] ?? []).map(c => ({
      id: chapterLib(c.chapterId), label: c.title, chapter: { chapterId: c.chapterId, projectId: p.projectId },
      path: `/chapters/${encodeURIComponent(c.chapterId)}`, n: c.sceneCount ? `${c.sceneCount} 幕` : undefined,
    })),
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
    const { items } = await invoke<List<ProjectSummary>>('project.list', { limit: 50 })
    const chapters = await Promise.all(items.map(p => invoke<List<ChapterSummary>>('chapter.list', { projectId: p.projectId, limit: 50 })))
    LIBRARY.projects = items
    LIBRARY.chapters = Object.fromEntries(items.map((p, i) => [p.projectId, chapters[i]!.items]))
    LIBRARY.state = 'ready'
  } catch (error) {
    LIBRARY.state = 'error'
    throw error
  }
}

/** 地址 → 资料库条目。稿件和场景的深链接由 store 读取后再定位 */
export function libForPath(path: string): string | { draftId: string } | { sceneId: string } {
  const [head, id] = path.split('/').filter(Boolean).map(decodeURIComponent)
  if (!head) return 'recent'
  if (head === 'diaries') return 'diary'
  if (head === 'chapters' && id) return chapterLib(id)
  if (head === 'drafts' && id) return { draftId: id }
  if (head === 'scenes' && id) return { sceneId: id }
  if (head === 'characters') return 'g-chars'
  if (['sources', 'judgments', 'research'].includes(head)) return 'g-res'
  if (['media', 'compositions'].includes(head)) return 'g-media'
  if (['jobs', 'tasks', 'generations', 'generation-batches'].includes(head)) return 'tasks'
  if (head === 'settings') return 'settings'
  return 'recent'
}
