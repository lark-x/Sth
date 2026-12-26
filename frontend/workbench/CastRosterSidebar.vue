<script setup lang="ts">
// 人物与地点侧栏：角色/设定页签切换、关系图谱入口、检索过滤、跨作品切换与新建草稿列表。
import { PlusIcon as Plus, MagnifyingGlassIcon, ChevronRightIcon } from '@/components/icons'
import { AtelierCheckbox, AtelierSegmented } from '../components/atelier'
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
    :class="
      embedded
        ? 'flex min-h-0 w-full flex-col'
        : 'mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-hidden bg-paper px-4 pt-3 pb-[env(safe-area-inset-bottom,0px)] sm:px-8'
    "
  >
    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
      <h2 v-if="embedded" class="text-meta font-semibold text-ink-2">人物与地点</h2>
      <div class="flex items-center gap-2" :class="!embedded && 'w-full justify-between'">
        <CastMap :key="projectId" :project-id="projectId" :nodes="nodes" :selected="activeEditorId" @select="(k, id) => emit('selectItem', k, id)" />
        <Button type="button" variant="default" size="sm" class="min-h-11 rounded-xl text-ui md:min-h-8 md:rounded-lg md:text-meta" @click="emit('createItem')">
          <Plus class="size-3.5" aria-hidden="true" />{{ tab === 'character' ? '新建角色' : '新建设定' }}
        </Button>
      </div>
    </div>

    <AtelierSegmented
      :model-value="tab"
      aria-label="名单类型"
      size="xs"
      full-width
      :options="[
        { value: 'character', label: '角色', badge: counts.character || undefined },
        { value: 'entity', label: '地点与物品', badge: counts.entity || undefined },
      ] as const"
      @update:model-value="emit('switchTab', $event)"
    />

    <div role="search" class="relative mt-2.5">
      <MagnifyingGlassIcon class="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
      <label :for="`${uid}-search`" class="sr-only">搜索{{ tab === 'character' ? '角色' : '设定' }}</label>
      <Input :id="`${uid}-search`" v-model="query" type="search" maxlength="500" autocomplete="off" :placeholder="`搜索${tab === 'character' ? '角色' : '设定'}`" class="h-11 rounded-xl bg-paper pl-10 md:h-9 coarse:h-11" />
    </div>
    <div class="mt-1.5">
      <AtelierCheckbox :id="`${uid}-personal`" v-model="includePersonal" label="包含跨作品共享的条目" />
    </div>

    <p v-if="listLoading" role="status" class="py-3 text-ui text-ink-2">正在读取名单…</p>
    <div v-if="listError" class="space-y-2 py-3">
      <p role="alert" class="text-ui text-brand">{{ listError }}</p>
      <Button type="button" variant="outline" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" @click="emit('reloadRoster')">重新读取名单</Button>
    </div>

    <ul v-if="roster.length || newDrafts.length" aria-label="可审阅条目" class="scroll-sth mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 max-md:divide-y max-md:divide-line md:space-y-1.5 md:pr-0.5">
      <li v-for="draft in newDrafts" :key="draft.key">
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-3 rounded-xl px-1 py-3.5 text-left transition md:px-2.5 md:py-2 focus-visible:outline-2 focus-visible:outline-ring"
          :class="selectedKey === draft.key ? 'bg-accent-brand-soft' : 'hover:bg-sel-side'"
          :aria-pressed="selectedKey === draft.key"
          @click="emit('selectCached', draft)"
        >
          <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-brand-soft text-ui font-semibold text-accent-brand">
            {{ (draft.form.name || '新').slice(0, 1) }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-row font-semibold text-ink">{{ draft.form.name || (draft.kind === 'character' ? '未命名角色' : '未命名设定') }}</span>
            <span class="block text-meta text-brand">未保存草稿</span>
          </span>
        </button>
      </li>
      <li v-for="item in roster" :key="item.id">
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-3 rounded-xl px-1 py-3.5 text-left transition md:px-2.5 md:py-2 focus-visible:outline-2 focus-visible:outline-ring"
          :class="[
            activeEditorId === item.id && activeEditorKind === tab ? 'bg-accent-brand-soft' : 'hover:bg-sel-side',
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
            <span class="block truncate text-row font-semibold text-ink">{{ item.name }}</span>
            <span v-if="item.kind || item.preview" class="line-clamp-2 text-excerpt text-ink-2 [overflow-wrap:anywhere]">
              {{ [item.kind, item.preview].filter(Boolean).join(' · ') }}
            </span>
          </span>
          <ChevronRightIcon v-if="!embedded" class="size-5 shrink-0 text-ink-3" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <p v-if="!listLoading && !listError && !roster.length && !newDrafts.length" class="border-t border-line py-8 text-center text-ui text-ink-3">
      {{ query ? '没有匹配内容，试试其他关键词。' : tab === 'character' ? '这个作品还没有角色，从新建角色开始。' : '这个作品还没有地点或物品，从新建设定开始。' }}
    </p>
  </aside>
</template>
