<script setup lang="ts">
import { Button } from '../components/ui/button'
import { Check, Download } from '@lucide/vue'
import { computed } from 'vue'
import { downloadUrl, preferences, useProjectExport } from './store'

const props = defineProps<{ projectId: string }>()
const { prepared, busy, downloading, error, status, refresh, download } = useProjectExport(() => props.projectId)
const inlineUrl = computed(() => prepared.value && preferences.format === 'html' ? downloadUrl(prepared.value, 'inline') : undefined)
</script>

<template>
  <section class="min-w-0 space-y-5 rounded-lg border border-line bg-paper p-5" aria-label="可读导出" data-readable-export :aria-busy="busy || downloading">
    <div class="space-y-2">
      <h2 class="text-head font-semibold text-ink">下载到本机</h2>
      <p class="text-ui leading-relaxed text-ink-2">把已保存的作品带走，离线阅读、继续编辑或打印。</p>
    </div>
    <div class="space-y-2" role="group" aria-label="导出内容">
      <p class="text-ui font-medium text-ink">导出内容</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" class="min-h-11 whitespace-normal text-ui" :class="{ 'bg-sel-paper-strong': preferences.preset === 'book-text' }" :aria-pressed="preferences.preset === 'book-text'" @click="preferences.preset = 'book-text'">作品全册·文字版</Button>
        <Button variant="outline" class="min-h-11 text-ui" :class="{ 'bg-sel-paper-strong': preferences.preset === 'manuscript' }" :aria-pressed="preferences.preset === 'manuscript'" @click="preferences.preset = 'manuscript'">纯正文书稿</Button>
      </div>
      <p class="text-meta leading-relaxed text-ink-2">{{ preferences.preset === 'book-text' ? '包含简介、风格、角色与设定、分作用域的决定与事实、已采用正文和 IF 分支概览。' : '按章节顺序收录精确已采用的正文，以简洁分隔符分场。未采用候选不会补入正文。' }}</p>
    </div>
    <div class="space-y-2" role="group" aria-label="文件格式">
      <p class="text-ui font-medium text-ink">文件格式</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" class="min-h-11 text-ui" :class="{ 'bg-sel-paper-strong': preferences.format === 'md' }" :aria-pressed="preferences.format === 'md'" @click="preferences.format = 'md'">Markdown (.md)</Button>
        <Button variant="outline" class="min-h-11 text-ui" :class="{ 'bg-sel-paper-strong': preferences.format === 'html' }" :aria-pressed="preferences.format === 'html'" @click="preferences.format = 'html'">阅读打印版 (.html)</Button>
      </div>
    </div>
    <Button variant="ghost" class="h-auto min-h-11 max-w-full justify-start gap-2.5 whitespace-normal rounded-md border border-line px-3 text-left text-ui hover:bg-sel-paper" :aria-pressed="preferences.includeMissingList" @click="preferences.includeMissingList = !preferences.includeMissingList">
      <span aria-hidden="true" class="flex size-4 shrink-0 items-center justify-center rounded-sm border"
        :class="preferences.includeMissingList ? 'border-ink bg-ink text-paper' : 'border-input bg-paper'">
        <Check v-if="preferences.includeMissingList" class="size-3" stroke-width="3" aria-hidden="true" />
      </span>在文末附带未采用场景清单<span class="text-meta text-ink-2">{{ preferences.includeMissingList ? '已开启' : '未开启' }}</span>
    </Button>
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
      <Button class="h-auto min-h-11 w-full whitespace-normal text-ui sm:w-auto" :disabled="busy || downloading || !prepared" @click="download"><Download class="size-4" aria-hidden="true" />{{ downloading ? '正在下载…' : preferences.format === 'md' ? '下载 Markdown' : '下载阅读打印版 HTML' }}</Button>
      <a v-if="inlineUrl" :href="inlineUrl" target="_blank" rel="noopener" class="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input bg-paper px-4 py-2 text-ui font-medium text-ink outline-none hover:bg-sel-paper focus-visible:ring-2 focus-visible:ring-ring/45 sm:w-auto">在新标签页打开阅读 / 打印</a>
      <Button variant="ghost" class="min-h-11 text-ui" :disabled="busy || downloading" @click="refresh">刷新导出预览</Button>
    </div>
  </section>
</template>
