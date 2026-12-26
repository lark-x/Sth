<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { BookOpenIcon as BookOpenText, CheckIcon as Check, ChevronDownIcon as ChevronDown, DocumentDuplicateIcon as Copy, PhotoIcon as ImagePlus, ArrowPathIcon as LoaderCircle, EllipsisHorizontalIcon as MoreHorizontal, PencilIcon as Pencil, ArrowUturnLeftIcon as RotateCcw, XMarkIcon as X } from '@/components/icons'
import { AtelierActionSheet, AtelierCheckbox, AtelierDisclosure, type ActionSheetItem } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import CopyBodyButton from '../writing/CopyBodyButton.vue'
import RecordSheet from './RecordSheet.vue'
import TextModels from '../settings/TextModels.vue'
import { composeFromText } from '../navigation/art-source'
import { useRouter } from '../navigation/context'
import { RECORDS, editRecordDraft, flushRecord } from './store'
import { useRecordAnnotations } from './annotation-store'
import AnnotatedText from './AnnotatedText.vue'
import AnnotationContent from './AnnotationContent.vue'

const props = defineProps<{ annotation?: string; desktop: boolean }>()
const { navigate, replace } = useRouter()
const {
  s, root, declared, active, deleted, dirty, blocked, load, refresh, select, find, retryPolling, dismiss, show, close,
  changed, setCount, edit, cancelEdit, add, move, commit, saveEdited, copyReference,
} = useRecordAnnotations(() => props.annotation, id => replace('/diaries/' + encodeURIComponent(id)))
const tail = computed(() => declared.value.filter(item => !item.range))
const editable = computed(() => !RECORDS.readonly && !s.busy && !RECORDS.write.conflict && !s.draft)
const hasMarkers = ref(false)
const candidates = computed(() => s.job?.items ?? [])
const queryExcerpt = computed(() => {
  const job = s.job
  if (!job || job.revision !== RECORDS.baselineRevision) return ''
  const selection = job.selection ?? (job.items.length === 1 ? job.items[0]?.range : null)
  if (selection) return RECORDS.baselineBody.slice(selection.start, selection.end)
  return RECORDS.baselineBody.length <= 80 ? RECORDS.baselineBody : ''
})
const resultsTitle = computed(() => {
  if (s.searching) return '正在查找注释…'
  if (candidates.value.length) return '找到 ' + candidates.value.length + ' 条注释'
  return '找注释'
})
function leaveResults(keep: boolean) {
  if (keep) s.openResults = false
  else dismiss()
  void nextTick(() => root.value?.querySelector<HTMLElement>('[data-find-annotations]')?.focus({ preventScroll: true }))
}
const annotatedText = ref<InstanceType<typeof AnnotatedText>>()
function focusStart() {
  if (annotatedText.value) return annotatedText.value.focusStart()
  const field = root.value?.querySelector<HTMLTextAreaElement>('#record-body')
  field?.setSelectionRange(0, 0)
  field?.focus()
}
defineExpose({ editing: computed(() => !!s.draft || s.busy || s.writePending), focusStart })

function onBodyInput(event: Event) {
  select(null)
  const field = event.target as HTMLTextAreaElement
  if (props.desktop || field.selectionStart !== field.value.length) return
  // WebKit can leave the caret behind the sticky toolbar as an auto-sized field grows.
  void nextTick(() => {
    const toolbar = root.value?.querySelector<HTMLElement>('[data-annotation-toolbar]')
    if (document.activeElement === field && toolbar?.offsetHeight && field.getBoundingClientRect().bottom > toolbar.getBoundingClientRect().top) {
      field.scrollIntoView({ block: 'end' })
    }
  })
}
// Keep the same editor instance if removing the last mark while typing.
watch(() => s.items.length, length => { if (length) hasMarkers.value = true })
watch(() => s.activeId, (id, previous) => {
  if (!previous || previous !== props.annotation) return
  const url = new URL(window.location.href)
  if (url.searchParams.get('annotation') !== previous) return
  if (id) url.searchParams.set('annotation', id)
  else url.searchParams.delete('annotation')
  replace(url.pathname + url.search + url.hash)
})
watch(() => s.draft, draft => {
  if (draft && !props.desktop) {
    void nextTick(() => root.value?.querySelector('[data-annotation-heading]')?.scrollIntoView({ block: 'start' }))
  }
})
function capture(event: Event) {
  const area = event.target as HTMLTextAreaElement
  let start = area.selectionStart
  let end = area.selectionEnd
  if (start === end) { select(null); return }
  // A textarea collapses CRLF to LF, including in notes with mixed line endings.
  for (const match of RECORDS.body.matchAll(/\r\n/g)) {
    if (match.index >= end) break
    if (match.index < start) start++
    end++
  }
  select({ start, end })
}
function composeSelection() {
  const record = RECORDS.loaded
  if (!record || !s.range) return
  const text = RECORDS.body.slice(s.range.start, s.range.end)
  if (text.trim() && text.length <= 12000 && RECORDS.body === RECORDS.baselineBody) navigate(composeFromText({ kind: 'diary', id: record.noteId, revision: record.revision, text }))
}

const countSheetOpen = ref(false)
const noteMenuOpen = ref(false)
const countSheetItems = computed<ActionSheetItem[]>(() =>
  Array.from({ length: 10 }, (_, idx) => {
    const n = idx + 1
    return { id: String(n), label: `${n} 条`, active: s.count === n }
  }),
)
const noteMenuItems = computed<ActionSheetItem[]>(() => {
  const list: ActionSheetItem[] = [{ id: 'move', label: '标到选段', group: 0 }]
  if (active.value?.range) list.push({ id: 'unmark', label: '解除标记，保留在文末', group: 0 })
  list.push({ id: 'delete', label: '删除注释', destructive: true, group: 1 })
  return list
})
function onNoteMenuSelect(id: string) {
  if (id === 'move') move()
  else if (id === 'unmark') void commit({ action: 'move', annotationId: s.activeId, range: null })
  else if (id === 'delete') void commit({ action: 'delete', annotationId: s.activeId })
}

function choose(index: number, checked: boolean) {
  s.chosen = checked ? [...s.chosen, index] : s.chosen.filter(i => i !== index)
}
function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || s.busy) return
  if (s.openResults) dismiss()
  else if (s.draft) { if (!dirty.value) cancelEdit() }
  else if (s.activeId) close()
  else return
  event.stopPropagation()
  event.preventDefault()
}
</script>

<template>
  <div ref="root" class="flex min-w-0 flex-1 flex-col gap-3" @keydown.esc="escape">
    <div v-if="!RECORDS.readonly || !desktop" data-annotation-toolbar
      :class="{ 'max-sm:hidden': (active || s.draft) && !s.range || (!RECORDS.body.trim() && !RECORDS.loaded) }"
      class="sticky bottom-0 z-10 order-last -mx-5 mt-auto shrink-0 bg-paper px-4 pt-1.5 sm:-mx-8 sm:px-7 md:static md:order-first md:mx-0 md:mt-0 md:p-0">
      <div class="flex flex-wrap items-center gap-1">
        <CopyBodyButton v-if="!desktop && !s.range" :text="RECORDS.body" />
        <template v-if="!RECORDS.readonly">
          <div class="flex items-center rounded-full max-md:bg-chip md:gap-1">
            <Button type="button" size="sm" variant="ghost" class="min-h-11 text-row text-ink-2 md:text-accent-brand max-md:rounded-full max-md:has-[>svg]:px-2 md:min-h-8 md:text-ui"
              :disabled="!!s.draft || s.busy || (!s.activeJob && !s.searching && (blocked || !RECORDS.body.trim()))"
              data-find-annotations @click="s.activeJob || s.searching ? s.openResults = true : find()">
              <LoaderCircle v-if="s.searching" class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <BookOpenText v-else class="size-4.5" :class="{ 'max-sm:hidden': s.range && deleted.length > 0 }" aria-hidden="true" />
              <span>{{ s.queryPending ? '核对查询' : s.searching ? '查询中…' : s.activeJob ? '查看结果' : s.range ? '给选段找注释' : '找注释' }}</span>
            </Button>
            <DropdownMenu v-if="desktop && !s.activeJob && !s.searching" :modal="false">
              <DropdownMenuTrigger as-child>
                <Button type="button" variant="ghost" size="sm" class="min-h-8 min-w-11 px-2 text-ui font-normal text-ink-2"
                  :aria-label="'返回条数，当前 ' + s.count + ' 条'"><span>{{ s.count }} 条</span><ChevronDown class="size-4" data-caret aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" class="max-h-[min(18rem,var(--reka-dropdown-menu-content-available-height))]">
                <DropdownMenuRadioGroup :model-value="String(s.count)" aria-label="返回条数" @update:model-value="setCount(String($event))">
                  <DropdownMenuRadioItem v-for="n in 10" :key="n" :value="String(n)" class="min-h-8">{{ n }} 条</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button v-else-if="!desktop && !s.activeJob && !s.searching" type="button" variant="ghost" size="sm" class="min-h-11 min-w-11 rounded-full px-2 text-row font-normal text-ink-2"
              aria-haspopup="dialog" :aria-expanded="countSheetOpen"
              :aria-label="'返回条数，当前 ' + s.count + ' 条'" @click="countSheetOpen = true"><span class="text-meta">{{ s.count }} 条</span><ChevronDown class="size-4" data-caret aria-hidden="true" /></Button>
          </div>
          <Button v-if="s.range && RECORDS.loaded && s.range.end - s.range.start <= 12000 && RECORDS.body === RECORDS.baselineBody" type="button" variant="ghost" size="icon"
            class="size-11 rounded-full text-ink-2" title="选段构思画面" aria-label="选段构思画面"
            @pointerdown.prevent @click="composeSelection">
            <ImagePlus class="size-4.5" aria-hidden="true" />
          </Button>
          <Button v-if="deleted.length" type="button" size="icon" variant="ghost" class="min-h-11 min-w-11 text-ink-2 md:ml-auto md:min-h-8" title="已删除的注释"
            :aria-label="'已删除 ' + deleted.length" :aria-expanded="s.trash" data-deleted-notes :disabled="!!s.draft" @click="s.trash = !s.trash">
            <RotateCcw class="size-4" aria-hidden="true" />
          </Button>
        </template>
        <div v-if="!desktop" class="ml-auto text-ink-2"><slot /></div>
      </div>
    </div>

    <RecordSheet v-if="s.trash && deleted.length && !RECORDS.readonly" title="已删除的注释" close-label="关闭已删除的注释"
      :busy="s.busy" @close="s.trash = false">
      <div v-for="item in deleted" :key="item.annotationId" class="flex items-center justify-between gap-3">
        <div class="min-w-0 text-ui text-ink">
          <p class="break-words font-medium">{{ item.title }}</p>
          <p class="line-clamp-2 break-words text-meta text-ink-2">{{ item.note }}</p>
        </div>
        <Button size="sm" variant="outline" type="button" :disabled="blocked" @click="commit({ action: 'restore', annotationId: item.annotationId })">恢复注释</Button>
      </div>
      <p v-if="s.error" role="alert" class="text-ui text-brand">{{ s.error }}</p>
      <Button v-if="s.writePending" type="button" variant="outline" :disabled="s.busy" @click="commit()">核对上次操作</Button>
      <Button v-if="s.conflict" type="button" variant="outline" :disabled="s.busy" @click="refresh">读取最新版本</Button>
    </RecordSheet>
    <RecordSheet v-if="s.openResults" :title="resultsTitle" close-label="关闭查询结果" :busy="s.busy" @close="leaveResults(false)">
      <template v-if="(s.searching && s.activeJob) || candidates.length" #action>
        <Button type="button" size="sm" variant="ghost" class="text-ink-2" :disabled="s.busy" @click="leaveResults(true)">收起</Button>
      </template>
      <section aria-label="查询结果" data-annotation-results class="space-y-3">
        <p v-if="!desktop && queryExcerpt" class="line-clamp-2 break-words text-row text-ink-2">「{{ queryExcerpt }}」</p>
        <p v-if="s.searching" role="status" class="flex items-center gap-2 py-3 text-row text-ink-2">
          <LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />可以收起后继续写。
        </p>
        <p v-if="s.queryError" role="alert" class="text-row text-ink-2">{{ s.queryError }}</p>
        <TextModels v-if="s.needsModel" compact @configured="dismiss" />
        <Button v-else-if="s.retryPolling" type="button" size="sm" variant="outline" @click="retryPolling">重新读取结果</Button>
        <p v-if="s.job?.message && !s.queryError" class="text-ui text-ink-2">{{ s.job.message }}</p>
        <p v-if="candidates.length && s.job?.revision !== RECORDS.baselineRevision" class="text-ui text-ink-2">
          结果来自修订 {{ s.job?.revision }}，找不到原句的注释会放在文末。
        </p>
        <div v-if="candidates.length" class="divide-y divide-line">
          <article v-for="(item, index) in candidates" :key="index" class="min-w-0 space-y-2 py-3 first:pt-0 last:pb-0" data-annotation-candidate>
            <h3 v-if="candidates.length === 1" class="break-words text-head font-semibold">{{ item.title }}</h3>
            <AtelierCheckbox v-else :model-value="s.chosen.includes(index)" :disabled="blocked" :aria-label="'选择 ' + item.title"
              class="w-full min-w-0 px-0 font-semibold" @update:model-value="choose(index, $event)">
              <span class="break-words text-head font-semibold text-ink">{{ item.title }}</span>
            </AtelierCheckbox>
            <AnnotationContent :item="item" />
          </article>
        </div>
        <p v-if="s.error" role="alert" class="text-ui text-brand">{{ s.error }}</p>
        <Button v-if="s.writePending" type="button" variant="outline" :disabled="s.busy" @click="commit()">核对上次操作</Button>
        <Button v-if="s.conflict" type="button" variant="outline" :disabled="s.busy" @click="refresh">读取最新版本</Button>
      </section>
      <template v-if="candidates.length" #footer>
        <Button type="button" class="min-h-11 w-full text-row max-sm:rounded-full max-sm:text-head"
          :disabled="blocked || !!s.draft || (candidates.length > 1 && !s.chosen.length)"
          @click="add(candidates.length === 1 ? [0] : s.chosen)">
          {{ s.busy ? '正在加入…' : candidates.length === 1 ? '加入注释' : s.chosen.length ? '加入所选 ' + s.chosen.length + ' 条' : '选择要加入的注释' }}
        </Button>
      </template>
    </RecordSheet>
    <div v-if="s.readError" role="alert" class="flex flex-wrap items-center gap-2 text-ui text-brand">
      {{ s.readError }}<Button type="button" variant="outline" size="sm" @click="load">重试</Button>
    </div>

    <div class="flex min-w-0 flex-col" :class="(!desktop || (!declared.length && !active)) && 'flex-1'">
      <AnnotatedText v-if="hasMarkers" ref="annotatedText" :body="RECORDS.body" :readonly="!editable" :markers="declared" :active-id="s.activeId" :locked="dirty || s.busy || s.writePending"
        @edit="editRecordDraft({ body: $event })" @select="select" @show="show" />
      <template v-else>
        <label for="record-body" class="sr-only">记录正文</label>
        <Textarea id="record-body" :model-value="RECORDS.body" :readonly="!editable" rows="3" placeholder="写点什么…"
          class="min-h-24 flex-1 rounded-none border-0 px-0 py-0 text-body leading-[1.9] shadow-none focus-visible:ring-0 md:min-h-[45dvh] sm:text-body"
          @select="capture" @selectionchange="capture" @keyup="capture" @pointerup="capture" @input="onBodyInput"
          @blur="!desktop && flushRecord()"
          @update:model-value="editRecordDraft({ body: String($event) })" />
      </template>
      <div v-if="tail.length" class="mt-2 flex flex-wrap items-center gap-1 text-meta text-ink-3" data-annotation-tail>
        文末注释
        <Button v-for="item in tail" :key="item.annotationId" :data-annotation-id="item.annotationId" :aria-expanded="s.activeId === item.annotationId"
          :aria-label="'注释 ' + item.number + ' ' + item.title" type="button" variant="link" size="sm" class="min-w-11 text-head sm:min-w-7"
          :disabled="dirty || s.busy || s.writePending" @click="show(item.annotationId)">{{ item.number }}</Button>
      </div>
    </div>
    <section v-if="active || s.draft" aria-label="当前注释" data-annotation-detail
      :class="{ 'max-sm:sticky max-sm:bottom-0 max-sm:max-h-[46dvh] max-sm:overflow-auto max-sm:overscroll-contain': !s.draft && !s.range && !s.error }"
      class="scroll-sth min-w-0 shrink-0 scroll-m-4 space-y-3 border-t border-line pt-3 max-sm:z-10 max-sm:-mx-4 max-sm:rounded-t-3xl max-sm:bg-paper max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] max-sm:shadow-sheet">
      <div class="flex items-center justify-between gap-2">
        <h3 tabindex="-1" data-annotation-heading class="min-w-0 scroll-m-4 break-words text-head font-semibold text-ink outline-none">
          <span class="mr-1.5 text-accent-brand">{{ active?.number }}</span>{{ active?.title ?? '注释已被移除' }}
          <span v-if="active && !active.range" class="ml-1 text-meta font-normal text-ink-3">文末</span>
        </h3>
        <Button v-if="!s.draft" type="button" size="icon-sm" variant="ghost" aria-label="收起注释" :disabled="s.busy || s.writePending" @click="close">
          <X aria-hidden="true" />
        </Button>
      </div>
      <form v-if="s.draft" class="space-y-3" @submit.prevent="saveEdited"
        @keydown.ctrl.s.stop.prevent="!s.busy && !s.conflict && dirty && active && saveEdited()"
        @keydown.meta.s.stop.prevent="!s.busy && !s.conflict && dirty && active && saveEdited()">
        <div v-if="s.draftConflict" class="space-y-1 border-b border-line pb-2">
          <p class="text-ui font-medium">最新版本，请与下方草稿核对</p>
          <AnnotationContent v-if="active" :item="active" />
          <p v-else class="text-ui text-brand">这条注释已在别处删除，请先保留自己的文字。</p>
        </div>
        <fieldset class="min-w-0 space-y-2" :disabled="s.busy || s.writePending">
          <label class="block space-y-1 text-ui">注释标题<Input v-model="s.draft.title" required maxlength="160" /></label>
          <label class="block space-y-1 text-ui">引文（可选）<Textarea :model-value="s.draft.quote ?? ''" rows="2" maxlength="2000" @update:model-value="s.draft.quote = String($event)" /></label>
          <label class="block space-y-1 text-ui">说明<Textarea v-model="s.draft.note" required rows="3" maxlength="4000" /></label>
          <label class="block space-y-1 text-ui">出处<Input v-model="s.draft.source" required maxlength="500" /></label>
          <label class="block space-y-1 text-ui">来源链接（可选）<Input v-model="s.draft.url" type="url" maxlength="2048" /></label>
        </fieldset>
        <div class="flex flex-wrap justify-end gap-2">
          <Button size="sm" type="button" variant="ghost" :disabled="s.busy || s.writePending" @click="cancelEdit">取消编辑</Button>
          <Button size="sm" type="submit" :disabled="blocked || !dirty || s.conflict || !active || !s.draft.title.trim() || !s.draft.note.trim() || !s.draft.source.trim()">
            {{ s.draftConflict ? '用我的修改保存' : '保存注释' }}
          </Button>
        </div>
      </form>
      <template v-else-if="active">
        <AnnotationContent :item="active" :edited-quote="active.quote !== active.original.quote" />
        <AtelierDisclosure v-if="changed(active, active.original)" title="查看采集版本" summary-class="text-meta text-ink-2">
          <p class="mb-1 text-ui font-medium">{{ active.original.title }}</p>
          <AnnotationContent :item="active.original" />
          <Button v-if="!RECORDS.readonly" size="sm" type="button" variant="outline" class="mt-2" :disabled="blocked" @click="commit({ action: 'reset', annotationId: s.activeId })">恢复采集版本</Button>
        </AtelierDisclosure>
        <div class="flex flex-wrap items-center gap-1.5">
          <Button v-if="!RECORDS.readonly" type="button" size="sm" variant="ghost" class="text-ink-2" :disabled="blocked" @click="edit"><Pencil aria-hidden="true" />编辑注释</Button>
          <Button type="button" variant="ghost" size="sm" class="text-ink-2" @click="copyReference">
            <Check v-if="s.copied" aria-hidden="true" /><Copy v-else aria-hidden="true" />{{ s.copied ? '已复制' : '复制并附出处' }}
          </Button>
          <DropdownMenu v-if="desktop && !RECORDS.readonly" :modal="false">
            <DropdownMenuTrigger as-child>
              <Button type="button" variant="ghost" size="icon" class="text-ink-2" aria-label="注释更多操作" :disabled="blocked"><MoreHorizontal class="size-5" aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem class="min-h-8" @select="move">标到选段</DropdownMenuItem>
              <DropdownMenuItem v-if="active.range" class="min-h-8" @select="commit({ action: 'move', annotationId: s.activeId, range: null })">解除标记，保留在文末</DropdownMenuItem>
              <DropdownMenuItem class="min-h-8 text-brand" @select="commit({ action: 'delete', annotationId: s.activeId })">删除注释</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button v-else-if="!desktop && !RECORDS.readonly" type="button" variant="ghost" size="icon" class="size-11 rounded-full text-ink-2" aria-label="注释更多操作" aria-haspopup="dialog" :aria-expanded="noteMenuOpen" :disabled="blocked" @click="noteMenuOpen = true"><MoreHorizontal class="size-5" aria-hidden="true" /></Button>
        </div>
        <p v-if="s.copyFallback" class="select-all text-ui break-words whitespace-pre-wrap text-ink-2">{{ s.copyFallback }}</p>
      </template>
    </section>
    <div v-if="!s.openResults && !s.trash && (s.error || s.writePending || s.busy)" role="status" class="space-y-1 text-ui">
      <p v-if="s.busy" class="text-ink-3">正在保存注释…</p>
      <p v-else-if="s.error" class="text-brand">{{ s.error }}</p>
      <Button v-if="s.writePending" type="button" size="sm" variant="outline" :disabled="s.busy" @click="commit()">核对上次操作</Button>
      <Button v-if="s.conflict" type="button" size="sm" variant="outline" :disabled="s.busy" @click="refresh">读取最新版本</Button>
    </div>

    <AtelierActionSheet
      v-if="!desktop"
      v-model:open="countSheetOpen"
      title="查找条数"
      :items="countSheetItems"
      @select="setCount($event)"
    />
    <AtelierActionSheet
      v-if="!desktop"
      v-model:open="noteMenuOpen"
      title="注释操作"
      :items="noteMenuItems"
      prevent-restore-focus
      @select="onNoteMenuSelect"
    />
  </div>
</template>
