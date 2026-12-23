<script setup lang="ts">
import { Button } from '../components/ui/button'
import { ArrowDownTrayIcon as Download } from '@heroicons/vue/24/outline'
import { useDocumentExport, type DocumentTarget } from './store'
const props = defineProps<{ target?: DocumentTarget; dirty?: boolean; compact?: boolean }>()
const { busy, download } = useDocumentExport(() => props.target, () => !!props.dirty)
</script>
<template>
  <Button variant="ghost" size="sm" class="min-h-11 text-ui" :class="compact && 'min-w-11'"
    :aria-label="busy ? '正在导出…' : '导出 Markdown'" :disabled="busy || !target"
    :title="dirty ? '仅导出已保存内容，未保存修改不会包含在文件中' : undefined" @click="download">
    <Download aria-hidden="true" />
    <span :class="compact && 'hidden sm:inline'">{{ busy ? '正在导出…' : '导出 Markdown' }}</span>
  </Button>
</template>
