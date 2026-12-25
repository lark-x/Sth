<script setup lang="ts">
// 手机端「今天」上半区速记弹层：输入区贴近视口顶部，避开 iOS PWA 软键盘弹起时的遮挡与跳动。
import { nextTick, ref, watch } from 'vue'
import { kButton } from 'konsta/vue'
import { CheckIcon as IconCheck, ChevronDownIcon as IconChevronDown } from '@/components/icons/solar'
import { KONSTA_ACCENT_BUTTON_COLORS } from '../components/atelier/konsta-colors'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

const open = defineModel<boolean>('open', { default: false })
const draft = defineModel<string>('draft', { default: '' })

const props = defineProps<{
  meta: { title: string; diaryDate: string; tags: string; projectId: string }
  metaSummary: string
  tagError: string
  saving: boolean
  saveError: string
  projects: ReadonlyArray<{ projectId: string; title: string }>
}>()

const emit = defineEmits<{
  save: []
  clear: []
}>()

const metaExpanded = ref(false)
const textareaWrap = ref<HTMLElement>()

watch(open, isOpen => {
  if (isOpen) {
    metaExpanded.value = Boolean(props.tagError)
    void nextTick(() => {
      textareaWrap.value?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true })
    })
  }
})

watch(() => props.tagError, err => {
  if (err && open.value) metaExpanded.value = true
})

function onKeydown(event: KeyboardEvent) {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    emit('save')
  }
}

function focusComposer(event: Event) {
  event.preventDefault()
  textareaWrap.value?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true })
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      :show-close-button="false"
      data-upper-composer
      data-today-composer
      class="fixed inset-x-0 top-0 left-0 right-0 z-50 mx-auto flex max-h-[min(62dvh,calc(var(--visible-height,100dvh)-0.75rem))] w-full max-w-xl translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-none rounded-b-[28px] border-x-0 border-t-0 border-b border-line bg-reading-paper p-0 pt-safe shadow-[var(--shadow-sheet)]"
      @open-auto-focus="focusComposer"
      @close-auto-focus.prevent
    >
      <header class="flex min-h-13 shrink-0 items-center justify-between gap-2 border-b border-line/70 px-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="min-h-11 rounded-full px-3 text-row text-ink-2"
          @click="open = false"
        >
          取消
        </Button>
        <DialogTitle class="min-w-0 truncate text-head font-semibold text-ink">速记</DialogTitle>
        <k-button
          inline
          small
          rounded
          :colors="KONSTA_ACCENT_BUTTON_COLORS"
          class="min-h-9 shrink-0 px-4 font-semibold"
          :disabled="saving || !draft.trim()"
          @click="emit('save')"
        >
          {{ saving ? '保存中…' : '记下' }}
        </k-button>
      </header>
      <DialogDescription class="sr-only">写下速记内容并可选填写标题、日期、标签与归属作品。</DialogDescription>

      <div class="scroll-sth min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">
        <div v-if="saveError" role="alert" class="flex items-center gap-2 rounded-xl bg-brand/8 px-3 py-2">
          <p class="min-w-0 flex-1 text-meta text-brand">{{ saveError }}</p>
          <Button type="button" variant="ghost" size="sm" class="min-h-9 shrink-0 rounded-full px-3 text-accent-brand" :disabled="saving" @click="emit('save')">
            重试
          </Button>
        </div>

        <div ref="textareaWrap">
          <label for="today-note-input" class="sr-only">随手记一笔</label>
          <Textarea
            id="today-note-input"
            v-model="draft"
            rows="4"
            enterkeyhint="enter"
            placeholder="随手记一笔…"
            class="max-h-48 min-h-28 w-full resize-none rounded-none border-0 bg-transparent px-0 py-0 text-body leading-7 shadow-none focus-visible:ring-0"
            @keydown="onKeydown"
          />
        </div>

        <div class="flex items-center gap-2 border-t border-line/70 pt-2.5">
          <button
            type="button"
            class="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-line/70 bg-canvas px-3 text-left text-meta transition active:bg-sel-paper focus-visible:outline-2 focus-visible:outline-ring"
            :aria-expanded="metaExpanded"
            aria-label="速记选项"
            @click="metaExpanded = !metaExpanded"
          >
            <span class="min-w-0 flex-1 truncate" :class="metaSummary ? 'text-ink' : 'text-ink-3'">
              {{ metaSummary || '添加标题、日期、作品或标签' }}
            </span>
            <IconChevronDown
              class="size-4 shrink-0 text-ink-3 transition-transform duration-200"
              :class="metaExpanded && 'rotate-180'"
              aria-hidden="true"
            />
          </button>
          <Button
            v-if="draft.trim() || metaSummary"
            type="button"
            variant="ghost"
            size="sm"
            class="min-h-10 shrink-0 rounded-xl px-2.5 text-meta text-ink-3"
            :disabled="saving"
            @click="emit('clear')"
          >
            清空
          </Button>
        </div>

        <div v-if="metaExpanded" class="space-y-3 pb-1">
          <div class="ios-group ios-list">
            <label class="flex min-h-11 items-center gap-3 px-3.5 py-1">
              <span class="w-11 shrink-0 text-meta font-medium text-ink-2">标题</span>
              <Input v-model="meta.title" maxlength="300" placeholder="可选" class="min-w-0 flex-1 border-0 bg-transparent px-0 text-field shadow-none focus-visible:ring-0" />
            </label>
            <label class="flex min-h-11 items-center gap-3 px-3.5 py-1">
              <span class="w-11 shrink-0 text-meta font-medium text-ink-2">日期</span>
              <Input v-model="meta.diaryDate" type="date" class="min-w-0 flex-1 border-0 bg-transparent px-0 text-field shadow-none focus-visible:ring-0" />
            </label>
            <label class="flex min-h-11 items-center gap-3 px-3.5 py-1">
              <span class="w-11 shrink-0 text-meta font-medium text-ink-2">标签</span>
              <Input v-model="meta.tags" maxlength="800" placeholder="用逗号分隔，可选" class="min-w-0 flex-1 border-0 bg-transparent px-0 text-field shadow-none focus-visible:ring-0" />
            </label>
          </div>
          <p v-if="tagError" role="alert" class="px-1 text-meta text-brand">{{ tagError }}</p>
          <fieldset class="space-y-1.5">
            <legend class="px-1 text-meta font-medium text-ink-3">归属作品</legend>
            <div class="ios-group ios-list max-h-40 overflow-y-auto">
              <button
                type="button"
                class="flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-row transition active:bg-chip"
                :class="!meta.projectId && 'bg-accent-brand-soft/45'"
                @click="meta.projectId = ''"
              >
                <span class="min-w-0 flex-1 truncate">未归属</span>
                <IconCheck v-if="!meta.projectId" class="size-4 shrink-0 text-accent-brand" aria-hidden="true" />
              </button>
              <button
                v-for="project in projects"
                :key="project.projectId"
                type="button"
                class="flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-row transition active:bg-chip"
                :class="meta.projectId === project.projectId && 'bg-accent-brand-soft/45'"
                @click="meta.projectId = project.projectId"
              >
                <span class="min-w-0 flex-1 truncate">{{ project.title }}</span>
                <IconCheck v-if="meta.projectId === project.projectId" class="size-4 shrink-0 text-accent-brand" aria-hidden="true" />
              </button>
            </div>
          </fieldset>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
