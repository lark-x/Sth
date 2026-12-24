<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  ChevronDownIcon as ChevronDown,
  Squares2X2Icon as FolderTree,
  Square3Stack3DIcon as Layers,
  PlusIcon as Plus,
  XMarkIcon as X,
} from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { LIBRARY } from '../library/library'
import LastEditor from '../writing/LastEditor.vue'
import { editRecordDraft, RECORDS } from './store'

const props = defineProps<{
  desktop: boolean
  activeRecordProjectId: string
  activeRecordTags: readonly string[]
  currentRecordScopeLabel: string
  resetKey: string
}>()

const emit = defineEmits<{
  changeProject: [scope: string]
  addTag: [tag: string]
  removeTag: [tag: string]
  openRelations: []
}>()

const tagInputOpen = ref(false)
const tagDraft = ref('')

watch(
  () => props.resetKey,
  () => {
    tagInputOpen.value = false
    tagDraft.value = ''
  },
)

function submitTag() {
  const next = tagDraft.value.trim()
  if (!next) return
  emit('addTag', next)
  tagDraft.value = ''
  tagInputOpen.value = false
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 md:border-b md:border-line md:pb-3">
    <LastEditor v-if="desktop && RECORDS.loaded" kind="diary" :id="RECORDS.loaded.noteId" :revision="RECORDS.loaded.revision" compact />

    <div class="flex w-full items-center gap-3 md:w-auto">
      <label for="record-date" class="shrink-0 text-row text-ink-2 md:sr-only">日期</label>
      <Input
        id="record-date"
        :model-value="RECORDS.diaryDate"
        :readonly="RECORDS.readonly"
        placeholder="填写日期"
        class="h-11 flex-1 rounded-lg md:w-32 md:flex-auto border-transparent bg-chip/65 px-2.5 text-base text-ink-2 shadow-none transition-colors hover:border-line focus-visible:border-input focus-visible:bg-paper sm:h-7 sm:text-meta"
        @update:model-value="editRecordDraft({ diaryDate: String($event) })"
      />
    </div>

    <DropdownMenu v-if="!RECORDS.readonly" :modal="false">
      <DropdownMenuTrigger as-child>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="设置记录归属作品"
          :disabled="RECORDS.organizing"
          class="min-h-11 max-w-full rounded-lg bg-side/70 px-2.5 text-meta font-normal text-ink-2 sm:min-h-7"
        >
          <FolderTree class="size-3.5 text-ink-3" aria-hidden="true" />
          <span class="truncate">归属：{{ currentRecordScopeLabel }}</span>
          <ChevronDown class="size-3 text-ink-3" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-56 rounded-xl bg-paper">
        <DropdownMenuRadioGroup
          :model-value="activeRecordProjectId"
          aria-label="选择归属作品"
          @update:model-value="emit('changeProject', String($event))"
        >
          <DropdownMenuRadioItem value="">通用脑洞池（不绑作品）</DropdownMenuRadioItem>
          <DropdownMenuRadioItem v-for="project in LIBRARY.projects" :key="project.projectId" :value="project.projectId">
            {{ project.title }}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
    <span v-else-if="activeRecordProjectId" class="rounded-lg bg-chip px-2.5 py-0.5 text-meta text-ink-2">
      归属：{{ currentRecordScopeLabel }}
    </span>

    <template v-for="tag in activeRecordTags" :key="tag">
      <Button
        v-if="!RECORDS.readonly"
        type="button"
        variant="ghost"
        size="sm"
        :aria-label="`移除标签：${tag}`"
        title="点击移除标签"
        :disabled="RECORDS.organizing"
        class="min-h-11 max-w-full rounded-lg bg-accent-brand-soft/60 px-2.5 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft sm:min-h-7"
        @click="emit('removeTag', tag)"
      >
        <span class="truncate">#{{ tag }}</span>
        <X class="size-3 opacity-75" aria-hidden="true" />
      </Button>
      <span v-else class="rounded-lg bg-chip px-2.5 py-0.5 text-meta text-ink-2">#{{ tag }}</span>
    </template>

    <form v-if="tagInputOpen && !RECORDS.readonly" class="inline-flex max-w-full items-center gap-1" @submit.prevent="submitTag">
      <Input
        v-model="tagDraft"
        maxlength="40"
        aria-label="输入标签名"
        placeholder="输入标签后回车"
        class="min-h-11 w-36 min-w-0 rounded-lg bg-side px-2.5 text-base sm:min-h-7 sm:text-meta"
      />
      <Button type="submit" size="sm" class="min-h-11 rounded-lg px-3 text-meta sm:min-h-7" :disabled="!tagDraft.trim() || RECORDS.organizing">
        添加
      </Button>
      <Button type="button" variant="ghost" size="sm" aria-label="取消添加标签" class="min-h-11 rounded-lg px-2 text-meta sm:min-h-7" @click="tagInputOpen = false; tagDraft = ''">
        取消
      </Button>
    </form>
    <Button
      v-else-if="!RECORDS.readonly"
      type="button"
      variant="ghost"
      size="sm"
      class="min-h-11 rounded-lg px-2 text-meta text-ink-3 hover:text-ink sm:min-h-7"
      @click="tagInputOpen = true"
    >
      <Plus class="size-3.5" aria-hidden="true" />标签
    </Button>

    <Button
      v-for="cluster in RECORDS.related?.clusters ?? []"
      :key="cluster.clusterId"
      type="button"
      variant="ghost"
      size="sm"
      class="min-h-11 max-w-full rounded-lg bg-chip px-2.5 text-meta text-ink-2 hover:text-ink sm:min-h-7"
      @click="emit('openRelations')"
    >
      <Layers class="size-3.5 text-ink-3" aria-hidden="true" /><span class="truncate">{{ cluster.title }}</span>
    </Button>
  </div>

  <p v-if="RECORDS.organizeError" role="alert" class="text-meta text-brand">{{ RECORDS.organizeError }}</p>
</template>
