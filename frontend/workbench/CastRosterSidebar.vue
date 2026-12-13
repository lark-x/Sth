<script setup lang="ts">
// 人物与地点侧栏：角色/设定页签切换、关系图谱入口、检索过滤、跨作品切换与新建草稿列表。
import { Plus } from '@lucide/vue'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { assetContentHref } from '../api/assets'
import CastMap from './CastMap.vue'
import type { CastEditor, CastKind } from './cast-store'

export interface RosterRow {
  id: string
  name: string
  preview: string
  kind: string
  personal: boolean
  portrait?: string
  missingVisual: boolean
}

const props = defineProps<{
  uid: string
  projectId: string
  detailShown: boolean
  embedded?: boolean
  tab: CastKind
  counts: { character: number; entity: number }
  nodes: Array<{ id: string; name: string; kind: CastKind }>
  roster: RosterRow[]
  newDrafts: CastEditor[]
  selectedKey: string
  activeEditorId?: string
  activeEditorKind?: CastKind
  listLoading: boolean
  listError: string
  mediaErrors: Record<string, boolean>
}>()

const query = defineModel<string>('query', { default: '' })
const includePersonal = defineModel<boolean>('includePersonal', { default: false })

const emit = defineEmits<{
  switchTab: [kind: CastKind]
  createItem: []
  selectCached: [editor: CastEditor]
  selectItem: [kind: CastKind, id: string]
  reloadRoster: []
}>()
</script>

<template>
  <aside
    aria-label="作品角色与设定名单"
    :class="[
      embedded
        ? 'flex min-h-0 w-full flex-col'
        : 'w-full shrink-0 flex-col overflow-hidden bg-canvas p-4 pb-24 lg:w-72 lg:border-r lg:border-line lg:bg-side/70 lg:pb-4',
      embedded || !detailShown ? 'flex' : 'hidden lg:flex',
    ]"
  >
    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-cap font-semibold tracking-wide text-ink-3" :class="!embedded ? 'text-row font-semibold text-ink' : ''">人物与地点</h2>
      <div class="flex items-center gap-1">
        <CastMap :key="projectId" :project-id="projectId" :nodes="nodes" :selected="activeEditorId" @select="(k, id) => emit('selectItem', k, id)" />
        <Button type="button" variant="default" size="sm" class="rounded-full text-meta" @click="emit('createItem')">
          <Plus class="size-3.5" aria-hidden="true" />{{ tab === 'character' ? '新建角色' : '新建设定' }}
        </Button>
      </div>
    </div>

    <div role="group" aria-label="名单类型" class="atelier-seg flex">
      <Button
        v-for="kind in (['character', 'entity'] as const)"
        :key="kind"
        type="button"
        variant="ghost"
        size="sm"
        class="h-auto min-h-11 min-w-0 flex-1 whitespace-normal rounded-lg px-2 text-meta sm:min-h-7"
        :class="tab === kind ? 'bg-paper font-semibold text-ink shadow-xs' : 'text-ink-2 hover:bg-transparent'"
        :aria-pressed="tab === kind"
        @click="emit('switchTab', kind)"
      >
        {{ kind === 'character' ? '角色' : '地点与物品' }} ({{ counts[kind] }})
      </Button>
    </div>

    <search class="mt-2.5 space-y-1">
      <label :for="`${uid}-search`" class="sr-only">搜索{{ tab === 'character' ? '角色' : '设定' }}</label>
      <Input :id="`${uid}-search`" v-model="query" type="search" maxlength="500" autocomplete="off" :placeholder="`搜索${tab === 'character' ? '角色' : '设定'}…`" class="h-11 rounded-xl bg-paper text-body sm:h-8 sm:text-ui coarse:h-11" />
    </search>
    <label :for="`${uid}-personal`" class="mt-1.5 flex min-h-11 cursor-pointer items-center gap-2 text-meta text-ink-3 sm:min-h-8">
      <input :id="`${uid}-personal`" v-model="includePersonal" type="checkbox" class="size-4 accent-primary" />包含个人跨作品
    </label>

    <p v-if="listLoading" role="status" class="py-3 text-ui text-ink-2">正在读取名单…</p>
    <div v-if="listError" class="space-y-2 py-3">
      <p role="alert" class="text-ui text-brand">{{ listError }}</p>
      <Button type="button" variant="outline" size="sm" class="rounded-full text-ui" @click="emit('reloadRoster')">重新读取名单</Button>
    </div>

    <ul aria-label="可审阅条目" class="scroll-sth mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
      <li v-for="draft in newDrafts" :key="draft.key">
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-ring"
          :class="selectedKey === draft.key ? 'bg-paper shadow-xs ring-1 ring-line' : 'hover:bg-sel-side'"
          :aria-pressed="selectedKey === draft.key"
          @click="emit('selectCached', draft)"
        >
          <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-brand-soft text-ui font-semibold text-primary">
            {{ (draft.form.name || '新').slice(0, 1) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-ui font-medium text-ink">{{ draft.form.name || (draft.kind === 'character' ? '未命名角色' : '未命名设定') }}</span>
            <span class="block text-meta text-brand">未保存草稿</span>
          </span>
        </button>
      </li>
      <li v-for="item in roster" :key="item.id">
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-ring"
          :class="[
            activeEditorId === item.id && activeEditorKind === tab ? 'bg-paper shadow-xs ring-1 ring-line' : 'hover:bg-sel-side',
            !embedded && !(activeEditorId === item.id && activeEditorKind === tab) ? 'bg-paper/70 lg:bg-transparent' : '',
          ]"
          :aria-pressed="activeEditorId === item.id && activeEditorKind === tab"
          @click="emit('selectItem', tab, item.id)"
        >
          <img
            v-if="item.portrait && !mediaErrors[item.portrait]"
            :src="assetContentHref(item.portrait)"
            alt=""
            loading="lazy"
            class="size-10 shrink-0 rounded-xl border border-line object-cover"
            @error="mediaErrors[item.portrait] = true"
          />
          <span v-else class="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-side text-ui font-semibold text-ink-2">
            {{ item.name.slice(0, 1) || '？' }}
          </span>
          <span class="min-w-0 flex-1 space-y-0.5">
            <span class="block truncate text-ui font-semibold text-ink">{{ item.name }}</span>
            <span class="block truncate text-meta text-ink-3">
              {{ item.kind ? `${item.kind} · ` : '' }}{{ item.preview || '尚未填写简介' }}
            </span>
          </span>
        </button>
      </li>
    </ul>

    <p v-if="!listLoading && !listError && !roster.length && !newDrafts.length" class="py-4 text-ui text-ink-3">
      {{ query ? '没有匹配内容，试试其他关键词。' : tab === 'character' ? '这个作品还没有角色，从新建角色开始。' : '这个作品还没有地点或物品，从新建设定开始。' }}
    </p>
  </aside>
</template>
