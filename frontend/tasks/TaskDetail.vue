<script setup lang="ts">
import { computed, onUnmounted, watch } from 'vue'
import { ArrowLeftIcon as ArrowLeft } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useRouter } from '../navigation/context'
import { TASK_DETAIL, batchAction, jobAction, loadTaskDetail, researchArchive, researchArchived, researchReadMore, researchRetry } from './store'
import GenerationDetailEmbed from './GenerationDetailEmbed.vue'
import type { TaskItem } from './types'
import type { GenerationDetail } from './generation-types'

const props = defineProps<{ kind: TaskItem['kind'], href: string }>()
const { navigate, back: navigateBack } = useRouter()

function reload() {
  void loadTaskDetail(props.kind, props.href).catch(() => { /* 错误状态由模板展示 */ })
}
watch(() => [props.kind, props.href], reload, { immediate: true })

// 进行中状态轮询：离页或详情稳定后停止。writing/batch 的 running、media 的非零排队都触发
let pollTimer: ReturnType<typeof setTimeout> | null = null
function stopPoll() { if (pollTimer !== null) { clearTimeout(pollTimer); pollTimer = null } }
function schedulePoll() {
  stopPoll()
  pollTimer = setTimeout(() => { reload() }, 3000)
}
watch(() => [TASK_DETAIL.state, TASK_DETAIL.media, TASK_DETAIL.batch, TASK_DETAIL.writing, TASK_DETAIL.research, props.href], () => {
  if (TASK_DETAIL.state !== 'ready') { stopPoll(); return }
  const mediaBusy = props.kind === 'media' && !!TASK_DETAIL.media && (TASK_DETAIL.media.progress.queued + TASK_DETAIL.media.progress.submitting + TASK_DETAIL.media.progress.submitted) > 0
  const batchBusy = props.kind === 'batch' && !!TASK_DETAIL.batch && (TASK_DETAIL.batch.status === 'queued' || TASK_DETAIL.batch.status === 'running')
  const writingBusy = props.kind === 'writing' && !!TASK_DETAIL.writing && ['prepared', 'queued', 'running'].includes((TASK_DETAIL.writing as { status?: string }).status ?? '')
  const researchBusy = props.kind === 'research' && !!TASK_DETAIL.research && (TASK_DETAIL.research.status === 'queued' || TASK_DETAIL.research.status === 'running')
  if (mediaBusy || batchBusy || writingBusy || researchBusy) schedulePoll()
  else stopPoll()
})
onUnmounted(stopPoll)

const taskId = computed(() => decodeURIComponent(props.href.split('/').filter(Boolean).pop() ?? ''))
// 锁按目标持有（P2-9）：只有本任务自己的动作在途才禁用按钮/显示进行文案；
// 另一个任务的动作在途不挡本页操作（store 侧按目标拦截真正的并发冲突）。
const lockForSelf = computed(() => !!TASK_DETAIL.actionPending[props.href])
const pendingLabel = (action: string, doing: string, label: string) =>
  TASK_DETAIL.actionPending[props.href] === action ? doing : label
// 操作资格按 kind 与状态区分：media 有排队项才可取消、有失败才可重试、有结果不明才可核对；
// batch 仅 queued/running 可取消，有 confirmed failed 才可重试；research 仅 retryable 失败可重试。
const mediaCanCancel = computed(() => !!TASK_DETAIL.media && TASK_DETAIL.media.progress.queued > 0)
const mediaCanRetry = computed(() => !!TASK_DETAIL.media && TASK_DETAIL.media.progress.failed > 0)
const mediaCanReconcile = computed(() => !!TASK_DETAIL.media && TASK_DETAIL.media.progress.unknown > 0)
const batchCanCancel = computed(() => !!TASK_DETAIL.batch && (TASK_DETAIL.batch.status === 'queued' || TASK_DETAIL.batch.status === 'running'))
const batchCanRetry = computed(() => !!TASK_DETAIL.batch && TASK_DETAIL.batch.counts.failed > 0)
const researchCanRetry = computed(() => !!TASK_DETAIL.research && TASK_DETAIL.research.status === 'failed' && TASK_DETAIL.research.error?.retryable === true)

function act(action: 'cancel' | 'retry' | 'reconcile') {
  const id = taskId.value
  if (props.kind === 'media') void jobAction(action, id).catch(() => { /* actionError 展示 */ })
  else if (props.kind === 'batch' && action !== 'reconcile') void batchAction(action, id).catch(() => { /* actionError 展示 */ })
  else if (props.kind === 'research' && action === 'retry') void researchRetry(id).catch(() => { /* actionError 展示 */ })
}

// 归档成功的来源链接在 store，换任务或重读详情时清掉
watch(() => [props.kind, props.href], () => { researchArchived.link = null })

function archive(docId: string) {
  void researchArchive(taskId.value, docId).catch(() => { /* actionError 展示 */ })
}

function back() {
  navigateBack('/jobs')
}
function statusLabel(status: string) {
  return status
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink md:bg-paper">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pt-4 pb-safe sm:px-8 sm:pt-8 sm:pb-12">
        <header class="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="返回任务列表" class="-ml-2 hidden flex-none rounded-full text-ink-2 md:inline-flex" data-nav data-current="true" @click="back()">
            <ArrowLeft class="size-4" />
          </Button>
          <h1 class="page-title hidden md:block min-w-0 flex-1 truncate tracking-tight">任务详情</h1>
          <span v-if="TASK_DETAIL.state === 'ready'" class="flex-none rounded-full bg-chip px-2.5 py-1 text-meta font-medium text-ink-2">
            {{ props.kind === 'media' ? '媒体' : props.kind === 'batch' ? '批次' : props.kind === 'writing' ? '文字' : '研究' }}
          </span>
          <span v-if="TASK_DETAIL.state === 'ready'" class="flex flex-none flex-wrap gap-1.5">
            <template v-if="props.kind === 'media'">
              <Button v-if="mediaCanReconcile" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('reconcile')">{{ pendingLabel('reconcile', '核对中', '核对结果不明') }}</Button>
              <Button v-if="mediaCanRetry" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('retry')">{{ pendingLabel('retry', '重试中', '重试失败项') }}</Button>
              <Button v-if="mediaCanCancel" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('cancel')">{{ pendingLabel('cancel', '取消中', '取消排队项') }}</Button>
            </template>
            <template v-else-if="props.kind === 'batch'">
              <Button v-if="batchCanRetry" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('retry')">{{ pendingLabel('retry', '重试中', '重试已确认失败') }}</Button>
              <Button v-if="batchCanCancel" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('cancel')">{{ pendingLabel('cancel', '取消中', '取消剩余') }}</Button>
            </template>
            <template v-else-if="props.kind === 'research'">
              <Button v-if="researchCanRetry" variant="outline" size="sm" class="min-h-11 rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="lockForSelf" @click="act('retry')">{{ pendingLabel('retry', '重试中', '重试') }}</Button>
            </template>
          </span>
        </header>

        <p v-if="TASK_DETAIL.actionError" role="alert" class="rounded-xl border border-brand/30 bg-brand/5 p-4 text-ui text-ink-2">操作没有完成：{{ TASK_DETAIL.actionError }}</p>

        <div v-if="TASK_DETAIL.state === 'loading'" role="status" class="ios-group space-y-3 p-4">
          <span class="sr-only">正在读取…</span>
          <div class="atelier-skeleton h-6 w-48 animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-20 w-full animate-pulse" aria-hidden="true" />
          <div class="atelier-skeleton h-14 w-3/4 animate-pulse" aria-hidden="true" />
        </div>

        <div v-else-if="TASK_DETAIL.state === 'error'" class="ios-group space-y-2 p-5 text-ui text-ink-2">
          <p class="font-medium text-ink">任务没有读出来。</p>
          <p class="text-meta text-ink-3">{{ TASK_DETAIL.error }}</p>
          <Button variant="outline" size="sm" class="min-h-10 rounded-full px-4 sm:min-h-8" @click="loadTaskDetail(props.kind, props.href)">重试</Button>
        </div>

        <template v-else-if="props.kind === 'media' && TASK_DETAIL.media">
          <div class="space-y-5">
            <div class="ios-group space-y-1 p-4">
              <h2 class="text-head font-semibold text-ink">{{ TASK_DETAIL.media.title }}</h2>
              <p class="text-meta text-ink-3">模式：{{ TASK_DETAIL.media.mode === 'manual' ? '手动' : '自主' }} · 开始于 {{ TASK_DETAIL.media.createdAt }}</p>
            </div>
            <dl class="grid grid-cols-2 gap-2.5 text-ui sm:grid-cols-3">
              <div
                v-for="[label, value] in [['排队', TASK_DETAIL.media.progress.queued], ['提交中', TASK_DETAIL.media.progress.submitting], ['已提交', TASK_DETAIL.media.progress.submitted], ['结果不明', TASK_DETAIL.media.progress.unknown], ['失败', TASK_DETAIL.media.progress.failed], ['成功', TASK_DETAIL.media.progress.succeeded], ['取消', TASK_DETAIL.media.progress.canceled]]"
                :key="label"
                class="ios-group p-3.5"
              >
                <dt class="text-meta text-ink-3">{{ label }}</dt>
                <dd class="mt-1 text-head font-semibold tabular-nums text-ink">{{ value }}</dd>
              </div>
            </dl>
            <div v-if="TASK_DETAIL.media.progress.unknown > 0" role="status" class="rounded-2xl border border-brand/30 bg-brand/5 p-3.5 text-ui text-ink-2">有 {{ TASK_DETAIL.media.progress.unknown }} 项结果不明，可以请求只读核对。</div>

            <div class="space-y-2">
              <h3 class="px-1 text-meta font-medium text-ink-3">项目</h3>
              <div class="ios-group ios-list [--ios-divider-inset:1rem]">
                <section v-for="item in TASK_DETAIL.media.items" :key="item.itemId" class="p-4">
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <h4 class="truncate text-row font-medium text-ink">{{ item.title }}</h4>
                    <p class="mt-0.5 text-meta text-ink-3">场景：<a :href="item.scene.href" class="text-ink underline" @click.prevent="navigate(item.scene.href, { transition: 'push' })">{{ item.scene.title }} · 修订 {{ item.scene.revision }}</a></p>
                  </div>
                  <span class="shrink-0 rounded-full bg-chip px-2.5 py-0.5 text-cap font-medium text-ink-2">{{ statusLabel(item.status) }}</span>
                </div>
                <p v-if="item.attempt?.message" class="mt-2.5 text-ui text-ink-2">{{ item.attempt.message }}</p>
                <p v-if="item.reconciliationQueued" class="mt-2 text-meta text-ink-3">核对已排队。</p>
                <div v-if="item.mediaHref" class="mt-2.5">
                  <a :href="item.mediaHref" class="inline-flex min-h-11 items-center text-ui font-medium text-accent-brand underline sm:min-h-0" @click.prevent="navigate(item.mediaHref, { transition: 'push' })">查看结果图片</a>
                </div>
                </section>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="props.kind === 'batch' && TASK_DETAIL.batch">
          <div class="space-y-5">
            <div class="ios-group space-y-2 p-4">
              <div>
                <h2 class="text-head font-semibold text-ink">{{ TASK_DETAIL.batch.title }}</h2>
                <p class="mt-1 text-meta text-ink-3">创建于 {{ TASK_DETAIL.batch.createdAt }}</p>
              </div>
              <div class="space-y-1 border-t border-line pt-2.5 text-ui text-ink-2">
                <p>状态：<span class="font-semibold text-ink">{{ TASK_DETAIL.batch.status }}</span></p>
                <p>方案：<a :href="TASK_DETAIL.batch.plan.href" class="text-ink underline" @click.prevent="navigate(TASK_DETAIL.batch.plan.href, { transition: 'push' })">{{ TASK_DETAIL.batch.plan.title }} · 修订 {{ TASK_DETAIL.batch.plan.revision }}</a></p>
              </div>
            </div>
            <div class="space-y-2">
              <h3 class="px-1 text-meta font-medium text-ink-3">条目</h3>
              <div class="ios-group ios-list [--ios-divider-inset:1rem]">
                <section v-for="item in TASK_DETAIL.batch.items" :key="`${item.position}:${item.attempt}`" class="p-4">
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <h4 class="truncate text-row font-medium text-ink">{{ item.generation.title }}</h4>
                    <p class="mt-0.5 text-meta text-ink-3">第 {{ item.position }} 项 · 尝试 {{ item.attempt }}</p>
                  </div>
                  <span class="shrink-0 rounded-full bg-chip px-2.5 py-0.5 text-cap font-medium text-ink-2">{{ item.generation.status }}</span>
                </div>
                <p v-if="item.generation.error" class="mt-2.5 text-ui text-brand">{{ item.generation.error.message }}</p>
                <div class="mt-2.5 flex gap-3 text-ui">
                  <a :href="item.generation.href" class="text-accent-brand underline" @click.prevent="navigate(item.generation.href, { transition: 'push' })">详情</a>
                  <a v-if="item.generation.result" :href="item.generation.result.href" class="text-accent-brand underline" @click.prevent="navigate(item.generation.result.href, { transition: 'push' })">结果</a>
                </div>
                </section>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="props.kind === 'writing'">
          <div v-if="TASK_DETAIL.writingSub === 'prompt' && TASK_DETAIL.writingPrompt" class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 class="text-head font-semibold">{{ TASK_DETAIL.writingPrompt.title }} · 提示词</h2>
              <a :href="TASK_DETAIL.writingPrompt.href" class="text-ui text-accent-brand underline" @click.prevent="navigate(TASK_DETAIL.writingPrompt.href)">返回详情</a>
            </div>
            <div v-for="(msg, idx) in TASK_DETAIL.writingPrompt.messages" :key="idx" class="ios-group space-y-2 p-5 text-ui">
              <p class="text-meta font-semibold text-ink-3">{{ msg.role === 'system' ? '系统' : '用户' }}</p>
              <template v-for="(part, pIdx) in msg.parts" :key="pIdx">
                <p v-if="part.type === 'text'" class="whitespace-pre-wrap text-ink">{{ part.text }}</p>
                <p v-else class="text-meta text-ink-2">{{ part.type === 'image' ? '图片' : '音频' }}：{{ part.asset.assetId }}</p>
              </template>
            </div>
          </div>
          <div v-else-if="TASK_DETAIL.writingSub === 'result'" class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 class="text-head font-semibold">{{ TASK_DETAIL.writingResult?.title || TASK_DETAIL.writing?.title || '生成结果' }}</h2>
              <a v-if="TASK_DETAIL.writing" :href="TASK_DETAIL.writing.href" class="text-ui text-accent-brand underline" @click.prevent="navigate(TASK_DETAIL.writing.href)">返回详情</a>
            </div>
            <pre v-if="TASK_DETAIL.writingResult" class="ios-group max-h-96 overflow-auto p-4 text-meta text-ink-2">{{ JSON.stringify(TASK_DETAIL.writingResult.output, null, 2) }}</pre>
            <p v-else class="ios-group p-4 text-ui text-ink-2">这条生成尚未产出结果。</p>
          </div>
          <GenerationDetailEmbed v-else-if="TASK_DETAIL.writing" :detail="(TASK_DETAIL.writing as GenerationDetail)" />
        </template>

        <template v-else-if="props.kind === 'research' && TASK_DETAIL.research">
          <div class="space-y-5">
            <div class="ios-group space-y-2 p-4">
              <div>
                <h2 class="text-head font-semibold text-ink">{{ TASK_DETAIL.research.query ?? TASK_DETAIL.research.docId ?? '外部研究' }}</h2>
                <p class="mt-1 text-meta text-ink-3">来源 {{ TASK_DETAIL.research.provider }} · {{ TASK_DETAIL.research.kind === 'search' ? '检索' : '读取' }} · 更新于 {{ TASK_DETAIL.research.updatedAt }}</p>
              </div>
              <div v-if="TASK_DETAIL.research.error" role="alert" class="rounded-xl border border-brand/30 bg-brand/5 p-3.5 text-ui text-ink-2">
                {{ TASK_DETAIL.research.error.message }}
              </div>
              <div v-if="researchArchived.link" role="status" data-archive-done class="rounded-xl bg-chip p-3.5 text-ui text-ink-2">
                已归档：<a :href="researchArchived.link.href" class="text-accent-brand underline" @click.prevent="navigate(researchArchived.link.href, { transition: 'push' })">{{ researchArchived.link.title }}</a>
              </div>
            </div>
            <template v-if="TASK_DETAIL.research.result && 'items' in TASK_DETAIL.research.result">
              <div class="space-y-2">
                <h3 class="px-1 text-meta font-medium text-ink-3">检索结果</h3>
                <div class="ios-group ios-list [--ios-divider-inset:1rem]">
                  <section v-for="item in TASK_DETAIL.research.result.items" :key="`${item.provider}:${item.docId}`" class="p-4">
                    <h4 class="text-row font-medium text-ink">{{ item.title }}</h4>
                    <p class="mt-1 text-meta text-ink-3">{{ item.origin }}</p>
                    <p v-if="item.snippet" class="mt-2 text-ui text-ink-2">{{ item.snippet }}</p>
                  </section>
                </div>
              </div>
              <p class="px-1 text-meta text-ink-3">归档正文需先排「读取」任务：读成功后在本页归档。</p>
            </template>
            <template v-else-if="TASK_DETAIL.research.result && 'documents' in TASK_DETAIL.research.result">
              <div class="space-y-2">
                <h3 class="px-1 text-meta font-medium text-ink-3">读取文档</h3>
                <div class="ios-group ios-list [--ios-divider-inset:1rem]">
                  <section v-for="doc in TASK_DETAIL.research.result.documents" :key="`${doc.provider}:${doc.docId}`" class="p-4">
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <h4 class="text-row font-medium text-ink">{{ doc.title }}</h4>
                      <p class="mt-1 text-meta text-ink-3">{{ doc.origin }}</p>
                    </div>
                    <Button v-if="TASK_DETAIL.research.status === 'succeeded'" variant="outline" size="sm" class="min-h-11 flex-none rounded-full text-ui text-ink sm:min-h-8" :disabled="lockForSelf" @click="archive(doc.docId)">{{ pendingLabel('archive', '归档中', '归档到资料库') }}</Button>
                  </div>
                  <!-- 正文分页：已读长度/总长度；有下一页时给出续读，失败保留已读部分并可重试 -->
                  <template v-if="TASK_DETAIL.researchPages[doc.docId]">
                    <p class="mt-3 whitespace-pre-wrap text-ui leading-7 text-ink-2">{{ TASK_DETAIL.researchPages[doc.docId]!.body }}</p>
                    <div class="mt-3 flex items-center justify-between gap-3">
                      <span class="text-meta text-ink-3">已读 {{ TASK_DETAIL.researchPages[doc.docId]!.body.length }} / {{ TASK_DETAIL.researchPages[doc.docId]!.totalChars }} 字</span>
                      <Button v-if="TASK_DETAIL.researchPages[doc.docId]!.nextOffset !== undefined" variant="outline" size="sm" class="min-h-11 flex-none rounded-full text-ui text-ink-2 sm:min-h-8" :disabled="TASK_DETAIL.researchPages[doc.docId]!.loading" @click="researchReadMore(doc)">
                        {{ TASK_DETAIL.researchPages[doc.docId]!.loading ? '正在续读…' : TASK_DETAIL.researchPages[doc.docId]!.error ? '续读失败，重试' : '继续读下一页' }}
                      </Button>
                    </div>
                    <p v-if="TASK_DETAIL.researchPages[doc.docId]!.error" role="alert" class="mt-1 text-meta text-brand">{{ TASK_DETAIL.researchPages[doc.docId]!.error }}</p>
                  </template>
                  <template v-else>
                    <p class="mt-3 whitespace-pre-wrap text-ui leading-7 text-ink-2">{{ doc.body }}</p>
                    <div v-if="doc.nextOffset !== undefined" class="mt-3 flex items-center justify-between gap-3">
                      <span class="text-meta text-ink-3">已读 {{ doc.body.length }} / {{ doc.totalChars }} 字</span>
                      <Button variant="outline" size="sm" class="min-h-11 flex-none rounded-full text-ui text-ink-2 sm:min-h-8" @click="researchReadMore(doc)">继续读下一页</Button>
                    </div>
                  </template>
                  </section>
                </div>
              </div>
            </template>
          </div>
        </template>
      </div>
    </ScrollArea>
  </section>
</template>
