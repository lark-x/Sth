<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from '../navigation/context'
import type { GenerationDetail } from './generation-types'

const props = defineProps<{ detail: GenerationDetail }>()
const { navigate } = useRouter()

const statusLabel = computed(() => {
  const s = props.detail.status
  return s === 'prepared'
    ? '已备好'
    : s === 'queued'
      ? '排队中'
      : s === 'running'
        ? '生成中'
        : s === 'succeeded'
          ? '已完成'
          : s === 'failed'
            ? '失败'
            : s === 'uncertain'
              ? '结果未确认'
              : '已取消'
})
const statusChip = computed(() => (props.detail.status === 'uncertain' ? 'text-brand' : 'text-ink-2'))
function go(href: string) {
  navigate(href)
}
</script>

<template>
  <div class="mx-auto max-w-[36em] space-y-5">
    <div>
      <h2 class="text-head font-semibold">{{ detail.title }}</h2>
      <p class="mt-1 text-meta text-ink-3">{{ detail.mode === 'current-chat' ? '当前对话' : '委托' }} · 创建于 {{ detail.createdAt }}<template v-if="detail.finishedAt"> · 完成于 {{ detail.finishedAt }}</template></p>
    </div>

    <div class="rounded-md border border-line p-3 text-ui">
      <p>状态：<span class="font-semibold" :class="statusChip">{{ statusLabel }}</span></p>
      <p v-if="detail.plan" class="mt-1 text-ink-2">方案：{{ detail.plan.title }} · 修订 {{ detail.plan.revision }}</p>
    </div>

    <div v-if="detail.error" role="alert" class="rounded-md border border-brand/30 bg-brand/5 p-3 text-ui text-ink-2">
      {{ detail.error.message }}
    </div>

    <div class="flex gap-2 text-ui">
      <a :href="detail.href" class="text-ink underline" @click.prevent="go(detail.href)">详情</a>
      <a :href="`${detail.href}/prompt`" class="text-ink underline" @click.prevent="go(`${detail.href}/prompt`)">提示词</a>
      <a v-if="detail.result" :href="detail.result.href" class="text-ink underline" @click.prevent="go(detail.result.href)">结果</a>
    </div>

    <div v-if="detail.status === 'uncertain'" role="status" class="rounded-md border border-line p-3 text-ui text-ink-2">
      这条委托的结果没有确认。它可能已完成，也可能已失败；这里不提供假装能修复的动作，等下一次状态读取。
    </div>
  </div>
</template>
