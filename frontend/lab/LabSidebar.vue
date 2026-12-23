<script setup lang="ts">
import type { Component } from 'vue'
import { useRouter } from '../navigation/context'
import { ChevronLeftIcon as ChevronLeft, BookOpenIcon as BookOpen, CodeBracketIcon as Braces, EyeIcon as Eye, BeakerIcon as FlaskConical, ClockIcon as History, PlusIcon as Plus, ScaleIcon as Scale, SparklesIcon as Sparkles } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { useLabStore, type LabSection } from './lab-store'

const { back } = useRouter()
const store = useLabStore()
const { bootstrap, state } = store

const sections: Array<{ id: LabSection; label: string; icon: Component }> = [
  { id: 'prompt', label: '提示词库', icon: BookOpen },
  { id: 'skill', label: 'Skill 管理', icon: Braces },
  { id: 'cases', label: '测试案例', icon: FlaskConical },
  { id: 'trial', label: '对比试跑', icon: Scale },
  { id: 'optimize', label: '自动优化', icon: Sparkles },
  { id: 'reviews', label: '盲评记录', icon: Eye },
  { id: 'reports', label: '历史报告', icon: History },
]

async function choosePrompt(promptId: string) {
  store.openSection('prompt')
  try { await store.selectPrompt(promptId) } catch (error) {
    state.error = error instanceof Error ? error.message : '读取提示词失败'
  }
}

async function chooseSkill(skillId: string) {
  store.openSection('skill')
  try { await store.selectSkill(skillId) } catch (error) {
    state.error = error instanceof Error ? error.message : '读取 Skill 失败'
  }
}
</script>

<template>
  <aside class="flex w-60 shrink-0 flex-col border-r border-line bg-side" aria-label="AI 实验室导航">
    <div class="border-b border-line px-5 py-5">
      <Button size="sm" variant="ghost" class="-ml-3" @click="back('/settings')"><ChevronLeft class="size-4" />返回设置</Button>
      <h1 class="mt-1 text-head font-semibold text-ink">AI 实验室</h1>
      <p class="mt-1 text-meta text-ink-3">测试与日常作品隔离</p>
    </div>

    <nav class="space-y-1 p-3" aria-label="实验室模块">
      <Button
        v-for="item in sections"
        :key="item.id"
        type="button"
        :variant="state.section === item.id ? 'secondary' : 'ghost'"
        class="h-9 w-full justify-start gap-2 rounded-lg px-3 text-ui"
        :aria-current="state.section === item.id ? 'page' : undefined"
        @click="store.openSection(item.id)"
      >
        <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />
        {{ item.label }}
      </Button>
    </nav>

    <div v-if="state.section === 'prompt'" class="min-h-0 flex-1 overflow-auto border-t border-line p-3">
      <div class="mb-2 flex items-center justify-between px-1">
        <span class="text-cap font-semibold tracking-wide text-ink-3">已存提示词</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="新建提示词" @click="store.newPrompt">
          <Plus class="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p v-if="!bootstrap.prompts.length" class="px-2 py-3 text-meta text-ink-3">还没有提示词。</p>
      <div v-else class="space-y-1">
        <button
          v-for="item in bootstrap.prompts"
          :key="item.promptId"
          type="button"
          class="w-full rounded-lg px-3 py-2 text-left outline-none transition-colors hover:bg-paper focus-visible:ring-2 focus-visible:ring-ring/30"
          :class="state.selectedPromptId === item.promptId ? 'bg-paper text-ink shadow-xs' : 'text-ink-2'"
          @click="choosePrompt(item.promptId)"
        >
          <span class="block truncate text-ui font-medium">{{ item.title }}</span>
          <span class="mt-0.5 block text-meta text-ink-3">启用第 {{ item.activeVersion }} 版</span>
        </button>
      </div>
    </div>

    <div v-else-if="state.section === 'skill'" class="min-h-0 flex-1 overflow-auto border-t border-line p-3">
      <div class="mb-2 flex items-center justify-between px-1">
        <span class="text-cap font-semibold tracking-wide text-ink-3">自定义 Skill</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="新建 Skill" @click="store.newSkill">
          <Plus class="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p v-if="!bootstrap.skills.length" class="px-2 py-3 text-meta text-ink-3">还没有 Skill。</p>
      <div v-else class="space-y-1">
        <button
          v-for="item in bootstrap.skills"
          :key="item.skillId"
          type="button"
          class="w-full rounded-lg px-3 py-2 text-left outline-none transition-colors hover:bg-paper focus-visible:ring-2 focus-visible:ring-ring/30"
          :class="state.selectedSkillId === item.skillId ? 'bg-paper text-ink shadow-xs' : 'text-ink-2'"
          @click="chooseSkill(item.skillId)"
        >
          <span class="block truncate text-ui font-medium">{{ item.title }}</span>
          <span class="mt-0.5 block text-meta text-ink-3">{{ item.stepCount }} 步 · 启用第 {{ item.activeVersion }} 版</span>
        </button>
      </div>
    </div>

    <div class="border-t border-line p-4 text-meta text-ink-3">
      <p>实验室只写独立表。</p>
      <p class="mt-1">优化结果保持候选，直到你启用。</p>
    </div>
  </aside>
</template>
