<script setup lang="ts">
// 按指定路由对象渲染页面内容，供 App.vue 常规切换与跨路由移动端返回栈共用。
import { lazyView } from './lazy'
import { routeLoaders } from './prefetch'
import type { MatchedRoute } from '../router'

const BooksPage = lazyView(routeLoaders.books)
const GalleryWorkspace = lazyView(routeLoaders.libraryGallery)
const MorePage = lazyView(routeLoaders.more)
const TodayPage = lazyView(routeLoaders.today)
const RecordsPage = lazyView(routeLoaders.records)
const ResearchPage = lazyView(routeLoaders.research)
const TaskPage = lazyView(routeLoaders.tasks)
const SettingsPage = lazyView(routeLoaders.settings)
const LegacyRedirectPage = lazyView(routeLoaders.legacy)
const NotFoundPage = lazyView(routeLoaders.notFound)
const WorkbenchShell = lazyView(() => import('../workbench/WorkbenchShell.vue'))

defineProps<{
  route?: MatchedRoute | null
  activeConnections?: number
}>()

const immersive = defineModel<boolean>('immersive', { default: false })
const emit = defineEmits<{
  openAiConnect: []
  createProject: []
}>()
</script>

<template>
  <template v-if="route">
  <WorkbenchShell
    v-if="route.layout === 'workbench' && route.name === 'projects'"
    :key="`project-${route.id}`"
    v-model:immersive="immersive"
    :project-id="route.id"
    :initial-step="route.step"
  />
  <TodayPage
    v-else-if="route.name === 'today'"
    key="today"
    class="min-h-0 flex-1"
    :active-connections="activeConnections"
    @open-ai-connect="emit('openAiConnect')"
    @create-project="emit('createProject')"
  />
  <BooksPage v-else-if="route.name === 'books'" key="books" />
  <GalleryWorkspace v-else-if="route.name === 'gallery'" key="gallery" />
  <MorePage v-else-if="route.name === 'more'" key="more" @connect="emit('openAiConnect')" />
  <RecordsPage v-else-if="route.name === 'records'" key="records" :id="route.id" :revision="route.revision" :annotation="route.annotation" />
  <ResearchPage v-else-if="route.name === 'research'" key="research" :path="route.path" :view="route.view" :id="route.id" />
  <div v-else-if="route.name === 'tasks'" key="tasks" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg md:bg-paper">
    <TaskPage :path="route.path" :kind="route.kind" :href="route.href" />
  </div>
  <div v-else-if="route.name === 'settings'" key="settings" class="flex min-h-0 flex-1 flex-col overflow-hidden bg-grouped-bg md:bg-paper">
    <SettingsPage :path="route.path" :project-id="route.projectId" />
  </div>
  <LegacyRedirectPage
    v-else-if="route.name === 'legacy-resource'"
    :key="`legacy-${route.kind}-${route.id}`"
    :kind="route.kind"
    :id="route.id"
    :revision="route.revision"
  />
  <NotFoundPage v-else key="not-found" :display-path="route.name === 'not-found' ? route.displayPath : ''" />
  </template>
</template>
