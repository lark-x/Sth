<script setup lang="ts">
import { AtelierSegmented, AtelierSwitch } from '../components/atelier'
import { Button } from '../components/ui/button'
import { ArrowDownTrayIcon as Download } from '@heroicons/vue/24/outline'
import { computed } from 'vue'
import { downloadUrl, preferences, useProjectExport } from './store'

const props = defineProps<{ projectId: string }>()
const { prepared, busy, downloading, error, status, refresh, download } = useProjectExport(() => props.projectId)
const inlineUrl = computed(() => prepared.value && preferences.format === 'html' ? downloadUrl(prepared.value, 'inline') : undefined)
</script>

<template>
  <section class="min-w-0 space-y-5 border-b border-line pb-8" aria-label="可读导出" data-readable-export :aria-busy="busy || downloading">
    <div class="space-y-1.5">
      <h2 class="page-title text-ink">下载到本机</h2>
      <p class="text-ui text-ink-2">把已保存的作品带走，离线阅读、继续编辑或打印。</p>
    </div>
    <div class="space-y-2">
      <p class="text-meta font-medium text-ink-2">导出内容</p>
      <AtelierSegmented
        v-model="preferences.preset"
        aria-label="导出内容"
        :options="[
          { value: 'book-text', label: '作品全册·文字版' },
          { value: 'manuscript', label: '纯正文书稿' },
        ] as const"
      />
      <p class="text-meta leading-relaxed text-ink-3">{{ preferences.preset === 'book-text' ? '包含简介、风格、角色与设定、分作用域的决定与事实、已采用正文和 IF 分支概览。' : '按章节顺序收录精确已采用的正文，以简洁分隔符分场。未采用候选不会补入正文。' }}</p>
    </div>
    <div class="space-y-2">
      <p class="text-meta font-medium text-ink-2">文件格式</p>
      <AtelierSegmented
        v-model="preferences.format"
        aria-label="文件格式"
        :options="[
          { value: 'md', label: 'Markdown (.md)' },
          { value: 'html', label: '阅读打印版 (.html)' },
        ] as const"
      />
    </div>
    <div class="border-t border-line pt-4">
      <AtelierSwitch
        v-model="preferences.includeMissingList"
        label="在文末附带未采用场景清单"
        aria-label="在文末附带未采用场景清单"
      />
    </div>
    <div class="space-y-2 border-t border-line pt-4" aria-live="polite">
      <p v-if="busy" role="status" class="text-ui text-ink-2">正在准备本次收录内容…</p>
      <template v-else-if="prepared">
        <p class="text-ui text-ink">{{ prepared.counts.chapters }} 章 · {{ prepared.counts.adoptedScenes }} 场已采用正文<span v-if="preferences.preset === 'book-text'"> · {{ prepared.counts.characters }} 位角色 · {{ prepared.counts.entities }} 项设定</span></p>
        <p v-if="preferences.preset === 'book-text'" class="text-meta text-ink-2">{{ prepared.counts.decisions }} 项已确认决定 · {{ prepared.counts.facts }} 条活跃事实 · {{ prepared.counts.branches }} 个 IF 分支</p>
        <p v-if="prepared.missing.length" class="text-ui text-ink-2">还有 {{ prepared.missing.length }} 场未采用正文。</p>
        <p v-if="prepared.attachments.length" class="text-ui text-ink-2">{{ prepared.attachments.length }} 个图片/音频以文字说明列出，本次未包含文件。</p>
        <p v-if="!prepared.counts.adoptedScenes" class="text-meta text-ink-2">当前没有已采用正文，下载内容将包含简介及所选预设的其他内容。</p>
      </template>
      <p v-if="error" role="alert" class="text-ui text-brand">{{ error }}</p>
      <p v-if="status" role="status" class="text-meta text-ink-2">{{ status }}</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button class="h-auto min-h-11 w-full whitespace-normal rounded-lg px-5 text-ui sm:w-auto sm:min-h-9" :disabled="busy || downloading || !prepared" @click="download"><Download class="size-4" aria-hidden="true" />{{ downloading ? '正在下载…' : preferences.format === 'md' ? '下载 Markdown' : '下载阅读打印版 HTML' }}</Button>
      <a v-if="inlineUrl" :href="inlineUrl" target="_blank" rel="noopener" class="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-input bg-paper px-4 py-2 text-ui font-medium text-ink outline-none hover:bg-sel-paper focus-visible:ring-2 focus-visible:ring-ring/45 sm:w-auto sm:min-h-9">在新标签页打开阅读 / 打印</a>
      <Button variant="ghost" class="min-h-11 rounded-lg text-ui sm:min-h-9" :disabled="busy || downloading" @click="refresh">刷新导出预览</Button>
    </div>
  </section>
</template>
