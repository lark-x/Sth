<script setup lang="ts">
import { SlidersHorizontal } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { reader, themes, sizes, spacing, measures } from './reading'
const groups = [
  ['theme', '主题', themes], ['size', '正文字号', sizes],
  ['measure', '正文宽度', measures], ['spacing', '行距', spacing],
] as const
</script>
<template>
  <Dialog>
    <DialogTrigger as-child>
      <Button variant="ghost" size="icon" aria-label="主题与排版" title="主题与排版"><SlidersHorizontal aria-hidden="true" /></Button>
    </DialogTrigger>
    <DialogContent class="max-h-[90dvh] overflow-auto bg-paper">
      <DialogTitle>主题与排版</DialogTitle>
      <DialogDescription>同步保存在当前工作区。字号、宽度与行距用于正文。</DialogDescription>
      <fieldset v-for="[field, label, choices] in groups" :key="field">
        <legend class="mb-2 text-ui font-medium">{{ label }}</legend>
        <div class="flex flex-wrap gap-2">
          <Button v-for="(title, id) in choices" :key="id" :aria-pressed="reader[field] === id"
            :variant="reader[field] === id ? 'default' : 'outline'" @click="reader[field] = String(id)">{{ title }}</Button>
        </div>
      </fieldset>
      <p class="prose-sth rounded-lg border border-line p-4"><span class="reader-sample">风从雾港吹来，远处的帆慢慢亮了。</span></p>
    </DialogContent>
  </Dialog>
</template>
