<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  ArrowLeftIcon as ArrowLeft,
  ArrowPathIcon as RefreshCw,
} from '@heroicons/vue/24/outline'
import { CheckIcon as IconCheck, LinkIcon as IconLink } from '@heroicons/vue/24/outline'
import { AtelierCheckbox, AtelierDisclosure, AtelierSegmented, AtelierSwitch } from '@/components/atelier'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  changeArtSettings,
  friendlyError,
  readArtSettings,
  type ArtRouterProtocol,
  type ArtServiceId,
  type ArtSettings,
} from '../art/api'
import { useRouter } from '../navigation/context'
import { discoverModels, type DiscoveredModel } from './discover'
import { useTextModels } from './text-models'

const { back } = useRouter()
const { current: currentTextModel, load: loadTextModels } = useTextModels()

const settings = ref<ArtSettings | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')

const routerUrl = ref('')
const routerModel = ref('')
const routerProtocol = ref<ArtRouterProtocol>('auto')
const routerSize = ref('1024x1024')
const routerKey = ref('')
const clearKey = ref(false)

const discovering = ref(false)
const discoverError = ref('')
const discovered = ref<DiscoveredModel[]>([])
const filter = ref<'image' | 'all'>('image')

const sizeOptions = [
  { value: '1024x1024', label: '1:1' },
  { value: '1024x1536', label: '竖图' },
  { value: '1536x1024', label: '横图' },
]

const protocolOptions = [
  { value: 'auto', label: '自动' },
  { value: 'images', label: 'Images' },
  { value: 'chat', label: 'Chat' },
]

const filterOptions = [
  { value: 'image', label: '推荐绘图' },
  { value: 'all', label: '全部' },
]

const visibleModels = computed(() =>
  filter.value === 'image' ? discovered.value.filter(item => item.suggestedKind === 'image') : discovered.value,
)

const gptService = computed(() => settings.value?.services.find(item => item.id === 'gpt-image'))
const comfyService = computed(() => settings.value?.services.find(item => item.id === 'comfyui'))

const canReuseTextRouter = computed(() => {
  const textUrl = currentTextModel.value?.baseUrl?.trim()
  if (!textUrl || textUrl.includes('openrouter.ai')) return false
  return textUrl.replace(/\/+$/, '') !== routerUrl.value.trim().replace(/\/+$/, '')
})

const sameRouterUrl = computed(() =>
  Boolean(settings.value?.router.baseUrl) && settings.value!.router.baseUrl === routerUrl.value.trim().replace(/\/+$/, ''),
)

function syncFormFromSettings(next: ArtSettings) {
  routerUrl.value = next.router.baseUrl || ''
  routerModel.value = next.router.model || ''
  routerProtocol.value = next.router.protocol || 'auto'
  routerSize.value = ['1024x1024', '1024x1536', '1536x1024'].includes(next.router.size) ? next.router.size : '1024x1024'
  routerKey.value = ''
  clearKey.value = false
}

async function load() {
  if (saving.value) return
  loading.value = true
  error.value = ''
  try {
    const next = await readArtSettings()
    settings.value = next
    syncFormFromSettings(next)
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    loading.value = false
  }
}

async function applyChange(change: Parameters<typeof changeArtSettings>[1], successMessage = '') {
  if (!settings.value || saving.value || loading.value) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const next = await changeArtSettings(settings.value.revision, change)
    settings.value = next
    if (change.router) syncFormFromSettings(next)
    if (successMessage) notice.value = successMessage
  } catch (cause) {
    error.value = friendlyError(cause)
    if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'art_settings_conflict') {
      saving.value = false
      await load()
    }
  } finally {
    saving.value = false
  }
}

async function saveRouter() {
  await applyChange({
    router: {
      baseUrl: routerUrl.value.trim(),
      model: routerModel.value.trim(),
      protocol: routerProtocol.value,
      size: routerSize.value,
      ...(routerKey.value.trim() ? { apiKey: routerKey.value.trim() } : clearKey.value ? { apiKey: '' } : {}),
    },
  }, '已保存绘图路由。')
}

async function clearRouter() {
  await applyChange({
    router: { baseUrl: '', model: '' },
  }, '已清除绘图路由配置。')
  discovered.value = []
}

function reuseTextRouter() {
  if (!currentTextModel.value?.baseUrl) return
  routerUrl.value = currentTextModel.value.baseUrl
  void fetchModels()
}

async function fetchModels() {
  const target = routerUrl.value.trim()
  if (!target || discovering.value) return
  discovering.value = true
  discoverError.value = ''
  try {
    const reuseFromArt = !routerKey.value.trim() && sameRouterUrl.value && settings.value?.router.hasKey
    const reuseFromText = !routerKey.value.trim() && !reuseFromArt && currentTextModel.value?.baseUrl === target.replace(/\/+$/, '')
    const result = await discoverModels({
      baseUrl: target,
      ...(routerKey.value.trim()
        ? { apiKey: routerKey.value.trim() }
        : reuseFromArt
          ? { reuseSavedFrom: 'art' as const }
          : reuseFromText && currentTextModel.value
            ? { reuseSavedFrom: 'text' as const, modelId: currentTextModel.value.modelId }
            : {}),
    })
    routerUrl.value = result.baseUrl
    discovered.value = result.models
    filter.value = result.models.some(item => item.suggestedKind === 'image') ? 'image' : 'all'
  } catch (cause) {
    discoverError.value = cause instanceof Error ? cause.message : '拉取模型列表失败。'
    discovered.value = []
  } finally {
    discovering.value = false
  }
}

function capabilities(service: ArtSettings['services'][number] | undefined) {
  if (!service?.available) return ''
  const labels: string[] = []
  if (service.capabilities.generate) labels.push('文生图')
  if (service.capabilities.edit) labels.push('原图修改')
  if (service.capabilities.multi) labels.push('多候选')
  return labels.join(' · ')
}

function selectEngine(id: 'auto' | ArtServiceId) {
  if (!settings.value || settings.value.defaultService === id) return
  void applyChange({ defaultService: id })
}

onMounted(() => {
  void load()
  void loadTextModels()
})
</script>

<template>
  <section data-col="editor" data-art-settings-page class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink">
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
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">绘图服务</h1>
          </div>
          <Button variant="ghost" size="icon-sm" class="rounded-full text-ink-2" aria-label="刷新绘图状态" :disabled="loading || saving" @click="load">
            <RefreshCw class="size-4" :class="loading && 'animate-spin motion-reduce:animate-none'" aria-hidden="true" />
          </Button>
        </header>

        <p v-if="error" role="alert" class="rounded-2xl bg-brand/5 px-4 py-3 text-ui text-brand">
          {{ error }}
        </p>
        <p v-if="notice" role="status" class="rounded-2xl bg-accent-brand-soft px-4 py-2.5 text-ui text-accent-brand">
          {{ notice }}
        </p>

        <div v-if="loading && !settings" role="status" class="ios-group px-4 py-5 md:px-5">
          <span class="sr-only">正在读取绘图设置…</span>
          <div class="atelier-skeleton h-5 w-44 animate-pulse" aria-hidden="true" />
        </div>

        <template v-else-if="settings">
          <!-- 生成前确认 -->
          <section aria-labelledby="art-confirm-cap" class="space-y-2">
            <h2 id="art-confirm-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">确认方式</h2>
            <div class="ios-group flex items-center justify-between gap-4 px-4 py-3.5 md:px-5">
              <div class="min-w-0">
                <p class="text-row font-medium text-ink">生成前查看提示词</p>
                <p class="mt-0.5 text-meta text-ink-3">开启后先检查提示词，再开始出图。</p>
              </div>
              <AtelierSwitch
                :model-value="settings.promptPreview"
                aria-label="生成前查看提示词"
                :disabled="saving"
                @update:model-value="applyChange({ promptPreview: $event })"
              />
            </div>
          </section>

          <!-- 绘图引擎（单一勾选列表） -->
          <section aria-labelledby="art-engine-cap" class="space-y-2">
            <h2 id="art-engine-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">绘图引擎</h2>
            <div role="radiogroup" aria-label="默认绘图引擎" class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
              <button
                type="button"
                role="radio"
                :aria-checked="settings.defaultService === 'auto'"
                :disabled="saving"
                class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:px-5"
                :class="settings.defaultService === 'auto' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
                @click="selectEngine('auto')"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-row font-medium text-ink">自动选择</span>
                  <span class="mt-0.5 block truncate text-meta text-ink-3">按操作自动匹配，原图编辑优先用支持服务</span>
                </span>
                <span
                  v-if="settings.defaultService === 'auto'"
                  class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                  aria-hidden="true"
                >
                  <IconCheck class="size-3.5 stroke-[2.5]" />
                </span>
                <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
              </button>

              <button
                type="button"
                role="radio"
                :aria-checked="settings.defaultService === 'gpt-image'"
                :disabled="saving"
                class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:px-5"
                :class="settings.defaultService === 'gpt-image' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
                @click="selectEngine('gpt-image')"
              >
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-2">
                    <span class="text-row font-medium text-ink">{{ settings.router.activeSource === 'router' ? '模型路由' : 'GPT Image' }}</span>
                    <span
                      class="rounded-full px-2 py-0.5 text-cap font-medium"
                      :class="gptService?.available ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-3'"
                    >{{ gptService?.available ? '已就绪' : '未配置' }}</span>
                  </span>
                  <span class="mt-0.5 block truncate text-meta text-ink-3">
                    <template v-if="gptService?.available">
                      {{ settings.router.activeSource === 'router' ? settings.router.model : '环境变量已配置' }} · {{ capabilities(gptService) }}
                    </template>
                    <template v-else>填写下方路由地址即可启用</template>
                  </span>
                </span>
                <span
                  v-if="settings.defaultService === 'gpt-image'"
                  class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                  aria-hidden="true"
                >
                  <IconCheck class="size-3.5 stroke-[2.5]" />
                </span>
                <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
              </button>

              <button
                type="button"
                role="radio"
                :aria-checked="settings.defaultService === 'comfyui'"
                :disabled="saving"
                class="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition active:bg-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring md:px-5"
                :class="settings.defaultService === 'comfyui' ? 'bg-accent-brand-soft/45' : 'md:hover:bg-sel-side'"
                @click="selectEngine('comfyui')"
              >
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-2">
                    <span class="text-row font-medium text-ink">ComfyUI</span>
                    <span
                      class="rounded-full px-2 py-0.5 text-cap font-medium"
                      :class="comfyService?.available ? 'bg-prov-ai-soft text-prov-ai' : 'bg-chip text-ink-3'"
                    >{{ comfyService?.available ? '已就绪' : '未配置' }}</span>
                  </span>
                  <span class="mt-0.5 block truncate text-meta text-ink-3">
                    {{ comfyService?.available ? `本地工作流已就绪 · ${capabilities(comfyService)}` : '本地未配置' }}
                  </span>
                </span>
                <span
                  v-if="settings.defaultService === 'comfyui'"
                  class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                  aria-hidden="true"
                >
                  <IconCheck class="size-3.5 stroke-[2.5]" />
                </span>
                <span v-else class="size-5 shrink-0 rounded-full border border-input" aria-hidden="true" />
              </button>
            </div>
          </section>

          <!-- 模型路由配置（Magpie / OpenAI 兼容） -->
          <section aria-labelledby="art-router-cap" class="space-y-2">
            <div class="flex items-center justify-between gap-2 px-4 md:px-5">
              <h2 id="art-router-cap" class="text-meta font-medium text-ink-3 md:text-cap md:font-semibold md:tracking-wide">模型路由（Magpie）</h2>
              <Button
                v-if="canReuseTextRouter"
                type="button"
                variant="ghost"
                size="sm"
                class="h-auto min-h-8 rounded-full px-2.5 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft"
                @click="reuseTextRouter"
              >
                <IconLink class="size-3.5" />复用文字路由
              </Button>
            </div>

            <div class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
              <div class="space-y-1 px-4 py-3 md:px-5">
                <div class="flex items-center justify-between gap-2">
                  <label for="art-router-url" class="text-meta font-medium text-ink-2">路由地址</label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="h-8 min-h-8 coarse:h-8 shrink-0 rounded-full bg-accent-brand-soft px-3 text-meta font-medium text-accent-brand hover:bg-accent-brand-soft/80"
                    :disabled="discovering || !routerUrl.trim()"
                    @click="fetchModels"
                  >
                    <RefreshCw v-if="discovering" class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    {{ discovering ? '拉取中…' : '拉取模型' }}
                  </Button>
                </div>
                <Input
                  id="art-router-url"
                  v-model="routerUrl"
                  type="url"
                  autocomplete="off"
                  spellcheck="false"
                  placeholder="http://192.168.65.254:3425/v1"
                  class="h-9 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                />
                <p v-if="discoverError" role="alert" class="pt-0.5 text-meta text-brand">{{ discoverError }}</p>
              </div>

              <div v-if="discovered.length" class="space-y-2.5 px-4 py-3.5 md:px-5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-meta text-ink-3">共 {{ discovered.length }} 个模型</span>
                  <AtelierSegmented
                    :model-value="filter"
                    :options="filterOptions"
                    aria-label="筛选模型类型"
                    size="xs"
                    @update:model-value="filter = $event as 'image' | 'all'"
                  />
                </div>
                <div class="ios-list max-h-60 overflow-y-auto rounded-xl bg-grouped-bg/75 [--ios-divider-inset:0.875rem]">
                  <button
                    v-for="item in visibleModels"
                    :key="item.id"
                    type="button"
                    class="flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left transition active:bg-chip"
                    :class="routerModel === item.id ? 'bg-accent-brand-soft/45' : 'hover:bg-sel-side'"
                    @click="routerModel = item.id"
                  >
                    <span class="min-w-0 flex-1 truncate text-ui font-medium text-ink">{{ item.id }}</span>
                    <span
                      v-if="routerModel === item.id"
                      class="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-brand text-accent-brand-ink"
                      aria-hidden="true"
                    >
                      <IconCheck class="size-3 stroke-[2.5]" />
                    </span>
                    <span v-else class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">{{ item.suggestedKind === 'image' ? '绘图' : '文本' }}</span>
                  </button>
                  <p v-if="!visibleModels.length" class="px-3.5 py-4 text-meta text-ink-3">未识别出绘图模型，可切换到「全部」。</p>
                </div>
              </div>

              <div class="flex min-h-12 items-center gap-3 px-4 py-1.5 md:px-5">
                <label for="art-router-model" class="w-20 shrink-0 text-ui text-ink-2">绘图模型</label>
                <Input
                  id="art-router-model"
                  v-model="routerModel"
                  maxlength="200"
                  autocomplete="off"
                  spellcheck="false"
                  placeholder="点选或输入模型名"
                  class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                />
              </div>

              <div class="px-4 py-1.5 md:px-5">
                <div class="flex min-h-12 items-center gap-3">
                  <label for="art-router-key" class="w-20 shrink-0 text-ui text-ink-2">密钥</label>
                  <Input
                    id="art-router-key"
                    v-model="routerKey"
                    type="password"
                    maxlength="4096"
                    autocomplete="new-password"
                    :disabled="clearKey"
                    :placeholder="settings?.router.hasKey && sameRouterUrl ? '已保存，留空不变' : '本地路由可留空'"
                    class="h-10 min-w-0 flex-1 border-0 bg-transparent px-0 text-row shadow-none focus-visible:ring-0 sm:h-9"
                  />
                  <span v-if="settings?.router.hasKey && sameRouterUrl" class="shrink-0 rounded-full bg-chip px-2 py-0.5 text-cap text-ink-3">已保存</span>
                </div>
                <div v-if="settings?.router.hasKey && sameRouterUrl" class="pb-2 pl-23">
                  <AtelierCheckbox
                    v-model="clearKey"
                    label="清除原密钥"
                    @update:model-value="routerKey = ''"
                  />
                </div>
              </div>

              <div class="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5 md:px-5">
                <span class="shrink-0 text-ui text-ink-2">画幅尺寸</span>
                <AtelierSegmented
                  :model-value="routerSize"
                  :options="sizeOptions"
                  aria-label="画幅尺寸"
                  size="xs"
                  @update:model-value="routerSize = $event"
                />
              </div>

              <div class="flex min-h-13 items-center justify-between gap-4 px-4 py-2.5 md:px-5">
                <span class="shrink-0 text-ui text-ink-2">接口协议</span>
                <AtelierSegmented
                  :model-value="routerProtocol"
                  :options="protocolOptions"
                  aria-label="接口协议"
                  size="xs"
                  @update:model-value="routerProtocol = $event as ArtRouterProtocol"
                />
              </div>
            </div>

            <p class="px-4 text-meta text-ink-3 md:px-5">默认先试 Images 接口，不支持时自动切到 Chat。</p>

            <div class="flex flex-col gap-2 pt-2 sm:flex-row-reverse sm:items-center">
              <Button
                type="button"
                class="h-11 w-full rounded-full text-row font-medium sm:h-10 sm:w-auto sm:px-6"
                :disabled="saving || !routerUrl.trim() || !routerModel.trim()"
                @click="saveRouter"
              >
                {{ saving ? '保存中…' : '保存绘图路由' }}
              </Button>
              <Button
                v-if="settings?.router.baseUrl || settings?.router.model"
                type="button"
                variant="ghost"
                class="min-h-10 rounded-full px-4 text-ink-2"
                :disabled="saving"
                @click="clearRouter"
              >
                清除路由配置
              </Button>
            </div>
          </section>

          <!-- 桌面端高级环境变量说明 -->
          <AtelierDisclosure title="本地 ComfyUI 与环境变量说明" class="ios-group hidden px-5 py-3 text-meta text-ink-3 md:block">
            <div class="mt-3 space-y-2 break-all leading-6">
              <p v-for="service in settings?.services.filter(item => !item.available) ?? []" :key="service.id">{{ service.message }}</p>
              <p><strong class="text-ink-2">ComfyUI：</strong>设置 <code>STH_COMFY_URL</code>、<code>STH_COMFY_WORKFLOW</code>、<code>STH_COMFY_PROMPT_NODE</code>、<code>STH_COMFY_OUTPUT_NODE</code>。原图修改还需要 <code>STH_COMFY_EDIT_WORKFLOW</code> 与 <code>STH_COMFY_IMAGE_NODE</code>。</p>
              <p><strong class="text-ink-2">GPT Image 环境变量：</strong>若未在上方配置模型路由，则回退读取 <code>STH_GPT_IMAGE_API_KEY</code>（或 <code>OPENAI_API_KEY</code>）及 <code>STH_GPT_IMAGE_BASE_URL</code> / <code>STH_GPT_IMAGE_MODEL</code>。</p>
            </div>
          </AtelierDisclosure>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
