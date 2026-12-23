<script setup lang="ts">
import { AtelierCheckbox } from '@/components/atelier'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { SourceDraft } from './types'

withDefaults(defineProps<{
  draft: SourceDraft
  idPrefix: string
  legend?: string
  hint?: string
  disabled?: boolean
}>(), {
  legend: '出处（可选）',
  hint: '来源暂缺时会标为待查；摘录和讲述分开保存。',
  disabled: false,
})
</script>

<template>
  <fieldset class="space-y-3 rounded-xl border border-line bg-side/50 p-3.5 sm:p-4" :disabled="disabled">
    <legend class="sr-only">{{ legend }}</legend>
    <div>
      <p class="text-meta font-semibold text-ink-2">{{ legend }}</p>
      <p class="mt-0.5 text-cap text-ink-3">{{ hint }}</p>
    </div>
    <div class="grid gap-3 sm:grid-cols-2">
      <div class="space-y-1.5 sm:col-span-2">
        <label :for="`${idPrefix}-title`" class="block text-meta font-medium text-ink-2">出处或接触渠道名称</label>
        <Input
          :id="`${idPrefix}-title`"
          v-model="draft.title"
          maxlength="300"
          placeholder="书名、篇章或口述渠道"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5">
        <label :for="`${idPrefix}-provider`" class="block text-meta font-medium text-ink-2">作者或提供方</label>
        <Input
          :id="`${idPrefix}-provider`"
          v-model="draft.provider"
          maxlength="300"
          placeholder="作者、网站或转述者"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5">
        <label :for="`${idPrefix}-location`" class="block text-meta font-medium text-ink-2">篇章、页码或定位</label>
        <Input
          :id="`${idPrefix}-location`"
          v-model="draft.location"
          maxlength="300"
          placeholder="卷次、篇章、页码或段落"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5">
        <label :for="`${idPrefix}-version`" class="block text-meta font-medium text-ink-2">来源版本</label>
        <Input
          :id="`${idPrefix}-version`"
          v-model="draft.version"
          maxlength="300"
          placeholder="版本、版次或页面快照"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5">
        <label :for="`${idPrefix}-read-at`" class="block text-meta font-medium text-ink-2">读取日期</label>
        <Input
          :id="`${idPrefix}-read-at`"
          v-model="draft.readAt"
          type="date"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5 sm:col-span-2">
        <label :for="`${idPrefix}-href`" class="block text-meta font-medium text-ink-2">网址</label>
        <Input
          :id="`${idPrefix}-href`"
          v-model="draft.href"
          type="url"
          inputmode="url"
          maxlength="2000"
          placeholder="https://"
          class="min-h-11 bg-paper text-base sm:min-h-8 sm:text-ui"
        />
      </div>
      <div class="space-y-1.5 sm:col-span-2">
        <label :for="`${idPrefix}-excerpt`" class="block text-meta font-medium text-ink-2">原文摘录</label>
        <Textarea
          :id="`${idPrefix}-excerpt`"
          v-model="draft.excerpt"
          maxlength="100000"
          rows="3"
          placeholder="摘录和讲述分开保存；有可核对摘录时更便于回看"
          class="min-h-20 bg-paper text-base sm:text-ui"
        />
      </div>
    </div>
    <AtelierCheckbox v-model="draft.pending" :disabled="disabled" label="转述或来源尚未核实，标为待查" />
  </fieldset>
</template>
