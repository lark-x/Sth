<script setup lang="ts">
// 定稿采用确认框：展示当前定稿与将采用的目标版本，并在确认后交还焦点。
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { Scene } from '../../src/story/contracts.ts'
import type { Draft } from '../api/types'
import type { StoryScene } from './story-store'

defineProps<{
  uid: string
  open: boolean
  confirming: boolean
  confirmReady: boolean
  confirmError: string
  adoptedSummary: string
  adoption?: { owner: StoryScene; scene: Scene; draft: Draft; label: string }
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  focusConfirm: []
  restoreFocus: []
  refresh: []
  confirm: []
}>()
</script>

<template>
  <AlertDialog :open="open" @update:open="emit('update:open', $event)">
    <AlertDialogContent
      class="max-h-[85dvh] overflow-y-auto bg-paper"
      @open-auto-focus.prevent="emit('focusConfirm')"
      @close-auto-focus.prevent="emit('restoreFocus')"
    >
      <AlertDialogHeader>
        <AlertDialogTitle class="text-head">确认定稿采用</AlertDialogTitle>
        <AlertDialogDescription class="text-ui text-ink-2">
          采用后，本幕的定稿会指向下方目标修订，其他版本和历史修订仍会保留。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <dl v-if="adoption" class="space-y-4 rounded-lg border border-line bg-paper p-5 text-ui">
        <div class="space-y-1"><dt class="text-ink-2">当前采用</dt><dd class="break-words">{{ adoptedSummary }}</dd></div>
        <div class="space-y-1"><dt class="text-ink-2">将采用</dt><dd class="break-words font-semibold">{{ adoption.label }} · 修订 {{ adoption.draft.revision }}</dd></div>
      </dl>
      <p v-if="confirmError" role="alert" class="text-ui text-brand">{{ confirmError }}</p>
      <Button v-if="!confirmReady" variant="outline" :disabled="confirming" @click="emit('refresh')">重新读取当前采用</Button>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="confirming">取消</AlertDialogCancel>
        <Button :id="`${uid}-confirm-adopt`" variant="default" :disabled="confirming || !confirmReady" @click="emit('confirm')">
          {{ confirming ? '正在采用…' : '确认采用' }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
