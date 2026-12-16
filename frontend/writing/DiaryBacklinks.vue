<script setup lang="ts">
// 记录的编入情况（PRODUCT.md「记录」）：是否已编入故事，被哪些场景、候选稿或人物引用。
import { computed, onUnmounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { describe, callOperation, type OperationOutput } from '../api/invoke'
import { useRouter } from '../navigation/context'

import { projectTitle } from '../library/library'
import { workbenchHref } from '../router'

const props = defineProps<{ noteId: string; revision: number; refresh: number; projectId?: string }>()
const { navigate } = useRouter()

type Backlink = OperationOutput<'diary.backlinks'>['items'][number]
const kindLabel: Record<Backlink['kind'], string> = { scene: '场景', draft: '候选稿', character: '人物' }

const state = ref<'loading' | 'ready' | 'error'>('loading')
const items = ref<Backlink[]>([])
const next = ref<number>()
const fetching = ref(false)
const projects = computed(() => {
  const ids = new Set<string>()
  if (props.projectId) ids.add(props.projectId)
  for (const b of items.value) if (b.projectId && (b.adopted || (b.current && b.kind === 'scene'))) ids.add(b.projectId)
  return [...ids]
})
const error = ref('')
let ticket = 0
let disposed = false

async function load(offset = 0) {
  const mine = ++ticket
  if (!offset) {
    state.value = 'loading'
    items.value = []
    next.value = undefined
  }
  fetching.value = true
  error.value = ''
  try {
    const page = await callOperation('diary.backlinks', { noteId: props.noteId, limit: 20, offset })
    if (disposed || mine !== ticket) return
    items.value.push(...page.items)
    next.value = page.nextOffset
    state.value = 'ready'
  } catch (e) {
    if (disposed || mine !== ticket) return
    error.value = describe(e)
    if (!offset) state.value = 'error'
  } finally {
    if (mine === ticket) fetching.value = false
  }
}
watch(() => [props.noteId, props.revision, props.refresh], () => { void load() }, { immediate: true })
onUnmounted(() => { disposed = true })

const currentCount = computed(() => items.value.filter(item => item.current || item.adopted).length)
const summary = computed(() => currentCount.value
  ? `已编入故事 · 当前有 ${currentCount.value}${next.value ? '+' : ''} 处引用`
  : '以前引用过，现在的版本里已不再引用，算作还没编入。')
</script>

<template>
  <section data-record-backlinks aria-labelledby="record-backlinks-title" class="mt-8 border-t border-line pt-4 text-ui"
    :aria-busy="state === 'loading'" @click.stop @pointerdown.stop>
    <h2 id="record-backlinks-title" class="text-head font-semibold text-ink">编入情况</h2>
    <p v-if="state === 'loading'" class="mt-2 text-ink-3">正在读取…</p>
    <div v-else-if="state === 'error'" role="alert" class="mt-2 flex flex-wrap items-center gap-2">
      <p class="text-brand">{{ error }}</p>
      <Button type="button" variant="ghost" size="sm" @click="load()">重新读取</Button>
    </div>
    <p v-else-if="!items.length" class="mt-2 text-ink-2">还没编入故事。可直接点击上方「交给 AI」复制指令交给助手。</p>
    <template v-else>
      <p class="mt-2 text-ink-2">{{ summary }}</p>
      <ul role="list" class="mt-2 space-y-2">
        <li v-for="(b, i) in items" :key="`${b.kind}:${b.id}:${b.revision}:${i}`">
          <a :href="b.href" class="font-semibold text-ink-2 hover:underline" @click.prevent="navigate(b.href)">{{ b.title }}</a>
          <span class="ml-2 text-meta text-ink-3">{{ b.adopted ? '当前采用稿' : kindLabel[b.kind] }} · 修订 {{ b.revision }} · 引用记录第 {{ b.recordRevision }} 版{{ b.current || b.adopted ? '' : ' · 旧版本' }}</span>
          <p v-if="b.excerpt" class="mt-0.5 break-words text-ink-2">「{{ b.excerpt }}」</p>
        </li>
      </ul>
      <p v-if="error" role="alert" class="text-meta text-brand">{{ error }}</p>
      <Button v-if="next" variant="ghost" :disabled="fetching" @click="load(next)">更多引用</Button>
    </template>
    <p v-for="id in projects" :key="id" class="mt-3 break-words text-meta text-ink-2">
      <a :href="workbenchHref(id, 'export')" class="underline" @click.prevent="navigate(workbenchHref(id, 'export'))">查看《{{ projectTitle(id) ?? '作品' }}》导出</a>
      · 故事包收录归属记录的最新版，以及章节内当前场景和采用稿引用的指定版本。
    </p>
  </section>
</template>
