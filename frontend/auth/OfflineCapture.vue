<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { useMobileKeyboard } from '../layouts/use-mobile-keyboard'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ArrowPathIcon, CheckIcon } from '@/components/icons'
import { OFFLINE_NOTES, useOfflineCapture } from '../lib/offline-notes'

const { body, error, saving, connecting, saved, save, reconnect } = useOfflineCapture()
const { keyboardBounds } = useMobileKeyboard(useMediaQuery('(min-width: 64rem)'))

function onKey(event: KeyboardEvent) {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    void save()
  }
}
</script>

<template>
  <main data-offline-capture :style="keyboardBounds" class="scroll-sth fixed inset-x-0 top-0 h-dvh overflow-y-auto bg-canvas pt-safe pb-safe text-ink">
    <div class="mx-auto w-full max-w-xl space-y-3 px-4 pt-2 pb-6 sm:px-8">
      <header class="flex items-center justify-between gap-3">
        <h1 class="mobile-root-title text-title font-semibold">离线速记</h1>
        <Button v-if="!body" variant="ghost" class="min-h-11 text-ui text-ink-2" :disabled="connecting" @click="reconnect">
          <ArrowPathIcon class="size-4" :class="connecting && 'motion-safe:animate-spin'" />
          {{ connecting ? '连接中…' : '重新连接' }}
        </Button>
      </header>
      <section class="ios-group p-4">
        <Textarea
          v-model="body" aria-label="随手记一笔" placeholder="随手记一笔…" autofocus
          :readonly="saving || connecting" :maxlength="100000" enterkeyhint="enter"
          class="h-[clamp(6rem,calc(var(--visible-height,100dvh)-15rem),24rem)] resize-none border-0 bg-transparent p-0 text-body leading-relaxed shadow-none focus-visible:ring-0"
          @keydown="onKey"
        />
        <p v-if="error" class="my-2 text-ui text-brand" role="alert">{{ error }}</p>
        <div class="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
          <span role="status" class="flex min-w-0 items-center gap-1 text-ui text-ink-2">
            <CheckIcon v-if="saved" class="size-4 shrink-0 text-accent-brand" />
            {{ saved ? '已存到本机' : '工作区暂时离线' }}
          </span>
          <Button variant="default" class="min-h-11 shrink-0 px-4 text-row" :disabled="!body.trim() || saving || connecting" @click="save">
            {{ saving ? '正在保存…' : '存到本机' }}
          </Button>
        </div>
      </section>
      <p class="text-meta leading-relaxed text-ink-2">
        <span v-if="OFFLINE_NOTES.items.length">{{ OFFLINE_NOTES.items.length }} 条待同步。</span>联网并登录后，速记会自动加入「记录」。
      </p>
    </div>
  </main>
</template>
