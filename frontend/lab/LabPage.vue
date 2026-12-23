<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { ArrowPathIcon as LoaderCircle, XMarkIcon as X } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { useLabStore } from './lab-store'
import BlindReviewPanel from './BlindReviewPanel.vue'
import CasePanel from './CasePanel.vue'
import LabSidebar from './LabSidebar.vue'
import OptimizePanel from './OptimizePanel.vue'
import PromptEditor from './PromptEditor.vue'
import ReportPanel from './ReportPanel.vue'
import ReviewRail from './ReviewRail.vue'
import SkillEditor from './SkillEditor.vue'
import TrialPanel from './TrialPanel.vue'

const store = useLabStore()
const { state, activeJobs } = store

onMounted(async () => {
  await store.load()
  store.startPolling()
})

onUnmounted(() => store.stopPolling())
</script>

<template>
  <div data-ai-lab class="flex h-full min-h-0 w-full overflow-hidden bg-paper text-ink">
    <LabSidebar />

    <main class="relative flex min-w-0 flex-1 flex-col overflow-hidden">
      <div v-if="activeJobs.length" class="flex shrink-0 items-center gap-2 border-b border-line bg-side px-7 py-2 text-meta text-ink-2">
        <LoaderCircle class="size-3.5 animate-spin" aria-hidden="true" />
        {{ activeJobs.length }} 个实验室任务正在后台运行，页面会自动刷新结果。
      </div>
      <div v-if="state.error" role="alert" class="flex shrink-0 items-start justify-between gap-3 border-b border-line bg-side px-7 py-2.5 text-ui text-brand">
        <span>{{ state.error }}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭错误提示" @click="state.error = ''">
          <X class="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div v-if="state.notice" role="status" class="flex shrink-0 items-start justify-between gap-3 border-b border-line bg-side px-7 py-2.5 text-ui text-ink-2">
        <span>{{ state.notice }}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭提示" @click="state.notice = ''">
          <X class="size-4" aria-hidden="true" />
        </Button>
      </div>

      <div class="min-h-0 flex-1 overflow-auto">
        <div v-if="state.loading" class="flex h-full items-center justify-center gap-2 text-ui text-ink-3">
          <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />正在读取实验室…
        </div>
        <PromptEditor v-else-if="state.section === 'prompt'" />
        <SkillEditor v-else-if="state.section === 'skill'" />
        <CasePanel v-else-if="state.section === 'cases'" />
        <TrialPanel v-else-if="state.section === 'trial'" />
        <OptimizePanel v-else-if="state.section === 'optimize'" />
        <BlindReviewPanel v-else-if="state.section === 'reviews'" />
        <ReportPanel v-else />
      </div>
    </main>

    <ReviewRail />
  </div>
</template>
