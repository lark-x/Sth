// 共享的按需路由/步骤视图加载器与悬停意图预取（静态 chunk + 只读查询预热）。
import { getProjectInventory, getWorkspaceToday } from '../api/query-cache'
import { AUTH } from '../auth/store'
import { prefetchView } from './lazy'

export const routeLoaders = {
  libraryGallery: () => import('../layouts/GalleryWorkspace.vue'),
  books: () => import('../layouts/BooksPage.vue'),
  more: () => import('../layouts/MorePage.vue'),
  today: () => import('../today/TodayPage.vue'),
  records: () => import('../records/RecordsPage.vue'),
  research: () => import('../research/ResearchPage.vue'),
  tasks: () => import('../tasks/TaskPage.vue'),
  settings: () => import('../settings/SettingsPage.vue'),
  legacy: () => import('../components/LegacyRedirectPage.vue'),
  notFound: () => import('../components/NotFoundPage.vue'),
  createDialog: () => import('../library/CreateDialog.vue'),
  searchDialog: () => import('../components/GlobalSearchDialog.vue'),
  world: () => import('../workbench/WorldStep.vue'),
  cast: () => import('../workbench/CastStep.vue'),
  story: () => import('../workbench/StoryStep.vue'),
  canon: () => import('../projects/CanonTab.vue'),
  gallery: () => import('../workbench/GalleryStep.vue'),
  export: () => import('../workbench/ExportStep.vue'),
} as const

export type PrefetchTarget = 'today' | 'books' | 'records' | 'tasks' | 'settings' | 'libraryGallery' | 'world' | 'cast' | 'story' | 'canon' | 'gallery' | 'export'

export function prefetchRoute(target: PrefetchTarget, projectId?: string): void {
  prefetchView(routeLoaders[target])
  if (!AUTH.authenticated) return
  if (target === 'today') {
    void getWorkspaceToday().catch(() => {})
  } else if (projectId && (target === 'world' || target === 'cast' || target === 'story' || target === 'canon' || target === 'gallery' || target === 'export')) {
    void getProjectInventory(projectId).catch(() => {})
  }
}
