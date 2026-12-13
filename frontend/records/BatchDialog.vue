<script setup lang="ts">
import { computed } from 'vue'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LIBRARY } from '../library/library'
import { RECORDS } from './store'
import BatchPicker from './BatchPicker.vue'
import type { useRecordBatch } from './batch'

const props = defineProps<{ controller: ReturnType<typeof useRecordBatch> }>()
const { batch, toggle, submit, copy } = props.controller
const projects = computed(() => LIBRARY.projects.map(p => ({ value: p.projectId, title: p.title })))
const chapters = computed(() => (LIBRARY.chapters[batch.project] ?? []).map(c => ({ value: c.chapterId, title: c.title })))
</script>

<template>
  <Dialog :open="batch.open" @update:open="v => { if (!batch.busy) batch.open = v }">
    <DialogContent class="max-h-[90dvh] min-w-0 grid-cols-1 overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{{ batch.pending ? '核对上次操作' : '已选 ' + batch.notes.length + ' 条记录' }}</DialogTitle>
        <DialogDescription>{{ batch.pending ? '先查回执，未提交时再按原选择重试。' : '按选择顺序引用已保存的版本。点标题可移除。' }}</DialogDescription>
      </DialogHeader>
      <fieldset v-if="!batch.pending" :disabled="batch.busy" class="min-w-0 space-y-3">
        <div class="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
          <Button v-for="n in batch.notes" :key="n.noteId" type="button" size="sm" variant="secondary"
            :disabled="batch.notes.length === 1" class="max-w-full" @click="toggle(n)">
            <span class="truncate">{{ n.title }}</span> · 第 {{ n.revision }} 版
          </Button>
        </div>
        <div role="group" aria-label="批量操作" class="grid grid-cols-2 gap-1 sm:flex">
          <Button v-for="action in ['整理','故事团','编入场景','交给 AI']" :key="action" type="button" size="sm"
            :aria-pressed="batch.action === action" :variant="batch.action === action ? 'secondary' : 'ghost'"
            @click="batch.action = action">{{ action }}</Button>
        </div>
        <template v-if="batch.action === '整理'">
          <BatchPicker v-model="batch.project" label="选择归属"
            :choices="[{ value: '', title: '保持原归属' }, { value: 'pool', title: '移回公共池' }, ...projects]" />
          <Input v-model="batch.tag" placeholder="追加一个标签，保留原有标签" aria-label="追加标签" maxlength="40" />
        </template>
        <template v-else-if="batch.action === '故事团'">
          <BatchPicker v-if="RECORDS.clusters.length" v-model="batch.cluster" label="选择故事团"
            :choices="RECORDS.clusters.map(c => ({ value: c.clusterId, title: c.title }))" />
          <p v-else class="text-ui text-ink-2">请先在记录列表新建故事团。</p>
        </template>
        <template v-else-if="batch.action === '编入场景'">
          <BatchPicker v-model="batch.project" label="选择作品" :choices="projects" />
          <BatchPicker v-if="batch.project && chapters.length" v-model="batch.chapter" label="选择章节" :choices="chapters" />
          <p v-else-if="batch.project" class="text-ui text-ink-2">这部作品还没有章节。</p>
          <BatchPicker v-if="batch.scenes.length" v-model="batch.scene" label="选择场景"
            :choices="batch.scenes.map(s => ({ value: s.sceneId, title: s.title }))" />
          <p v-else-if="batch.chapter" class="text-ui text-ink-2">{{ batch.loading ? '读取中…' : '没有可选场景。' }}</p>
          <p class="text-meta text-ink-3">只追加场景引用，保留原文、归属和采用稿。每幕最多 20 条。</p>
        </template>
        <template v-else>
          <p class="text-ui text-ink-2">复制标题和指定版本的链接，粘贴给已连接工作区的助手。</p>
          <p v-if="batch.fallback" class="max-h-44 select-all overflow-auto text-meta break-all whitespace-pre-wrap">{{ batch.fallback }}</p>
          <Button @click="copy">复制助手指令</Button>
          <p v-if="batch.message" role="status" class="text-ui">{{ batch.message }}</p>
        </template>
      </fieldset>
      <p v-if="batch.error" role="alert" class="text-ui text-brand">{{ batch.error }}</p>
      <Button v-if="batch.pending || batch.action !== '交给 AI'" :disabled="batch.busy || batch.loading" @click="submit">
        {{ batch.pending ? '核对并重试' : batch.action === '整理' ? '保存整理' : batch.action === '故事团' ? '加入故事团' : '确认编入' }}
      </Button>
    </DialogContent>
  </Dialog>
</template>
