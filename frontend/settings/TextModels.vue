<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowPathIcon as RefreshCw } from '@heroicons/vue/24/outline'
import {
  CheckIcon as IconCheck,
  ChevronRightIcon as IconChevronRight,
  PlusIcon as IconPlus,
  SparklesIcon as IconModels,
} from '@heroicons/vue/24/outline'
import { AtelierCheckbox } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useMediaQuery } from '@vueuse/core'
import { useSheetDrag } from '../lib/sheet-drag'
import { useMobilePanel } from '../navigation/context'
import { discoverModels, type DiscoveredModel } from './discover'
import { useTextModels } from './text-models'

const props = defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ configured: [] }>()
const desktop = useMediaQuery('(min-width: 64rem)')
const dialogOpen = ref(false)
const modelPanel = useMobilePanel('models')
const { settings, state, current, editing, sameAddress, hosted, load, edit, reset, change, save, preset } = useTextModels()
const sheetDrag = useSheetDrag({
  onClose: () => toggle(false),
  disabled: () => Boolean(state.saving),
})
const discovering = ref(false)
const discoverError = ref('')
const discovered = ref<DiscoveredModel[]>([])
const discoverQuery = ref('')
const visibleDiscovered = computed(() => {
  const q = discoverQuery.value.trim().toLowerCase()
  if (!q) return discovered.value
  return discovered.value.filter(item => `${item.id} ${item.ownedBy ?? ''}`.toLowerCase().includes(q))
})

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
    discovered.value = []
    discoverError.value = ''
    discoverQuery.value = ''
    void load().then(() => {
      if (dialogOpen.value && state.ready && !settings.value.items.length && !state.editing) edit()
    })
  } else {
    reset()
    if (current.value) emit('configured')
  }
}, { immediate: dialogOpen.value })

async function fetchModels() {
  const target = state.baseUrl.trim()
  if (!target || discovering.value) return
  discovering.value = true
  discoverError.value = ''
  try {
    const result = await discoverModels({
      baseUrl: target,
      ...(state.key.trim() ? { apiKey: state.key.trim() } : editing.value && sameAddress.value ? { reuseSavedFrom: 'text', modelId: editing.value.modelId } : {}),
    })
    state.baseUrl = result.baseUrl
    discovered.value = result.models
    discoverQuery.value = ''
  } catch (cause) {
    discoverError.value = cause instanceof Error ? cause.message : '拉取模型列表失败。'
    discovered.value = []
  } finally {
    discovering.value = false
  }
}
</script>

<template>
  <Dialog :open="dialogOpen" @update:open="toggle">
    <DialogTrigger as-child>
      <slot name="trigger">
        <Button v-if="compact" type="button" size="sm" variant="outline">配置通用模型</Button>
        <Button v-else variant="ghost" type="button" class="group h-auto min-h-14 w-full justify-start gap-3.5 rounded-none px-4 py-3 text-left whitespace-normal has-[>svg]:px-4 active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:min-h-12 md:px-5 md:py-3.5 md:has-[>svg]:px-5 md:hover:bg-sel-side" data-text-models>
          <IconModels class="size-5 shrink-0 text-ink-2" />
          <span class="min-w-0 flex-1">
            <span class="block text-row font-medium text-ink">通用模型</span>
            <span class="mt-0.5 block truncate text-meta font-normal text-ink-3">{{ current ? '默认 · ' + current.model : state.loading ? '读取中…' : state.error || '选择查找注释与对话时使用的模型' }}</span>
          </span>
          <IconChevronRight class="size-4 shrink-0 text-ink-3/70 md:group-hover:translate-x-0.5" />
        </Button>
      </slot>
    </DialogTrigger>
    <DialogContent
      :show-close-button="false"
      class="mobile-sheet flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden bg-sheet-bg p-0 shadow-[var(--shadow-sheet)] max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:max-w-full max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-t-3xl max-md:rounded-b-none max-md:border-x-0 max-md:border-t max-md:border-b-0 max-md:border-line max-md:pb-safe-inset md:max-h-[90dvh] md:max-w-lg md:rounded-2xl md:border md:border-line md:bg-sheet-bg"
      @touchstart.passive="sheetDrag.onTouchStart"
      @touchmove="sheetDrag.onTouchMove"
      @touchend="sheetDrag.onTouchEnd()"
      @touchcancel="sheetDrag.onTouchCancel"
    >
      <div data-sheet-handle class="shrink-0">
        <div aria-hidden="true" class="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-input md:hidden" />
        <header class="relative flex min-h-13 shrink-0 items-center justify-end border-b border-line px-4">
          <DialogTitle class="min-w-0 text-center text-head font-semibold max-md:absolute max-md:top-1/2 max-md:left-1/2 max-md:max-w-[calc(100%-8rem)] max-md:-translate-x-1/2 max-md:-translate-y-1/2 md:mr-auto">
            {{ state.editing ? (editing ? '编辑通用模型' : '添加通用模型') : '通用模型' }}
          </DialogTitle>
          <Button v-if="state.editing && settings.items.length" type="button" variant="ghost" size="sm" class="min-h-10 rounded-full px-3 text-ui text-ink-2" :disabled="state.saving" @click="reset">取消</Button>
          <Button v-else type="button" variant="ghost" size="sm" class="min-h-10 rounded-full px-3 text-ui font-semibold text-accent-brand" :disabled="state.saving" @click="toggle(false)">{{ state.editing ? '取消' : '完成' }}</Button>
        </header>
      </div>
      <DialogDescription class="sr-only">点「找注释」时，默认模型会收到当前记录正文；选中文字时只发送选段。</DialogDescription>

      <div class="scroll-sth min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
        <p v-if="state.loading" role="status" class="text-ui text-ink-2">正在读取模型…</p>
        <form v-else-if="state.editing" id="text-model-form" class="min-w-0 space-y-3" @submit.prevent="save">
          <fieldset class="min-w-0 space-y-3" :disabled="state.saving || state.pending">
            <div v-if="!editing" class="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" class="min-h-10 rounded-full px-3.5 md:min-h-8" :variant="hosted ? 'ghost' : 'secondary'" :aria-pressed="!hosted" @click="preset(false)">自托管</Button>
              <Button type="button" size="sm" class="min-h-10 rounded-full px-3.5 md:min-h-8" :variant="hosted ? 'secondary' : 'ghost'" :aria-pressed="hosted" @click="preset(true)">OpenRouter 免费模型</Button>
            </div>
            <div class="ios-group ios-list">
              <div class="space-y-1 px-4 py-3">
                <div class="flex items-center justify-between gap-2">
                  <label for="text-model-base-url" class="text-meta font-medium text-ink-2">服务地址</label>
                  <Button v-if="!hosted" type="button" variant="ghost" size="sm" class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full bg-accent-brand-soft px-3 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft/80" :disabled="discovering || !state.baseUrl.trim()" @click="fetchModels">
                    <RefreshCw v-if="discovering" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    {{ discovering ? '拉取中…' : '拉取' }}
                  </Button>
                </div>
                <Input id="text-model-base-url" v-model="state.baseUrl" required type="url" maxlength="512" autocomplete="off" spellcheck="false" class="h-9 min-w-0 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9" @update:model-value="state.confirmedLocal = false; state.key = ''" />
                <p v-if="discoverError" role="alert" class="text-meta text-brand">{{ discoverError }}</p>
              </div>
              <div v-if="discovered.length" class="space-y-1.5 px-2 py-2">
                <Input
                  v-if="discovered.length > 6"
                  v-model="discoverQuery"
                  type="search"
                  aria-label="筛选已拉取模型"
                  placeholder="搜索模型名…"
                  class="h-9 rounded-full border-0 bg-chip px-3.5 text-meta shadow-none focus-visible:ring-1"
                />
                <div class="ios-list max-h-40 overflow-y-auto [--ios-divider-inset:0.625rem]">
                  <button
                    v-for="item in visibleDiscovered"
                    :key="item.id"
                    type="button"
                    class="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-left text-meta transition active:bg-chip hover:bg-sel-side"
                    @click="state.model = item.id; state.confirmedLocal = true"
                  >
                    <span class="min-w-0 flex-1 truncate text-ink">{{ item.id }}</span>
                    <span
                      v-if="state.model === item.id"
                      class="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                      aria-hidden="true"
                    >
                      <IconCheck class="size-3 stroke-[2.5]" />
                    </span>
                  </button>
                  <p v-if="!visibleDiscovered.length" class="px-2.5 py-2 text-meta text-ink-3">没有匹配的模型。</p>
                </div>
              </div>
              <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
                <span class="w-16 shrink-0 text-ui text-ink-2">模型名</span>
                <Input v-model="state.model" required maxlength="200" placeholder="服务中实际可用的模型名" autocomplete="off" spellcheck="false" class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9" />
              </label>
              <label class="flex min-h-12 items-center gap-3 px-4 py-1.5">
                <span class="w-16 shrink-0 text-ui text-ink-2">密钥</span>
                <Input v-model="state.key" type="password" maxlength="4096" autocomplete="new-password" :disabled="state.clearKey" class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                  :placeholder="editing?.hasKey && sameAddress ? '已保存，留空不变' : hosted ? '仅保存在服务端' : '可选，仅保存在服务端'" />
              </label>
            </div>
            <AtelierCheckbox v-if="editing?.hasKey && sameAddress && !hosted" v-model="state.clearKey" label="清除原密钥" @update:model-value="state.key = ''" />
            <p v-if="hosted" class="px-1 text-meta leading-relaxed text-ink-3">只允许 openrouter/free 或名称以 :free 结尾的免费版本。</p>
            <template v-else>
              <p class="px-1 text-meta leading-relaxed text-ink-3">支持 Magpie / Ollama 等本机或局域网 OpenAI 兼容服务（以 /v1 结尾）。</p>
              <AtelierCheckbox v-model="state.confirmedLocal" label="我确认这是自托管推理服务，不会转发给付费模型" />
            </template>
          </fieldset>
        </form>
        <div v-else-if="state.ready" class="ios-group ios-list min-w-0">
          <div v-for="item in settings.items" :key="item.modelId" class="min-w-0 space-y-2 px-4 py-3.5">
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2 text-row font-medium break-all text-ink">
                  {{ item.model }}<span v-if="item.modelId === settings.defaultId" class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-cap font-medium text-accent-brand">默认</span>
                </div>
                <p class="mt-0.5 text-meta break-all text-ink-3">{{ item.baseUrl }}</p>
              </div>
              <span
                v-if="item.modelId === settings.defaultId"
                class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                aria-hidden="true"
              >
                <IconCheck class="size-3.5 stroke-[2.5]" />
              </span>
            </div>
            <div v-if="state.removeId === item.modelId" class="flex flex-wrap items-center gap-1">
              <span class="text-ui">移除这个模型？</span>
              <Button type="button" size="sm" variant="ghost" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="state.removeId = ''">取消</Button>
              <Button type="button" size="sm" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="change({ action: 'remove', modelId: item.modelId })">确认移除</Button>
            </div>
            <div v-else class="flex flex-wrap items-center gap-1">
              <Button v-if="item.modelId !== settings.defaultId" size="sm" variant="outline" class="min-h-10 rounded-full px-3 md:min-h-8" :disabled="state.saving || state.pending" @click="change({ action: 'default', modelId: item.modelId })">设为默认</Button>
              <Button size="sm" variant="ghost" class="min-h-10 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="state.saving || state.pending" @click="edit(item)">编辑</Button>
              <Button v-if="item.modelId !== settings.defaultId || settings.items.length === 1" size="sm" variant="ghost" class="min-h-10 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="state.saving || state.pending" @click="state.removeId = item.modelId">移除</Button>
            </div>
          </div>
          <p v-if="!settings.items.length" class="px-4 py-5 text-ui text-ink-2">还没有通用模型。添加的第一个模型将自动设为默认。</p>
        </div>
        <div v-if="state.error" role="alert" class="space-y-1 rounded-2xl bg-brand/5 px-4 py-3 text-ui text-brand">
          <p class="break-words">{{ state.error }}</p>
          <Button v-if="state.pending" variant="outline" size="sm" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="change()">核对上次操作</Button>
          <Button v-else-if="state.conflict || !state.ready" variant="outline" size="sm" class="min-h-10 rounded-full md:min-h-8" :disabled="state.loading" @click="load">重新读取</Button>
        </div>
      </div>

      <div v-if="state.editing || state.ready" class="shrink-0 border-t border-line px-4 py-3">
        <Button v-if="state.editing" type="submit" form="text-model-form" class="h-11 w-full rounded-full text-row font-medium md:h-10" :disabled="state.loading || state.saving || state.pending || state.conflict || (!hosted && !state.confirmedLocal) || !state.model.trim() || !state.baseUrl.trim()">
          {{ state.saving ? '正在保存…' : '保存模型' }}
        </Button>
        <Button v-else-if="state.ready" type="button" class="h-11 w-full rounded-full text-row font-medium md:h-10" :disabled="state.saving || state.pending" @click="edit()">
          <IconPlus class="size-4" />添加模型
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
