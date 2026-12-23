<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  ArrowLeftIcon as ArrowLeft,
  ArrowPathIcon as RefreshCw,
} from '@heroicons/vue/24/outline'
import { CheckIcon as IconCheck, PlusIcon as IconPlus } from '@heroicons/vue/24/outline'
import { AtelierCheckbox, AtelierSegmented } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { readArtSettings } from '../art/api'
import { useRouter } from '../navigation/context'
import { discoverModels, type DiscoveredModel } from './discover'
import { useTextModels } from './text-models'

const { back } = useRouter()
const { settings, state, current, editing, sameAddress, hosted, load, edit, reset, change, save, preset } = useTextModels()

const routerUrl = ref('')
const routerKey = ref('')
const discovering = ref(false)
const discoverError = ref('')
const discovered = ref<DiscoveredModel[]>([])
const filter = ref<'text' | 'all'>('text')
const formEl = ref<HTMLElement>()

const filterOptions = [
  { value: 'text', label: '推荐文本' },
  { value: 'all', label: '全部' },
]

const visibleModels = computed(() =>
  filter.value === 'text' ? discovered.value.filter(item => item.suggestedKind === 'text') : discovered.value,
)

onMounted(async () => {
  await load()
  if (current.value?.baseUrl && !current.value.baseUrl.includes('openrouter.ai')) {
    routerUrl.value = current.value.baseUrl
    return
  }
  try {
    const art = await readArtSettings()
    if (art.router.baseUrl) routerUrl.value = art.router.baseUrl
  } catch { /* Leave default empty. */ }
})

async function fetchModels() {
  const target = routerUrl.value.trim()
  if (!target || discovering.value) return
  discovering.value = true
  discoverError.value = ''
  try {
    const result = await discoverModels({
      baseUrl: target,
      ...(routerKey.value.trim() ? { apiKey: routerKey.value.trim() } : current.value?.baseUrl === target.replace(/\/+$/, '') ? { reuseSavedFrom: 'text', modelId: current.value.modelId } : {}),
    })
    routerUrl.value = result.baseUrl
    discovered.value = result.models
    if (!result.models.some(item => item.suggestedKind === 'text')) filter.value = 'all'
    else filter.value = 'text'
  } catch (cause) {
    discoverError.value = cause instanceof Error ? cause.message : '拉取模型列表失败。'
    discovered.value = []
  } finally {
    discovering.value = false
  }
}

function pickDiscovered(item: DiscoveredModel) {
  reset()
  state.editing = true
  state.editingId = ''
  state.baseUrl = routerUrl.value.trim()
  state.model = item.id
  state.key = routerKey.value.trim()
  state.confirmedLocal = true
  requestAnimationFrame(() => formEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
}

function startAdd() {
  edit()
  if (routerUrl.value.trim() && !routerUrl.value.includes('openrouter.ai')) {
    state.baseUrl = routerUrl.value.trim()
  }
  requestAnimationFrame(() => formEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
}
</script>

<template>
  <section data-col="editor" data-text-models-page class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-4 pb-safe md:space-y-7 md:px-8 md:pt-8 md:pb-12">
        <header class="hidden items-center justify-between gap-2 md:flex">
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="返回设置"
              class="-ml-2 flex-none rounded-full text-ink-2"
              as="a"
              href="/settings"
              @click.prevent="back('/settings')"
            >
              <ArrowLeft class="size-4" aria-hidden="true" />
            </Button>
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">文字模型</h1>
          </div>
          <Button type="button" variant="outline" size="sm" class="rounded-full px-3.5" @click="startAdd">
            <IconPlus class="size-4" />添加模型
          </Button>
        </header>

        <!-- 已配置模型 -->
        <section aria-labelledby="configured-models-cap" class="space-y-2">
          <div class="flex items-center justify-between px-4 md:px-5">
            <h2 id="configured-models-cap" class="text-meta font-medium text-ink-3 md:text-cap md:font-semibold md:tracking-wide">已配置模型</h2>
            <Button type="button" variant="ghost" size="sm" class="min-h-8 rounded-full px-2.5 text-meta font-medium text-accent-brand md:hidden" @click="startAdd">
              <IconPlus class="size-3.5" />添加
            </Button>
          </div>
          <div v-if="state.loading && !state.ready" role="status" class="ios-group px-4 py-4 md:px-5">
            <span class="sr-only">正在读取模型…</span>
            <div class="atelier-skeleton h-5 w-48 animate-pulse" aria-hidden="true" />
          </div>
          <div v-else-if="!settings.items.length" class="ios-group px-4 py-5 text-ui text-ink-2 md:px-5">
            还没有文字模型。可以在下方从 Magpie / 本机路由拉取，或手动添加。
          </div>
          <div v-else class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <div v-for="item in settings.items" :key="item.modelId" class="px-4 py-3.5 md:px-5">
              <div class="flex items-center gap-3">
                <button
                  type="button"
                  class="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:outline-2 focus-visible:outline-ring"
                  :disabled="state.saving || state.pending"
                  @click="item.modelId !== settings.defaultId && change({ action: 'default', modelId: item.modelId })"
                >
                  <span class="min-w-0 flex-1">
                    <span class="flex flex-wrap items-center gap-2 text-row font-medium break-all text-ink">
                      {{ item.model }}
                      <span v-if="item.modelId === settings.defaultId" class="rounded-full bg-accent-brand-soft px-2 py-0.5 text-cap font-medium text-accent-brand">默认</span>
                    </span>
                    <span class="mt-0.5 block text-meta break-all text-ink-3">{{ item.baseUrl }}</span>
                  </span>
                  <span
                    v-if="item.modelId === settings.defaultId"
                    class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                    aria-hidden="true"
                  >
                    <IconCheck class="size-3.5 stroke-[2.5]" />
                  </span>
                </button>
              </div>
              <div v-if="state.removeId === item.modelId" class="mt-2.5 flex flex-wrap items-center gap-2">
                <span class="text-ui text-ink-2">移除这个模型？</span>
                <Button type="button" size="sm" variant="ghost" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="state.removeId = ''">取消</Button>
                <Button type="button" size="sm" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="change({ action: 'remove', modelId: item.modelId })">确认移除</Button>
              </div>
              <div v-else class="-ml-3 mt-1.5 flex flex-wrap items-center gap-1">
                <Button v-if="item.modelId !== settings.defaultId" size="sm" variant="outline" class="min-h-9 rounded-full px-3 shadow-none md:min-h-8" :disabled="state.saving || state.pending" @click="change({ action: 'default', modelId: item.modelId })">设为默认</Button>
                <Button size="sm" variant="ghost" class="min-h-9 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="state.saving || state.pending" @click="edit(item)">编辑</Button>
                <Button v-if="item.modelId !== settings.defaultId || settings.items.length === 1" size="sm" variant="ghost" class="min-h-9 rounded-full px-3 text-ink-2 md:min-h-8" :disabled="state.saving || state.pending" @click="state.removeId = item.modelId">移除</Button>
              </div>
            </div>
          </div>
          <p class="px-4 text-meta text-ink-3 md:px-5">找注释、图片构思对话与提示词整理共用默认文字模型。</p>
        </section>

        <!-- 添加 / 编辑表单 -->
        <section v-if="state.editing" ref="formEl" aria-labelledby="model-form-cap" class="space-y-2">
          <h2 id="model-form-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">{{ editing ? '编辑文字模型' : '添加文字模型' }}</h2>
          <form class="space-y-3" @submit.prevent="save">
            <fieldset class="min-w-0 space-y-3" :disabled="state.saving || state.pending">
              <div v-if="!editing" class="flex flex-wrap gap-1.5 px-1">
                <Button type="button" size="sm" class="min-h-9 rounded-full px-3.5 md:min-h-8" :variant="hosted ? 'ghost' : 'secondary'" :aria-pressed="!hosted" @click="preset(false)">自托管 / 路由</Button>
                <Button type="button" size="sm" class="min-h-9 rounded-full px-3.5 md:min-h-8" :variant="hosted ? 'secondary' : 'ghost'" :aria-pressed="hosted" @click="preset(true)">OpenRouter 免费模型</Button>
              </div>
              <div class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
                <label class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
                  <span class="w-18 shrink-0 text-ui text-ink-2">服务地址</span>
                  <Input v-model="state.baseUrl" required type="url" maxlength="512" autocomplete="off" spellcheck="false" class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9" @update:model-value="state.confirmedLocal = false; state.key = ''" />
                </label>
                <label class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
                  <span class="w-18 shrink-0 text-ui text-ink-2">模型名</span>
                  <Input v-model="state.model" required maxlength="200" placeholder="服务中实际可用的模型名" autocomplete="off" spellcheck="false" class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9" />
                </label>
                <label class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
                  <span class="w-18 shrink-0 text-ui text-ink-2">密钥</span>
                  <Input
                    v-model="state.key"
                    type="password"
                    maxlength="4096"
                    autocomplete="new-password"
                    :disabled="state.clearKey"
                    class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                    :placeholder="editing?.hasKey && sameAddress ? '已保存，留空不变' : hosted ? '仅保存在 Sth 服务端' : '可选，仅保存在服务端'"
                  />
                </label>
              </div>
              <div class="space-y-2 px-4 md:px-5">
                <AtelierCheckbox v-if="editing?.hasKey && sameAddress && !hosted" v-model="state.clearKey" label="清除原密钥" @update:model-value="state.key = ''" />
                <p v-if="hosted" class="text-meta leading-relaxed text-ink-3">只允许 openrouter/free 或名称以 :free 结尾的免费版本。</p>
                <template v-else>
                  <p class="text-meta leading-relaxed text-ink-3">支持 Magpie / Ollama / vLLM 等本机或局域网 OpenAI 兼容服务（地址以 /v1 结尾）。</p>
                  <AtelierCheckbox v-model="state.confirmedLocal" label="我确认这是自托管推理服务，不会转发给付费模型" />
                </template>
              </div>
            </fieldset>
            <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" class="min-h-11 rounded-full px-4 md:min-h-9" :disabled="state.saving" @click="reset()">取消</Button>
              <Button type="submit" class="min-h-11 rounded-full px-5 md:min-h-9" :disabled="state.saving || state.pending || (!hosted && !state.confirmedLocal)">
                {{ state.saving ? '正在保存…' : '保存模型' }}
              </Button>
            </div>
          </form>
        </section>

        <div v-if="state.error" role="alert" class="space-y-2 rounded-2xl bg-brand/5 px-4 py-3 text-ui text-brand">
          <p class="break-words">{{ state.error }}</p>
          <Button v-if="state.pending" variant="outline" size="sm" class="min-h-10 rounded-full md:min-h-8" :disabled="state.saving" @click="change()">核对上次操作</Button>
          <Button v-if="state.conflict" variant="outline" size="sm" class="min-h-10 rounded-full md:min-h-8" @click="load()">重新读取</Button>
        </div>

        <!-- 从模型路由发现 -->
        <section aria-labelledby="discover-text-cap" class="space-y-2">
          <h2 id="discover-text-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">从模型路由快速选择</h2>
          <div class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <div class="space-y-1 px-4 py-3 md:px-5">
              <div class="flex items-center justify-between gap-2">
                <label for="discover-text-url" class="text-meta font-medium text-ink-2">路由地址</label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full bg-accent-brand-soft px-3 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft/80"
                  :disabled="discovering || !routerUrl.trim()"
                  @click="fetchModels"
                >
                  <RefreshCw v-if="discovering" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  {{ discovering ? '拉取中…' : '拉取模型列表' }}
                </Button>
              </div>
              <Input
                id="discover-text-url"
                v-model="routerUrl"
                type="url"
                autocomplete="off"
                spellcheck="false"
                placeholder="http://192.168.65.254:3425/v1"
                aria-label="模型路由地址"
                class="h-9 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
              />
              <p v-if="discoverError" role="alert" class="pt-0.5 text-meta text-brand">{{ discoverError }}</p>
            </div>
            <div class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
              <label for="discover-text-key" class="w-18 shrink-0 text-ui text-ink-2">密钥</label>
              <Input
                id="discover-text-key"
                v-model="routerKey"
                type="password"
                autocomplete="new-password"
                placeholder="本地免密可留空"
                aria-label="路由密钥"
                class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
              />
            </div>
            <div v-if="discovered.length" class="space-y-2.5 px-4 py-3.5 md:px-5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-meta text-ink-3">发现 {{ discovered.length }} 个模型</span>
                <AtelierSegmented
                  :model-value="filter"
                  :options="filterOptions"
                  aria-label="筛选模型类型"
                  size="xs"
                  @update:model-value="filter = $event as 'text' | 'all'"
                />
              </div>
              <div class="ios-list max-h-72 overflow-y-auto rounded-xl bg-grouped-bg/75 [--ios-divider-inset:0.875rem]">
                <button
                  v-for="item in visibleModels"
                  :key="item.id"
                  type="button"
                  class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-chip hover:bg-sel-side"
                  @click="pickDiscovered(item)"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-ui font-medium text-ink">{{ item.id }}</span>
                    <span v-if="item.ownedBy" class="block truncate text-meta text-ink-3">{{ item.ownedBy }}</span>
                  </span>
                  <span class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">{{ item.suggestedKind === 'image' ? '绘图' : '文本' }}</span>
                </button>
                <p v-if="!visibleModels.length" class="px-3.5 py-4 text-meta text-ink-3">当前筛选下没有模型，可切换到「全部」。</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </ScrollArea>
  </section>
</template>
