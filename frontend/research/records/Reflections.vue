<script setup lang="ts">
import { LinkIcon as Link2, PencilSquareIcon as PenLine, MagnifyingGlassIcon as Search } from '@heroicons/vue/24/outline'
import { AtelierCheckbox, AtelierSelect } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { sourceMeta } from './anchor'
import type { NoteLink, QuestionStory, ReflectionTargetKind, Telling } from '../pages/types'
import RecordResearchPanel from './RecordResearchPanel.vue'
import { useReflections } from './useReflections'

const props = defineProps<{
  targetKind: ReflectionTargetKind
  targetId: string
  notes: NoteLink[]
  tellings?: Telling[]
  questionStories?: QuestionStory[]
}>()

const emit = defineEmits<{
  changed: []
}>()

const reflections = useReflections(props, () => emit('changed'))
const {
  state,
  tellingOptions,
  anchorValue,
  sourceOptions,
  selectedSource,
  availableLinkNotes,
  openWrite,
  openLink,
  closeDialog,
  handleDialogOpen,
  loadLinkNotes,
  toggleLinkNote,
  setAnchorTelling,
  setAnchorSource,
  submitWrite,
  submitLink,
  toggleNoteStories,
  go,
  recordHref,
} = reflections

function write(tellingId?: string, tellingRevision?: number, sourceId?: string): void {
  openWrite(tellingId, tellingRevision, sourceId)
}

function link(tellingId?: string, tellingRevision?: number, sourceId?: string): void {
  openLink(tellingId, tellingRevision, sourceId)
}

defineExpose({ write, link })
</script>

<template>
  <section aria-labelledby="reflections-title" data-reflections class="space-y-3">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h2 id="reflections-title" class="text-row font-semibold text-ink">我的感想</h2>
        <p class="mt-0.5 text-meta text-ink-3">
          {{ notes.length }} 条直接关联的记录<span v-if="targetKind === 'story'"> · 不包含只关联问题的记录</span>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" variant="outline" class="min-h-11 rounded-lg sm:min-h-8" @click="write()">
          <PenLine class="size-3.5" aria-hidden="true" />写一条记录
        </Button>
        <Button type="button" size="sm" variant="ghost" class="min-h-11 rounded-lg sm:min-h-8" @click="link()">
          <Link2 class="size-3.5" aria-hidden="true" />关联已有记录
        </Button>
      </div>
    </div>

    <div
      v-if="state.notice"
      role="status"
      class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-side px-3 py-2 text-meta text-ink-2"
    >
      <span>{{ state.notice }}</span>
      <Button
        v-if="state.lastCreatedHref"
        type="button"
        variant="ghost"
        size="sm"
        class="min-h-11 rounded-lg px-2 text-cap text-accent-brand sm:min-h-7"
        @click="go(state.lastCreatedHref)"
      >
        打开新记录
      </Button>
    </div>
    <p v-if="state.error && !state.dialog" role="alert" class="rounded-xl border border-brand/40 bg-paper px-3 py-2 text-meta text-brand">
      {{ state.error }}
    </p>

    <div v-if="!notes.length" class="rounded-2xl border border-dashed border-line bg-canvas/40 px-4 py-6 text-center">
      <p class="text-row font-medium text-ink">还没有关联感想</p>
      <p class="mx-auto mt-1 max-w-md text-meta text-ink-3">写一条新记录，或把已有记录关联到这里。</p>
    </div>

    <ul v-else role="list" class="space-y-2.5">
      <li
        v-for="note in notes"
        :key="`${note.targetKind}:${note.noteId}`"
        class="rounded-2xl border border-line bg-canvas p-3.5 shadow-xs"
      >
        <div class="flex items-start justify-between gap-2">
          <a
            :href="recordHref(note)"
            class="min-w-0 flex-1 break-words text-ui font-semibold text-ink hover:underline"
            @click.prevent="go(recordHref(note))"
          >
            {{ note.title || '无标题记录' }}
          </a>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-11 shrink-0 rounded-full px-2.5 text-cap text-ink-2 sm:min-h-7"
            @click="go(recordHref(note))"
          >
            打开记录
          </Button>
        </div>

        <p v-if="note.preview && note.preview !== note.title" class="mt-1 line-clamp-2 break-words text-meta text-ink-2">{{ note.preview }}</p>
        <template v-if="targetKind === 'story'">
          <div v-if="note.tellingId || note.sourceId || note.excerpt" class="mt-2 space-y-1 rounded-xl bg-side/70 px-2.5 py-2 text-meta text-ink-2">
            <p v-if="note.tellingId" class="break-words">
              固定讲述：{{ note.tellingTitle || '讲述' }} · 修订 {{ note.tellingRevision ?? '—' }}<span v-if="note.sourceVersion"> · {{ note.sourceVersion }}</span>
            </p>
            <p v-else class="break-words">{{ note.sourceId ? '固定出处' : '旧批注' }} · 未指定讲述<span v-if="note.sourceVersion"> · {{ note.sourceVersion }}</span></p>
            <p v-if="note.excerpt" class="text-excerpt leading-relaxed text-ink-2">“{{ note.excerpt }}”</p>
          </div>
          <p v-else class="mt-1.5 text-meta text-ink-3">普通关联 · 未指定讲述</p>
        </template>

        <template v-else>
          <Button type="button" variant="ghost" size="sm" :aria-expanded="state.expandedNoteId === note.noteId"
            class="min-h-11 rounded-lg px-2 text-meta text-accent-brand sm:min-h-7" @click="toggleNoteStories(note.noteId)">
            <Link2 class="size-3" aria-hidden="true" />{{ state.expandedNoteId === note.noteId ? '收起故事关联' : '关联故事' }}
          </Button>
          <RecordResearchPanel v-if="state.expandedNoteId === note.noteId" :note-id="note.noteId" :question-stories="questionStories ?? []" />
        </template>
      </li>
    </ul>

    <Dialog :open="state.dialog !== null" @update:open="handleDialogOpen">
      <DialogContent class="max-h-[90dvh] overflow-y-auto bg-paper sm:max-w-lg" :show-close-button="!state.busy">
        <template v-if="state.dialog === 'write'">
          <DialogHeader>
            <DialogTitle>{{ targetKind === 'story' ? '写一条感想' : '写一条记录' }}</DialogTitle>
            <DialogDescription>保存后可以在「全部记录」里继续编辑。</DialogDescription>
          </DialogHeader>
          <form class="space-y-3" @submit.prevent="submitWrite">
            <div v-if="targetKind === 'story'" class="space-y-2 rounded-xl border border-line bg-side/60 p-3">
              <p class="text-meta font-medium text-ink-2">可选：固定讲述修订与出处</p>
              <p v-if="state.anchorError || state.historyError" role="alert" class="text-meta text-brand">{{ state.anchorError || state.historyError }}</p>
              <div class="space-y-1">
                <span class="block text-cap text-ink-3">讲述修订</span>
                <AtelierSelect
                  :model-value="anchorValue"
                  :options="tellingOptions"
                  aria-label="选择讲述修订"
                  :disabled="state.busy || state.anchorLoading || state.historyLoading"
                  @update:model-value="setAnchorTelling(String($event))"
                />
              </div>
              <div class="space-y-1">
                <span class="block text-cap text-ink-3">出处摘录</span>
                <AtelierSelect
                  :model-value="state.anchor.sourceId"
                  :options="sourceOptions"
                  aria-label="选择出处摘录"
                  :disabled="!state.anchor.tellingId || state.busy || state.anchorLoading || state.historyLoading"
                  @update:model-value="setAnchorSource(String($event))"
                />
              </div>
              <div v-if="selectedSource" class="space-y-1 rounded-lg bg-paper px-2.5 py-2 text-meta text-ink-2">
                <p class="font-medium text-ink">
                  {{ selectedSource.title }}
                  <span class="ml-1 rounded-full bg-chip px-1.5 py-0.5 text-cap text-ink-2">{{ selectedSource.status === 'checked' ? '可核对' : '待查' }}</span>
                </p>
                <p class="text-cap text-ink-3">{{ sourceMeta(selectedSource) }}</p>
                <p class="text-excerpt leading-relaxed text-ink-2">“{{ selectedSource.excerpt || '尚未保存摘录' }}”</p>
              </div>
              <p class="text-cap text-ink-3">
                不选时只建立普通关联；固定后，之后修订讲述不会改变这条关联。
              </p>
            </div>

            <div class="space-y-1.5">
              <label for="reflection-title" class="block text-meta font-medium text-ink-2">标题（可选）</label>
              <Input
                id="reflection-title"
                v-model="state.writeTitle"
                maxlength="300"
                placeholder="记录标题"
                class="min-h-11 rounded-xl bg-side text-base sm:min-h-9 sm:text-ui"
              />
            </div>
            <div class="space-y-1.5">
              <label for="reflection-body" class="block text-meta font-medium text-ink-2">感想内容</label>
              <Textarea
                id="reflection-body"
                v-model="state.writeBody"
                rows="5"
                placeholder="此刻，你想到了什么？"
                class="min-h-32 rounded-xl bg-side text-base sm:text-ui"
              />
            </div>
            <p v-if="state.error" role="alert" class="text-meta text-brand">{{ state.error }}</p>
            <DialogFooter class="gap-2 sm:justify-end">
              <Button type="button" variant="ghost" class="min-h-11 rounded-full sm:min-h-9" :disabled="state.busy" @click="closeDialog">取消</Button>
              <Button type="submit" class="min-h-11 rounded-full px-5 sm:min-h-9" :disabled="state.busy || !state.writeBody.trim() || state.anchorLoading || state.historyLoading">
                {{ state.busy ? '正在保存…' : '保存记录' }}
              </Button>
            </DialogFooter>
          </form>
        </template>

        <template v-else-if="state.dialog === 'link'">
          <DialogHeader>
            <DialogTitle>关联已有记录</DialogTitle>
            <DialogDescription>原记录保持不变，只新增这条关联。</DialogDescription>
          </DialogHeader>
          <div class="space-y-3">
            <div v-if="targetKind === 'story'" class="space-y-2 rounded-xl border border-line bg-side/60 p-3">
              <p class="text-meta font-medium text-ink-2">可选：为新关联固定讲述修订与出处</p>
              <p v-if="state.anchorError || state.historyError" role="alert" class="text-meta text-brand">{{ state.anchorError || state.historyError }}</p>
              <div class="space-y-1">
                <span class="block text-cap text-ink-3">讲述修订</span>
                <AtelierSelect
                  :model-value="anchorValue"
                  :options="tellingOptions"
                  aria-label="选择讲述修订"
                  :disabled="state.busy || state.anchorLoading || state.historyLoading"
                  @update:model-value="setAnchorTelling(String($event))"
                />
              </div>
              <div class="space-y-1">
                <span class="block text-cap text-ink-3">出处摘录</span>
                <AtelierSelect
                  :model-value="state.anchor.sourceId"
                  :options="sourceOptions"
                  aria-label="选择出处摘录"
                  :disabled="!state.anchor.tellingId || state.busy || state.anchorLoading || state.historyLoading"
                  @update:model-value="setAnchorSource(String($event))"
                />
              </div>
              <div v-if="selectedSource" class="space-y-1 rounded-lg bg-paper px-2.5 py-2 text-meta text-ink-2">
                <p class="font-medium text-ink">{{ selectedSource.title }}</p>
                <p class="text-cap text-ink-3">{{ sourceMeta(selectedSource) }}</p>
                <p class="text-excerpt leading-relaxed text-ink-2">“{{ selectedSource.excerpt || '尚未保存摘录' }}”</p>
              </div>
              <p class="text-cap text-ink-3">
                本次勾选多条记录时，这组讲述与出处分别保存到每条新关系；之后可在各条记录中单独调整。
              </p>
            </div>

            <div class="space-y-1.5">
              <label for="reflection-link-search" class="block text-meta font-medium text-ink-2">筛选记录</label>
              <div class="relative">
                <Search class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                <Input
                  id="reflection-link-search"
                  v-model="state.linkQuery"
                  type="search"
                  placeholder="输入记得的几个字…"
                  class="min-h-11 rounded-xl bg-side pl-8 text-base sm:min-h-9 sm:text-meta"
                />
              </div>
            </div>

            <div class="scroll-sth max-h-60 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
              <p v-if="state.linkNotesState === 'loading' && !state.linkNotes.length" role="status" class="px-2 py-2 text-meta text-ink-3">
                正在读取记录…
              </p>
              <div v-else-if="state.linkNotesState === 'error'" role="alert" class="space-y-1.5 px-2 py-2 text-meta text-brand">
                <p>{{ state.linkNotesError }}</p>
                <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-lg sm:min-h-8" @click="loadLinkNotes(true)">重试</Button>
              </div>
              <p v-else-if="!availableLinkNotes.length" class="px-2 py-2 text-meta text-ink-3">
                {{ state.linkQuery.trim() ? '没有匹配的记录。' : '没有可关联的其他记录。可以先写一条新记录。' }}
              </p>
              <template v-else>
                <AtelierCheckbox
                  v-for="note in availableLinkNotes"
                  :key="note.noteId"
                  :model-value="state.linkSelected.includes(note.noteId)"
                  class="w-full items-start rounded-lg px-2 py-1.5 hover:bg-sel-paper"
                  :disabled="state.busy"
                  @update:model-value="toggleLinkNote(note.noteId)"
                >
                  <span class="min-w-0">
                    <span class="block truncate text-ui text-ink">{{ note.untitled ? (note.body.slice(0, 40) || '无标题记录') : note.title }}</span>
                    <span class="mt-0.5 line-clamp-2 block text-excerpt text-ink-3">{{ note.body }}</span>
                  </span>
                </AtelierCheckbox>
              </template>
            </div>
            <p class="text-cap text-ink-3">已勾选 {{ state.linkSelected.length }} 条。</p>
            <p v-if="state.error" role="alert" class="text-meta text-brand">{{ state.error }}</p>
            <DialogFooter class="gap-2 sm:justify-end">
              <Button type="button" variant="ghost" class="min-h-11 rounded-full sm:min-h-9" :disabled="state.busy" @click="closeDialog">取消</Button>
              <Button
                type="button"
                class="min-h-11 rounded-full px-5 sm:min-h-9"
                :disabled="state.busy || !state.linkSelected.length || state.anchorLoading || state.historyLoading"
                @click="submitLink"
              >
                {{ state.busy ? '正在保存…' : `关联所选（${state.linkSelected.length}）` }}
              </Button>
            </DialogFooter>
          </div>
        </template>
      </DialogContent>
    </Dialog>
  </section>
</template>
