<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { BookOpenText, ChevronRight, Plus } from '@lucide/vue'
import { AtelierCheckbox } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useMediaQuery } from '@vueuse/core'
import { useMobilePanel } from '../navigation/context'
import { useTextModels } from './text-models'

const props = defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ configured: [] }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const dialogOpen = ref(false)
const modelPanel = useMobilePanel('models')
const { settings, state, current, editing, sameAddress, hosted, load, edit, reset, change, save, preset } = useTextModels()
onMounted(() => { if (!props.compact) void load() })

function toggle(value: boolean) {
  if (state.saving) return
  if (!desktop.value && !props.compact) modelPanel.value = value
  else dialogOpen.value = value
}

watch(modelPanel, value => {
  if (!props.compact && !desktop.value) dialogOpen.value = value
}, { immediate: true })

watch(dialogOpen, value => {
  if (value) {
    void load().then(() => {
      if (dialogOpen.value && state.ready && !settings.value.items.length && !state.editing) edit()
    })
  } else {
    reset()
    if (current.value) emit('configured')
  }
}, { immediate: dialogOpen.value })
</script>

<template>
  <Dialog :open="dialogOpen" @update:open="toggle">
    <DialogTrigger as-child>
      <slot name="trigger">
        <Button v-if="compact" type="button" size="sm" variant="outline">配置文字模型</Button>
        <Button v-else variant="ghost" type="button" class="group h-auto min-h-14 w-full justify-start gap-3.5 rounded-none px-0 py-2.5 text-left whitespace-normal has-[>svg]:px-0 active:bg-chip md:min-h-11 md:px-5 md:py-3.5 md:has-[>svg]:px-5 md:hover:bg-sel-paper/70" data-text-models>
          <span class="flex size-5 shrink-0 items-center justify-center text-ink-2 md:size-9 md:rounded-xl md:bg-accent-brand-soft md:text-accent-brand">
            <BookOpenText class="size-5 md:size-4" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-row font-normal text-ink md:font-semibold">文字模型</span>
            <span class="mt-0.5 block truncate text-meta font-normal text-ink-3">{{ current ? '默认 · ' + current.model : state.loading ? '读取中…' : state.error || '选择查找注释时使用的模型' }}</span>
          </span>
          <ChevronRight class="size-4 shrink-0 text-ink-3 md:group-hover:translate-x-0.5" aria-hidden="true" />
        </Button>
      </slot>
    </DialogTrigger>
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet atelier-drawer flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden border-0 p-0 max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:pb-safe-inset md:max-h-[90dvh] md:max-w-lg md:gap-4 md:rounded-2xl md:border md:border-line md:p-6"
    >
      <div aria-hidden="true" class="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
      <div class="shrink-0 space-y-1 px-5 pt-2 md:px-0 md:pt-0">
        <DialogTitle class="text-head font-semibold">{{ state.editing ? (editing ? '编辑文字模型' : '添加文字模型') : '文字模型' }}</DialogTitle>
        <DialogDescription class="text-meta leading-relaxed text-ink-2 md:text-ui">
          点「找注释」时，默认模型会收到当前记录正文；选中文字时只发送选段。
          <span class="mt-1 hidden text-meta leading-relaxed text-ink-3 md:block">Exa 会收到提炼的搜索词和要读取的网页地址。</span>
        </DialogDescription>
      </div>
      <div class="scroll-sth min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-3 md:px-0 md:py-0">
        <p v-if="state.loading" role="status" class="text-ui text-ink-2">正在读取模型…</p>
        <form v-else-if="state.editing" id="text-model-form" class="min-w-0 space-y-3" @submit.prevent="save">
          <fieldset class="min-w-0 space-y-3" :disabled="state.saving || state.pending">
            <div v-if="!editing" class="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" class="min-h-11 md:min-h-8" :variant="hosted ? 'ghost' : 'secondary'" :aria-pressed="!hosted" @click="preset(false)">自托管</Button>
              <Button type="button" size="sm" class="min-h-11 md:min-h-8" :variant="hosted ? 'secondary' : 'ghost'" :aria-pressed="hosted" @click="preset(true)">OpenRouter 免费模型</Button>
            </div>
            <label class="block min-w-0 space-y-1.5 text-ui font-medium">服务地址
              <Input v-model="state.baseUrl" required type="url" maxlength="512" autocomplete="off" spellcheck="false" @update:model-value="state.confirmedLocal = false; state.key = ''" />
            </label>
            <label class="block min-w-0 space-y-1.5 text-ui font-medium">模型名
              <Input v-model="state.model" required maxlength="200" placeholder="服务中实际可用的模型名称" autocomplete="off" spellcheck="false" />
            </label>
            <label class="block min-w-0 space-y-1.5 text-ui font-medium">密钥{{ hosted ? '' : '（可选）' }}
              <Input v-model="state.key" type="password" maxlength="4096" autocomplete="new-password" :disabled="state.clearKey"
                :placeholder="editing?.hasKey && sameAddress ? '已保存，留空保持不变' : '仅保存在 Sth 服务端'" />
            </label>
            <AtelierCheckbox v-if="editing?.hasKey && sameAddress && !hosted" v-model="state.clearKey" label="清除原密钥" @update:model-value="state.key = ''" />
            <p v-if="hosted" class="text-meta leading-relaxed text-ink-2">只允许 openrouter/free 或名称以 :free 结尾的模型。额度不足时停止，正文或选段会发送给远程服务。</p>
            <template v-else>
              <p class="text-meta leading-relaxed text-ink-2">支持兼容 Chat Completions 的本机或局域网地址，以 /v1 结尾。127.0.0.1 指运行 Sth 的电脑。</p>
              <AtelierCheckbox v-model="state.confirmedLocal" label="我确认这是自托管推理服务，不会转发给付费模型" />
            </template>
          </fieldset>
        </form>
        <div v-else-if="state.ready" class="min-w-0 divide-y divide-line">
          <div v-for="item in settings.items" :key="item.modelId" class="min-w-0 space-y-2 py-3 first:pt-0 md:first:pt-3">
            <div>
              <div class="flex flex-wrap items-center gap-2 text-row font-semibold break-all">
                {{ item.model }}<span v-if="item.modelId === settings.defaultId" class="rounded-md bg-chip px-2 py-0.5 text-meta font-medium text-ink-2">默认</span>
              </div>
              <p class="mt-1 text-meta break-all text-ink-3">{{ item.baseUrl }}</p>
            </div>
            <div v-if="state.removeId === item.modelId" class="flex flex-wrap items-center gap-1">
              <span class="text-ui">移除这个模型？</span>
              <Button type="button" size="sm" variant="ghost" class="min-h-11 md:min-h-8" :disabled="state.saving" @click="state.removeId = ''">取消</Button>
              <Button type="button" size="sm" class="min-h-11 md:min-h-8" :disabled="state.saving" @click="change({ action: 'remove', modelId: item.modelId })">确认移除</Button>
            </div>
            <div v-else class="flex flex-wrap items-center gap-1">
              <Button v-if="item.modelId !== settings.defaultId" size="sm" variant="outline" class="min-h-11 md:min-h-8" :disabled="state.saving || state.pending" @click="change({ action: 'default', modelId: item.modelId })">设为默认</Button>
              <Button size="sm" variant="ghost" class="min-h-11 md:min-h-8" :disabled="state.saving || state.pending" @click="edit(item)">编辑</Button>
              <Button v-if="item.modelId !== settings.defaultId || settings.items.length === 1" size="sm" variant="ghost" class="min-h-11 md:min-h-8" :disabled="state.saving || state.pending" @click="state.removeId = item.modelId">移除</Button>
            </div>
          </div>
          <p v-if="!settings.items.length" class="text-ui text-ink-2">还没有文字模型。添加的第一个模型将自动设为默认。</p>
        </div>
        <div v-if="state.error" role="alert" class="space-y-1 text-ui text-brand">
          <p class="break-words">{{ state.error }}</p>
          <Button v-if="state.pending" variant="outline" size="sm" class="min-h-11 md:min-h-8" :disabled="state.saving" @click="change()">核对上次操作</Button>
          <Button v-else-if="state.conflict || !state.ready" variant="outline" size="sm" class="min-h-11 md:min-h-8" :disabled="state.loading" @click="load">重新读取</Button>
        </div>
      </div>
      <div class="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 py-3 md:border-t-0 md:px-0 md:py-0">
        <Button v-if="state.editing && settings.items.length" type="button" variant="ghost" class="min-h-11 md:min-h-9" :disabled="state.saving" @click="reset">取消</Button>
        <Button v-else type="button" variant="ghost" class="min-h-11 md:min-h-9" :disabled="state.saving" @click="toggle(false)">{{ state.editing ? '取消' : '完成' }}</Button>
        <Button v-if="state.editing" type="submit" form="text-model-form" class="min-h-11 md:min-h-9" :disabled="state.loading || state.saving || state.pending || state.conflict || (!hosted && !state.confirmedLocal) || !state.model.trim() || !state.baseUrl.trim()">
          {{ state.saving ? '正在保存…' : '保存模型' }}
        </Button>
        <Button v-else-if="state.ready" type="button" class="min-h-11 md:min-h-9" :disabled="state.saving || state.pending" @click="edit()"><Plus aria-hidden="true" />添加模型</Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
