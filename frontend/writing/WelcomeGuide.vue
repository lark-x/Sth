<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'
import { Button } from '@/components/ui/button'
import { invoke } from '../api/invoke'
import type { List, ProjectSummary, RecentItem } from '../api/types'
import { LIBRARY } from '../library/library'
import { S } from './store'

// Wave 2 can supply its already-loaded counts. Without counts, verify emptiness
// with transient reads; loading/error must never masquerade as an empty workspace.
const props = defineProps<{ projectCount?: number, recentCount?: number, showOnEmptyHome?: boolean }>()
const emit = defineEmits<{ createProject: [], createDiary: [] }>()
const uid = useId()
const observedProjects = ref<number>()
const observedRecent = ref<number>()
let mounted = true
onUnmounted(() => { mounted = false })
onMounted(async () => {
  if (props.projectCount !== undefined && props.recentCount !== undefined) return
  try {
    const [projects, recent] = await Promise.all([
      invoke<List<ProjectSummary>>('project.list', { limit: 1 }),
      invoke<List<RecentItem>>('manuscript.recent', { limit: 1 }),
    ])
    if (!mounted) return
    observedProjects.value = projects.items.length
    observedRecent.value = recent.items.length
  } catch { /* An unknown workspace is not an empty workspace. The parent owns retry UI. */ }
})
const projectCount = computed(() => props.projectCount ?? (LIBRARY.projects.length || observedProjects.value))
const recentCount = computed(() => props.recentCount ?? (S.recent.some(group => group.rows.length) || S.diaries.some(group => group.rows.length) ? 1 : observedRecent.value))
const visible = computed(() => recentCount.value === 0 && (projectCount.value === 0 || props.showOnEmptyHome === true))
</script>

<template>
  <section v-if="visible" class="mx-auto w-full max-w-[36em] bg-paper px-5 py-10 text-ink sm:px-8 sm:py-14" :aria-labelledby="`${uid}-heading`">
    <h1 :id="`${uid}-heading`" class="text-title font-semibold leading-snug">开始你的创作</h1>
    <p class="mt-4 text-body text-ink-2">先立下作品与世界设定，再写角色、场景，随时自检导出给游戏或助手共用。</p>
    <ol class="mt-9 divide-y divide-line">
      <li class="pb-7">
        <h2 class="text-head font-medium">创建第一个作品</h2>
        <p class="mt-2 text-ui leading-relaxed text-ink-2">给故事一个名字，让世界设定与每一章都有归处。也可以从今天的一篇日记开始。</p>
        <div class="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" class="bg-paper" @click="emit('createProject')">新建作品</Button>
          <Button type="button" variant="ghost" @click="emit('createDiary')">先记一篇随手日记</Button>
        </div>
      </li>
      <li class="py-7">
        <h2 class="text-head font-medium">设定视觉圣经、角色与地点</h2>
        <p class="mt-2 text-ui leading-relaxed text-ink-2">写下世界的样貌与角色的性格，也可以直接在网页上传参考图与语音，让设定更清楚。</p>
      </li>
      <li class="pt-7">
        <h2 class="text-head font-medium">建第一章，落笔并点“采用”</h2>
        <p class="mt-2 text-ui leading-relaxed text-ink-2">草稿随手改，只有已采用稿与已确认设定会进入导出包。</p>
      </li>
    </ol>
  </section>
</template>
