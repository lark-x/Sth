<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import { ArrowLeft, Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { S } from '../writing/store'
import { GENERATION, loadPlans, loadRequirements, loadTemplates } from './store'

const props = defineProps<{ kind: 'template' | 'requirement' | 'plan' }>()
const navigate = inject<(path: string) => void>('navigate', (path: string) => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')) })
const returnToLibrary = inject<() => void>('domainEscape', () => { S.focus = 'lib' })

const title = computed(() => props.kind === 'template' ? '内容模板' : props.kind === 'requirement' ? '写作要求' : '生成计划')
const list = computed(() => props.kind === 'template' ? GENERATION.templates : props.kind === 'requirement' ? GENERATION.requirements : GENERATION.plans)
const idOf = (item: unknown) => String((item as Record<string, unknown>)[`${props.kind}Id`] ?? '')
const rowKey = (item: unknown) => `${props.kind}:${idOf(item)}`
// 没有选中行时回第一行：与 data-current/roving tabindex 配套的键盘起点（不能引用下方才声明的 state）
watch(list, value => { if (!value.some(x => rowKey(x) === GENERATION.selected)) GENERATION.selected = value[0] ? rowKey(value[0]) : null }, { immediate: true })
const state = computed(() => props.kind === 'template' ? GENERATION.templatesState : props.kind === 'requirement' ? GENERATION.requirementsState : GENERATION.plansState)
const error = computed(() => props.kind === 'template' ? GENERATION.templatesError : props.kind === 'requirement' ? GENERATION.requirementsError : GENERATION.plansError)

function load() {
  if (props.kind === 'template') return loadTemplates(true)
  if (props.kind === 'requirement') return loadRequirements(true)
  return loadPlans(true)
}
function href(id: string) {
  const base = props.kind === 'template' ? '/templates' : props.kind === 'requirement' ? '/writing-requirements' : '/generation-plans'
  return `${base}/${encodeURIComponent(id)}`
}
function createHref() {
  return props.kind === 'template' ? '/templates/new' : props.kind === 'requirement' ? '/writing-requirements/new' : '/generation-plans/new'
}
function pick(id: string) {
  GENERATION.selected = `${props.kind}:${id}`
  navigate(href(id))
}

watch(() => props.kind, () => { void load().catch(() => { /* 错误状态由模板展示 */ }) }, { immediate: true })
</script>

<template>
  <section data-col="editor" class="flex h-full flex-col bg-paper">
    <header class="flex h-[52px] flex-none items-end px-5 pb-1">
      <Button variant="ghost" size="icon-sm" aria-label="返回资料库" class="-ml-2 mr-1 flex-none text-ink-2 md:hidden" @click="returnToLibrary()"><ArrowLeft class="size-4" /></Button>
      <h2 class="page-title truncate">{{ title }}</h2>
      <span data-count class="ml-2 flex-none text-ui text-ink-3">{{ list.length }}</span>
      <span class="ml-auto flex-none">
        <Button variant="ghost" size="sm" class="h-11 text-ui text-ink-2 sm:h-8" as="a" :href="createHref()" @click.prevent="navigate(createHref())"><Plus class="size-4" />新建</Button>
      </span>
    </header>

    <ScrollArea class="min-h-0 flex-1">
      <p v-if="state === 'loading' && !list.length" role="status" class="px-5 py-4 text-ui text-ink-3">正在读取…</p>
      <div v-else-if="state === 'error'" class="px-5 py-4 text-ui text-ink-2">
        <p>{{ title }}没有读出来。</p>
        <p class="mt-1 text-meta text-ink-3">{{ error }}</p>
        <Button variant="ghost" size="sm" class="-ml-2.5 mt-1 text-ink" @click="load()">重试</Button>
      </div>
      <p v-else-if="!list.length" class="px-5 py-4 text-ui text-ink-3">还没有{{ title }}。</p>
      <div v-else role="listbox" :aria-label="title" class="pb-8">
        <a
          v-for="item in list" :key="idOf(item)"
          :href="href(idOf(item))"
          role="option" data-nav
          :aria-selected="GENERATION.selected === rowKey(item)"
          :data-current="GENERATION.selected === rowKey(item)"
          :tabindex="GENERATION.selected === rowKey(item) ? 0 : -1"
          :class="cn('relative mx-2 block min-h-11 cursor-default rounded-md px-3.5 py-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/45 sm:min-h-0 coarse:min-h-11',
            GENERATION.selected === rowKey(item) ? (S.focus === 'editor' ? 'bg-sel-paper-strong' : 'bg-sel-paper') : 'hover:bg-sel-paper/60')"
          @click.prevent="pick(idOf(item))"
        >
          <h3 class="truncate text-row font-semibold">{{ item.title }}</h3>
          <p class="mt-0.5 text-excerpt text-ink-2">修订 {{ item.revision }}</p>
        </a>
      </div>
    </ScrollArea>
  </section>
</template>
