<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import AssetPickerUpload from '../components/AssetPickerUpload.vue'
import ActivityDialog from './ActivityDialog.vue'
import BookCover from './BookCover.vue'
import { chooseCover } from './reading'
import { PROJECTS, loadProfile } from '../settings/projects'
const props = defineProps<{ id: string, title: string, compact: boolean }>()
const open = ref(false)
const summary = computed(() => PROJECTS.profiles[props.id]?.summary)
watch(() => props.id, id => {
  open.value = false
  if (PROJECTS.state[id] !== 'loading' && !PROJECTS.profiles[id]) void loadProfile(id)
}, { immediate: true })
function apply(assetId: string) { chooseCover(props.id, assetId); open.value = false }
</script>
<template>
  <div data-project-identity class="mb-5 flex min-w-0 items-center gap-4" :class="{ 'hidden md:flex': compact }">
    <BookCover :id="id" :title="title" :class="compact ? 'w-9' : 'w-16 sm:w-20'" />
    <div class="min-w-0 flex-1">
      <h1 class="break-words font-semibold" :class="compact ? 'text-row' : 'text-head sm:text-title'">{{ title }}</h1>
      <p v-if="summary" class="mt-1 break-words text-ui text-ink-2" :class="compact ? 'line-clamp-1' : 'line-clamp-3'">{{ summary }}</p>
    </div>
    <div class="flex shrink-0 flex-col gap-1 sm:flex-row"><ActivityDialog :project-id="id" />
    <Dialog v-model:open="open">
      <DialogTrigger as-child><Button variant="outline" size="sm">更换封面</Button></DialogTrigger>
      <DialogContent class="max-h-[90dvh] overflow-auto bg-paper">
        <DialogTitle>作品封面</DialogTitle>
        <DialogDescription>封面选择保存在此浏览器。上传的图片进入共享素材库，作品画风保持不变。</DialogDescription>
        <AssetPickerUpload kind="image" mode="picker" label="选择封面图片" @select="apply($event.assetId)" />
        <Button variant="ghost" @click="apply('')">恢复默认封面</Button>
      </DialogContent>
    </Dialog></div>
  </div>
</template>
