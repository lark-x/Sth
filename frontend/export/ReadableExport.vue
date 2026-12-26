<script setup lang="ts">
import { AtelierSegmented, AtelierSwitch } from '../components/atelier'
import { Button } from '../components/ui/button'
import { ArrowDownTrayIcon as Download } from '@/components/icons'
import { computed } from 'vue'
import { downloadUrl, preferences, useProjectExport } from './store'

const props = defineProps<{ projectId: string }>()
const { prepared, busy, downloading, error, status, refresh, download } = useProjectExport(() => props.projectId)
const contents = computed(() => {
  const counts = prepared.value?.counts
  if (!counts) return ''
  const parts = [`${counts.chapters} 章`, `${counts.adoptedScenes} 场已采用正文`]
  if (preferences.preset === 'book-text') {
    if (counts.characters) parts.push(`${counts.characters} 位角色`)
    if (counts.entities) parts.push(`${counts.entities} 项设定`)
    if (counts.decisions) parts.push(`${counts.decisions} 项已确认决定`)
    if (counts.facts) parts.push(`${counts.facts} 条活跃事实`)
    if (counts.branches) parts.push(`${counts.branches} 个 IF 分支`)
  }
  return parts.join(' · ')
})
const inlineUrl = computed(() => prepared.value && preferences.format === 'html' ? downloadUrl(prepared.value, 'inline') : undefined)
</script>

<template>
  <section class="min-w-0 space-y-4 border-b border-line pb-5 md:space-y-5 md:pb-7" aria-label="可读导出" data-readable-export :aria-busy="busy || downloading">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-head font-semibold text-ink md:page-title">下载到本机</h2>
      <Button variant="ghost" class="min-h-11 rounded-lg text-ui text-ink-2 md:min-h-9" :disabled="busy || downloading" @click="refresh">刷新导出预览</Button>
    </div>
    <div class="space-y-2">
      <p class="text-meta font-medium text-ink-2">导出内容</p>
      <AtelierSegmented
        full-width
        class="md:max-w-lg"
        v-model="preferences.preset"
        aria-label="导出内容"
        :options="[
          { value: 'book-text', label: '作品全册·文字版' },
          { value: 'manuscript', label: '纯正文书稿' },
        ] as const"
      />
      <p class="text-meta leading-relaxed text-ink-3">{{ preferences.preset === 'book-text' ? '包含已采用正文、作品设定、角色、决定、事实和 IF 分支概览。' : '按章节顺序收录已采用的正文，幕与幕之间用分隔符隔开。' }}</p>
    </div>
    <div class="space-y-2">
      <p class="text-meta font-medium text-ink-2">文件格式</p>
      <AtelierSegmented
        full-width
        class="md:max-w-lg"
        v-model="preferences.format"
        aria-label="文件格式"
        :options="[
          { value: 'md', label: 'Markdown (.md)' },
          { value: 'html', label: '阅读打印版 (.html)' },
        ] as const"
      />
    </div>
    <div>
      <AtelierSwitch
        v-model="preferences.includeMissingList"
        label="在文末附带未采用场景清单"
        aria-label="在文末附带未采用场景清单"
      />
    </div>
    <div class="space-y-1.5 rounded-xl bg-side p-4" aria-live="polite">
      <p v-if="busy" role="status" class="text-ui text-ink-2">正在准备本次收录内容…</p>
      <template v-else-if="prepared">
        <h3 class="text-row font-semibold text-ink">本次收录</h3>
        <p class="text-ui leading-relaxed tabular-nums text-ink">{{ contents }}</p>
        <p v-if="prepared.missing.length" class="text-ui text-ink-2">{{ prepared.missing.length }} 场尚未采用正文{{ preferences.includeMissingList ? '，清单附在文末' : '' }}。</p>
        <p v-if="prepared.attachments.length" class="text-ui text-ink-2">{{ prepared.attachments.length }} 个图片/音频以文字说明列出，本次未包含文件。</p>
        <p v-if="!prepared.counts.adoptedScenes" class="text-meta text-ink-2">{{ preferences.preset === 'book-text' ? '本次仅导出作品资料。' : '采用稿件后，正文才会出现在书稿里。' }}</p>
      </template>
      <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>
      <p v-if="status" role="status" class="text-meta text-ink-2">{{ status }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button variant="default" class="h-auto min-h-12 w-full rounded-xl px-5 text-row whitespace-normal md:min-h-10 md:w-auto md:text-ui" :disabled="busy || downloading || !prepared" @click="download"><Download class="size-4" aria-hidden="true" />{{ downloading ? '正在下载…' : preferences.format === 'md' ? '下载 Markdown' : '下载阅读打印版 HTML' }}</Button>
      <a v-if="inlineUrl" :href="inlineUrl" target="_blank" rel="noopener" class="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-input bg-paper px-4 py-2 text-ui font-medium text-ink outline-none hover:bg-sel-paper focus-visible:ring-2 focus-visible:ring-ring/45 sm:w-auto sm:min-h-9">在新标签页打开阅读 / 打印</a>
    </div>
  </section>
</template>
