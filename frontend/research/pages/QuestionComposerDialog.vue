<script setup lang="ts">
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { preventImeSubmit } from './useResearch'
import type { QuestionComposerController } from './useQuestionComposer'

defineProps<{ controller: QuestionComposerController }>()
</script>

<template>
  <Dialog :open="controller.state.open" @update:open="!$event && controller.close()">
    <DialogContent
      class="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper sm:max-w-lg"
      :show-close-button="!controller.state.busy"
    >
      <DialogHeader>
        <DialogTitle>保留一个问题</DialogTitle>
        <DialogDescription>可以先只有问题，之后再找故事；不会自动外查或收录故事。</DialogDescription>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="controller.submit()" @keydown.enter="preventImeSubmit">
        <div class="space-y-1.5">
          <label for="research-question-draft" class="block text-meta font-medium text-ink-2">问题原文</label>
          <Textarea
            id="research-question-draft"
            v-model="controller.state.draft"
            rows="4"
            maxlength="300"
            autofocus
            placeholder="最近在想什么？"
            class="min-h-28 bg-side text-base sm:text-ui"
            :disabled="controller.state.busy"
          />
          <p class="text-cap text-ink-3">相同文字会提示已有问题；你仍可以明确新建另一条。</p>
        </div>

        <div
          v-if="controller.state.duplicate"
          role="status"
          class="space-y-2.5 rounded-xl border border-line bg-side/70 p-3.5"
        >
          <p class="text-ui text-ink-2">
            已有相同文字的问题：<strong class="font-semibold text-ink">{{ controller.state.duplicate.title }}</strong>
          </p>
          <p class="text-meta text-ink-3">可以打开已有问题，或明确新建另一条；不会自动合并。</p>
          <div class="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="min-h-11 rounded-lg sm:min-h-8"
              :disabled="controller.state.busy"
              @click="controller.openExisting()"
            >
              打开已有问题
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="min-h-11 rounded-lg sm:min-h-8"
              :disabled="controller.state.busy"
              @click="controller.createAnyway()"
            >
              {{ controller.state.busy ? '正在保存…' : '仍然新建' }}
            </Button>
          </div>
        </div>

        <p v-else-if="controller.state.checking" role="status" class="text-meta text-ink-3">
          正在检查是否已有相同问题…
        </p>

        <p v-if="controller.state.error" role="alert" class="text-ui text-brand">{{ controller.state.error }}</p>

        <DialogFooter class="gap-2">
          <Button
            type="button"
            variant="ghost"
            class="min-h-11 rounded-lg sm:min-h-8"
            :disabled="controller.state.busy"
            @click="controller.close()"
          >
            取消
          </Button>
          <Button
            type="submit"
            class="min-h-11 rounded-lg sm:min-h-8"
            :disabled="controller.state.busy || !controller.state.draft.trim()"
          >
            {{ controller.state.busy ? '正在保存…' : '保留问题' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
