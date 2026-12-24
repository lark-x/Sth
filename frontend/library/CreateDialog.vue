<script setup lang="ts">
import { useId } from 'vue'
import { ChevronDownIcon as ChevronDown, XMarkIcon as X } from '@heroicons/vue/24/outline'
import { AtelierSheet } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { LIBRARY } from './library'
import { CREATION, closeCreation, submitCreation } from './creation'

defineEmits<{ close: [event: Event] }>()
const id = useId()
</script>

<template>
  <Dialog :open="CREATION.open" @update:open="!$event && closeCreation()">
    <AtelierSheet
      :disabled="CREATION.busy"
      class="md:max-w-md"
      @close="closeCreation"
      @close-auto-focus="$emit('close', $event)"
    >
      <template #header>
        <div class="relative flex min-h-13 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-7rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">{{ CREATION.kind === 'project' ? '新建作品' : '新建章节' }}</DialogTitle>
          <Button type="button" variant="ghost" size="icon" class="size-10 rounded-full bg-chip sm:size-9" aria-label="关闭" @click="closeCreation">
            <X class="size-4.5" aria-hidden="true" />
          </Button>
        </div>
      </template>
      <form class="scroll-sth min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4" :aria-label="CREATION.kind === 'project' ? '新建作品' : '新建章节'" :aria-busy="CREATION.busy" @submit.prevent="submitCreation">
        <DialogDescription class="px-1 text-meta text-ink-3">{{ CREATION.kind === 'project' ? '为作品取一个名字。' : '章节建好后，就可以开始写第一幕。' }}</DialogDescription>
        <div class="ios-group ios-list">
          <div v-if="CREATION.kind === 'chapter'" class="flex min-h-12 items-center gap-3 px-4 py-2">
            <p :id="`${id}-project`" class="w-18 shrink-0 text-ui font-medium text-ink-2">所属作品</p>
            <DropdownMenu v-if="LIBRARY.projects.length > 1">
              <DropdownMenuTrigger as-child>
                <Button type="button" variant="ghost" class="min-h-10 min-w-0 flex-1 justify-between px-0 font-normal hover:bg-transparent" :aria-labelledby="`${id}-project ${id}-selected`" :disabled="CREATION.busy || CREATION.uncertain">
                  <span :id="`${id}-selected`" class="truncate">{{ LIBRARY.projects.find(p => p.projectId === CREATION.projectId)?.title || '选择作品' }}</span><ChevronDown class="size-4 shrink-0 text-ink-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent class="max-w-[calc(100vw-2rem)] bg-paper">
                <DropdownMenuRadioGroup v-model="CREATION.projectId">
                  <DropdownMenuRadioItem v-for="p in LIBRARY.projects" :key="p.projectId" :value="p.projectId" class="min-h-11 break-all sm:min-h-8 coarse:min-h-11">{{ p.title }}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <p v-else class="min-w-0 flex-1 truncate text-ui text-ink">{{ LIBRARY.projects[0]?.title }}</p>
          </div>
          <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
            <span class="w-18 shrink-0 text-ui font-medium text-ink-2">{{ CREATION.kind === 'project' ? '作品名称' : '章节名称' }}</span>
            <Input :id="`${id}-title`" v-model="CREATION.title" name="title" autofocus required maxlength="300" pattern=".*\S.*" autocomplete="off" enterkeyhint="done" class="min-w-0 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" :readonly="CREATION.busy || CREATION.uncertain" :aria-describedby="CREATION.error ? `${id}-error` : undefined" />
          </label>
        </div>
        <p v-if="CREATION.error" :id="`${id}-error`" role="alert" class="px-1 text-ui text-brand">{{ CREATION.error }}</p>
        <div class="flex gap-2 pt-1">
          <Button type="button" variant="outline" class="h-11 flex-1 rounded-full" @click="closeCreation">取消</Button>
          <Button type="submit" variant="default" class="h-11 flex-1 rounded-full font-medium" :disabled="CREATION.busy">{{ CREATION.busy ? '正在创建…' : CREATION.uncertain ? '重试' : '创建' }}</Button>
        </div>
      </form>
    </AtelierSheet>
  </Dialog>
</template>
