<script setup lang="ts">
import { DocumentDuplicateIcon as Copy } from '@heroicons/vue/24/outline'
import { toast } from 'vue-sonner'
import { Button } from '../components/ui/button'

const props = defineProps<{ text: string }>()

async function copyBody() {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(props.text)
    } else {
      // HTTP on the local network can lack the asynchronous clipboard API.
      const previous = document.activeElement
      const area = document.createElement('textarea')
      area.className = 'fixed top-0 left-0 size-px opacity-0'
      area.readOnly = true
      area.value = props.text
      document.body.append(area)
      try {
        area.select()
        if (!document.execCommand('copy')) throw new Error('Copy unavailable')
      } finally {
        area.remove()
        if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
      }
    }
    toast('已复制正文')
  } catch {
    toast('复制失败，请长按正文选择复制')
  }
}
</script>

<template>
  <Button type="button" variant="ghost" size="icon" class="size-11 shrink-0 rounded-full text-ink-3 sm:size-11"
    aria-label="复制正文" :disabled="!text" @click="copyBody">
    <Copy class="size-4.5" aria-hidden="true" />
  </Button>
</template>
