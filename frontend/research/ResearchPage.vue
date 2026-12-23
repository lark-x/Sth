<script setup lang="ts">
import { computed } from 'vue'
import { AtelierSegmented } from '@/components/atelier'
import { useRouter } from '../navigation/context'
import { clearSearchContext } from './context'
import FindPage from './pages/FindPage.vue'
import QuestionDetailPage from './pages/QuestionDetailPage.vue'
import QuestionsPage from './pages/QuestionsPage.vue'
import StoriesPage from './pages/StoriesPage.vue'
import StoryDetailPage from './pages/StoryDetailPage.vue'
import { clearFindReturn, resetFindState } from './pages/useFind'

type ResearchTab = 'find' | 'stories' | 'questions'

const props = defineProps<{
  path: string
  view: 'find' | 'stories' | 'story' | 'questions' | 'question'
  id?: string
}>()

const { navigate } = useRouter()

const navOptions: Array<{ value: ResearchTab; label: string }> = [
  { value: 'find', label: '查故事' },
  { value: 'stories', label: '故事库' },
  { value: 'questions', label: '我的问题' },
]

const activeTab = computed<ResearchTab>(() => {
  if (props.view === 'story') return 'stories'
  if (props.view === 'question') return 'questions'
  return props.view
})

function onTabChange(tab: ResearchTab): void {
  if (tab === 'find') {
    resetFindState()
    clearSearchContext()
  } else {
    clearFindReturn()
  }
  const target = `/research/${tab}`
  if (props.path !== target) navigate(target, { transition: 'lateral', replace: !props.id })
}
</script>

<template>
  <main class="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
    <div :class="{ 'max-md:hidden': props.id }" class="flex-none border-b border-line bg-paper px-4 py-2 sm:px-6 lg:px-10">
      <div class="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div class="hidden min-w-0 md:block">
          <p class="text-cap font-semibold uppercase tracking-[0.16em] text-accent-brand">STORY RESEARCH</p>
          <p class="text-meta text-ink-3">故事与典故</p>
        </div>
        <div class="w-full sm:max-w-md">
          <AtelierSegmented
            :model-value="activeTab"
            :options="navOptions"
            aria-label="故事与典故导航"
            full-width
            @update:model-value="onTabChange"
          />
        </div>
      </div>
    </div>

    <FindPage v-if="props.view === 'find'" />
    <StoriesPage v-else-if="props.view === 'stories'" />
    <StoryDetailPage
      v-else-if="props.view === 'story' && props.id"
      :key="props.id"
      :story-id="props.id"
    />
    <QuestionsPage v-else-if="props.view === 'questions'" />
    <QuestionDetailPage
      v-else-if="props.view === 'question' && props.id"
      :key="props.id"
      :question-id="props.id"
    />
    <div v-else class="flex min-h-0 flex-1 items-center justify-center p-6 text-ui text-ink-3">
      找不到这项内容。
    </div>
  </main>
</template>
