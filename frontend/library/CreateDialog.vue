<script setup lang="ts">
import { useId } from 'vue'
import { ChevronDownIcon as ChevronDown } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { LIBRARY } from './library'
import { CREATION, closeCreation, submitCreation } from './creation'

defineEmits<{ close: [event: Event] }>()
const id = useId()
</script>

<template>
  <Dialog :open="CREATION.open" @update:open="!$event && closeCreation()">
    <DialogContent :show-close-button="false" class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper" @close-auto-focus="$emit('close', $event)">
      <DialogHeader>
        <DialogTitle>{{ CREATION.kind === 'project' ? '新建作品' : '新建章节' }}</DialogTitle>
        <DialogDescription>{{ CREATION.kind === 'project' ? '为作品取一个名字。' : '章节建好后，就可以开始写第一幕。' }}</DialogDescription>
      </DialogHeader>
      <form class="space-y-5" :aria-label="CREATION.kind === 'project' ? '新建作品' : '新建章节'" :aria-busy="CREATION.busy" @submit.prevent="submitCreation">
        <div v-if="CREATION.kind === 'chapter'">
          <p :id="`${id}-project`" class="text-ui text-ink-2">所属作品</p>
          <DropdownMenu v-if="LIBRARY.projects.length > 1">
            <DropdownMenuTrigger as-child>
              <Button type="button" variant="outline" class="mt-1.5 w-full justify-between bg-paper" :aria-labelledby="`${id}-project ${id}-selected`" :disabled="CREATION.busy || CREATION.uncertain">
                <span :id="`${id}-selected`" class="truncate">{{ LIBRARY.projects.find(p => p.projectId === CREATION.projectId)?.title || '选择作品' }}</span><ChevronDown class="size-4 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent class="max-w-[calc(100vw-2rem)] bg-paper">
              <DropdownMenuRadioGroup v-model="CREATION.projectId">
                <DropdownMenuRadioItem v-for="p in LIBRARY.projects" :key="p.projectId" :value="p.projectId" class="min-h-11 break-all sm:min-h-8 coarse:min-h-11">{{ p.title }}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <p v-else class="mt-1.5 break-words text-ui text-ink">{{ LIBRARY.projects[0]?.title }}</p>
        </div>
        <div>
          <label :for="`${id}-title`" class="text-ui text-ink-2">{{ CREATION.kind === 'project' ? '作品名称' : '章节名称' }}</label>
          <Input :id="`${id}-title`" v-model="CREATION.title" name="title" autofocus required maxlength="300" pattern=".*\S.*" autocomplete="off" enterkeyhint="done" class="mt-1.5 h-11 sm:h-9 coarse:h-11" :readonly="CREATION.busy || CREATION.uncertain" :aria-describedby="CREATION.error ? `${id}-error` : undefined" />
        </div>
        <p v-if="CREATION.error" :id="`${id}-error`" role="alert" class="text-ui text-brand">{{ CREATION.error }}</p>
        <DialogFooter>
          <Button type="button" variant="ghost" @click="closeCreation">取消</Button>
          <Button type="submit" variant="default" :disabled="CREATION.busy">{{ CREATION.busy ? '正在创建…' : CREATION.uncertain ? '重试' : '创建' }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
