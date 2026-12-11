<script setup lang="ts">
// 记录的编入情况（PRODUCT.md「记录」）：是否已编入故事，被哪些场景、候选稿或人物引用。
import { computed, inject, onUnmounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { describe, invoke } from '../api/invoke'

const props = defineProps<{ noteId: string; revision: number }>()
const navigate = inject<(path: string) => void>('navigate')!

type Backlink = {
  kind: 'scene' | 'draft' | 'character'; id: string; revision: number; title: string; href: string
  recordRevision: number; excerpt?: string; current: boolean
}
const kindLabel: Record<Backlink['kind'], string> = { scene: '场景', draft: '候选稿', character: '人物' }

const state = ref<'loading' | 'ready' | 'error'>('loading')
const items = ref<Backlink[]>([])
const more = ref(false)
const error = ref('')
let ticket = 0
let disposed = false

async function load() {
  const mine = ++ticket
  state.value = 'loading'
  try {
    const page = await invoke<{ items: Backlink[]; nextOffset?: number }>('diary.backlinks', { noteId: props.noteId, limit: 20 })
    if (disposed || mine !== ticket) return
    items.value = page.items; more.value = page.nextOffset !== undefined; state.value = 'ready'
  } catch (e) {
    if (disposed || mine !== ticket) return
    error.value = describe(e); state.value = 'error'
  }
}
watch(() => [props.noteId, props.revision], () => { void load() }, { immediate: true })
onUnmounted(() => { disposed = true })

const currentCount = computed(() => items.value.filter(item => item.current).length)
const summary = computed(() => currentCount.value
  ? `已编入故事 · 当前有 ${currentCount.value}${more.value ? '+' : ''} 处引用`
  : '以前引用过，现在的版本里已不再引用，算作还没编入。')
</script>

<template>
  <section data-record-backlinks aria-labelledby="record-backlinks-title" class="mt-12 border-t border-line pt-5 text-ui"
    :aria-busy="state === 'loading'" @click.stop @pointerdown.stop>
    <h2 id="record-backlinks-title" class="text-head font-semibold text-ink">编入情况</h2>
    <p v-if="state === 'loading'" class="mt-2 text-ink-3">正在读取…</p>
    <div v-else-if="state === 'error'" role="alert" class="mt-2 flex flex-wrap items-center gap-2">
      <p class="text-brand">{{ error }}</p>
      <Button type="button" variant="ghost" size="sm" @click="load">重新读取</Button>
    </div>
    <p v-else-if="!items.length" class="mt-2 text-ink-2">还没编入故事。可以在首页「今天」复制指令交给助手。</p>
    <template v-else>
      <p class="mt-2 text-ink-2">{{ summary }}</p>
      <ul role="list" class="mt-2 space-y-2">
        <li v-for="b in items" :key="`${b.kind}:${b.id}:${b.revision}`">
          <a :href="b.href" class="font-semibold text-ink-2 hover:underline" @click.prevent="navigate(b.href)">{{ b.title }}</a>
          <span class="ml-2 text-meta text-ink-3">{{ kindLabel[b.kind] }} · 修订 {{ b.revision }} · 引用记录第 {{ b.recordRevision }} 版{{ b.current ? '' : ' · 旧版本' }}</span>
          <p v-if="b.excerpt" class="mt-0.5 break-words text-ink-2">「{{ b.excerpt }}」</p>
        </li>
      </ul>
      <p v-if="more" class="mt-2 text-meta text-ink-3">只列出最近的 20 处。</p>
    </template>
  </section>
</template>
