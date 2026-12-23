<script setup lang="ts">
import { AtelierSelect } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useExternalSearch, type Lookup } from './useExternalSearch'

const props = defineProps<Lookup>()
const emit = defineEmits<{ saved: [storyId: string] }>()
const { panel, busy, error, providers, provider, query, search, preview, pageIndex, page, reuse, options,
  title, body, excerpt, reset, confirm, lookup, select, read, setPage, moreText, save } = useExternalSearch(props, id => emit('saved', id))
</script>

<template>
  <section class="space-y-3 border-t border-line pt-4" aria-label="外部资料">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-meta text-ink-2">{{ search ? `${search.label} · ${search.query}` : '收藏中没找到？确认查询文字后再向外查找。' }}</p>
      <Button variant="outline" :disabled="busy" @click="confirm">查外部资料</Button>
    </div>
    <p v-if="error && !panel" role="alert" class="text-ui text-destructive">{{ error }}</p>
    <p v-if="busy && !panel" role="status" class="text-ui text-ink-2">正在读取外部资料…</p>
    <template v-if="search">
      <p v-if="!search.items.length" class="text-ui text-ink-2">外部资料没有结果，试试其他说法。</p>
      <p v-else class="text-meta text-ink-3">{{ mode === 'recall' ? '以下是资料命中，需对照原文核实情节。' : '以下是相关资料线索，尚未核实能否回应问题。' }}</p>
      <article v-for="item in search.items" :key="item.docId" class="space-y-1 break-words border-b border-line pb-3">
        <h3 class="font-medium text-ink">{{ item.title }}</h3>
        <p class="text-meta text-ink-2">{{ item.origin }}</p>
        <p class="line-clamp-3 text-ui text-ink">{{ item.snippet || '没有摘录，需读取原文。' }}</p>
        <Button variant="outline" size="sm" :disabled="busy" @click="read(item)">预览原文</Button>
      </article>
      <Button v-if="search.cursor" variant="ghost" :disabled="busy" @click="lookup(true)">继续查同一资料源</Button>
    </template>
  </section>

  <Dialog :open="!!panel" @update:open="open => { if (!open && !busy) reset() }">
    <DialogContent class="max-h-[90dvh] grid-cols-1 overflow-y-auto sm:max-w-2xl" :show-close-button="!busy">
      <DialogHeader>
        <DialogTitle>{{ panel === 'confirm' ? '确认查外部资料' : '候选预览' }}</DialogTitle>
        <DialogDescription>{{ panel === 'confirm' ? '只向所选资料源发送本栏文字，不附带记录、问题或作品。查询任务保存在本工作区。' : '预览不会收录。选取原文中的一段作为出处，再确认故事和讲述。' }}</DialogDescription>
      </DialogHeader>
      <template v-if="panel === 'confirm'">
        <AtelierSelect v-model="provider" aria-label="接收方" :options="providers" :disabled="busy" placeholder="选择资料源" />
        <label for="external-query" class="text-ui font-medium">本次实际查询文字</label>
        <Textarea id="external-query" v-model="query" :disabled="busy" maxlength="500" class="max-h-48 text-base sm:text-ui" />
      </template>
      <template v-else-if="page && preview">
        <div class="break-words text-meta text-ink-2">
          <h3 class="text-ui font-semibold text-ink">{{ page.title }}</h3>
          {{ search?.label }} · {{ page.origin }} · {{ preview.date.slice(0, 10) }}
          <span v-if="page.upstreamRevision"> · 版本 {{ page.upstreamRevision }}</span>
          <span v-if="page.license"> · {{ page.license }}</span>
        </div>
        <AtelierSelect v-if="preview.pages.length > 1" :model-value="String(pageIndex)" aria-label="原文段落" :disabled="busy"
          :options="preview.pages.map((doc, index) => ({ label: `${doc.title} · ${doc.offset + 1} 起`, value: String(index) }))" @update:model-value="value => setPage(Number(value))" />
        <Textarea aria-label="原文（可选取摘录）" readonly :model-value="page.body" class="min-h-28 max-h-56 text-base sm:text-ui" @select="select" />
        <Button v-if="page.nextOffset !== undefined" variant="outline" :disabled="busy" @click="moreText">阅读下一段</Button>
        <p class="break-words text-meta text-ink-2">将固定{{ excerpt.length === page.body.length ? '本段全文' : '选中摘录' }}（{{ excerpt.length }} 字符）：{{ excerpt.slice(0, 110) }}{{ excerpt.length > 110 ? '…' : '' }}</p>
        <AtelierSelect v-model="reuse" :options="options" aria-label="另建或复用故事" :disabled="busy" />
        <label for="candidate-title" class="text-ui font-medium">{{ reuse ? '新讲述名称（仅在同一件事时复用故事）' : '新故事名称' }}</label>
        <Input id="candidate-title" v-model="title" maxlength="300" :disabled="busy" class="text-base sm:text-ui" />
        <label for="candidate-body" class="text-ui font-medium">讲述内容（改写不改变原文摘录）</label>
        <Textarea id="candidate-body" v-model="body" class="max-h-44 text-base sm:text-ui" maxlength="100000" :disabled="busy" />
        <p v-if="noteId || questionId" class="text-meta text-ink-2">{{ noteId ? '同时关联原记录并固定摘录；若已关联则保留原有依据。' : '同时加入当前问题，不改变感想关联。' }}</p>
      </template>
      <p v-if="error" role="alert" class="text-ui text-destructive">{{ error }}</p>
      <DialogFooter class="sticky bottom-0 bg-paper py-1">
        <Button variant="outline" :disabled="busy" @click="reset">取消</Button>
        <Button v-if="panel === 'confirm'" :disabled="busy || !provider || !query.trim() || query.length > 500" @click="lookup()">{{ busy ? '正在查询…' : '确认查找' }}</Button>
        <Button v-else :disabled="busy || !title.trim() || !body.trim() || !excerpt.trim()" @click="save">
          {{ noteId ? '收录讲述并关联原记录' : questionId ? '收录讲述并加入问题' : reuse ? '添加讲述与出处' : '收录故事与讲述' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
