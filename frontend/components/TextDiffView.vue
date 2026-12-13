<script setup lang="ts">
// 只读版本对照文本渲染器：支持词/句级 <ins>/<del> 差异高亮，也可切换为纯净对比视图。
import { computed } from 'vue'
import type { DiffSpan } from '../lib/text-diff'

const props = withDefaults(
  defineProps<{
    paragraphs: DiffSpan[][]
    highlight?: boolean
    emptyText?: string
  }>(),
  {
    highlight: true,
    emptyText: '',
  },
)

const isEmpty = computed(() =>
  props.paragraphs.every(line => line.every(span => !span.text)),
)
</script>

<template>
  <div data-diff-view class="whitespace-pre-wrap break-words">
    <p v-if="isEmpty && emptyText" class="text-ink-2">{{ emptyText }}</p>
    <template v-else>
      <p v-for="(line, lineIndex) in paragraphs" :key="lineIndex">
        <br v-if="!line.length || line.every(s => !s.text)" />
        <template v-else-if="!highlight">
          {{ line.map(span => span.text).join('') }}
        </template>
        <template v-else>
          <template v-for="(span, spanIndex) in line" :key="spanIndex">
            <ins
              v-if="span.kind === 'ins'"
              class="rounded-xs bg-prov-ai-soft px-0.5 text-prov-ai no-underline"
            >{{ span.text }}</ins>
            <del
              v-else-if="span.kind === 'del'"
              class="rounded-xs bg-prov-discuss-soft px-0.5 text-prov-discuss line-through decoration-prov-discuss/60"
            >{{ span.text }}</del>
            <template v-else>{{ span.text }}</template>
          </template>
        </template>
      </p>
    </template>
  </div>
</template>
