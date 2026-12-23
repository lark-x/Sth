<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ArrowLeftIcon as ArrowLeft, DocumentDuplicateIcon as Copy, ArrowPathIcon as RefreshCw } from '@heroicons/vue/24/outline'
import { CheckIcon as IconCheck, LinkIcon as IconLink } from '@heroicons/vue/24/outline'
import { AtelierDisclosure } from '@/components/atelier'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'vue-sonner'
import { useRouter } from '../navigation/context'
import { SETTINGS, askRevoke, cancelRevoke, confirmRevoke, enterSettings, generateCode, loadConnections, loadMedia } from './store'

const { back } = useRouter()

const mine = enterSettings()
onMounted(() => {
  void loadConnections(mine)
  void loadMedia(mine)
})
onUnmounted(() => { /* 序号由 enterSettings 管理，在途响应回来会被丢弃 */ })

// ---- 配对码倒计时 ----
const now = ref(Date.now())
let tickTimer: ReturnType<typeof setInterval> | null = null
function ensureTick() {
  if (tickTimer) return
  tickTimer = setInterval(() => { now.value = Date.now() }, 1000)
}
onUnmounted(() => { if (tickTimer) clearInterval(tickTimer) })

const code = computed(() => SETTINGS.code)
const codeExpiresIn = computed(() => {
  if (!code.value) return 0
  return Math.max(0, new Date(code.value.expiresAt).getTime() - now.value)
})
const codeExpired = computed(() => !!code.value && codeExpiresIn.value <= 0)
const codeStale = computed(() => !!code.value && !!SETTINGS.codeStale[code.value.code])
const countdown = computed(() => {
  const s = Math.ceil(codeExpiresIn.value / 1000)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
})
const command = computed(() => code.value ? `sth personal connect ${code.value.code}` : '')

async function onGenerate() {
  await generateCode(mine)
  ensureTick()
}

// ---- 复制：剪贴板不可用时退成可选文本 ----
async function copyCommand() {
  if (!command.value) return
  try {
    await navigator.clipboard.writeText(command.value)
    SETTINGS.copied = 'ok'
    toast.success('命令已复制')
  } catch {
    SETTINGS.copied = 'fallback'
  }
}
function selectFallback(e: Event) {
  (e.target as HTMLInputElement).select()
}

// ---- 连接列表分组 ----
// 有效连接与撤销记录分开两组；同一连接只出现在一组里（服务端 revoked_at 只会从空变成有值）
const active = computed(() => SETTINGS.connections.filter(c => !c.revokedAt))
const revoked = computed(() => SETTINGS.connections.filter(c => !!c.revokedAt))

function fmtTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const mediaLabel = computed(() => {
  const m = SETTINGS.media
  if (!m) return ''
  switch (m.status) {
    case 'ready': return `已就绪${m.provider ? ` · ${m.provider}` : ''}`
    case 'unconfigured': return '尚未配置出图供应商'
    case 'unreachable': return `连不上${m.provider ? ` · ${m.provider}` : ''}`
    case 'invalid_config': return '配置无效'
    default: return m.status
  }
})
const mediaTone = computed(() => SETTINGS.media?.status === 'ready' ? 'text-ink' : 'text-ink-2')

// ---- 撤销确认框 ----
const revokeOpen = computed(() => !!SETTINGS.revokeTarget)
function onRevokeOpen(v: boolean) {
  if (!v) cancelRevoke()
}
</script>

<template>
  <section data-col="editor" class="flex h-full min-w-0 flex-col bg-grouped-bg text-ink">
    <ScrollArea class="min-h-0 flex-1">
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-4 pb-safe md:space-y-7 md:px-8 md:pt-8 md:pb-12">
        <header class="hidden items-center justify-between gap-2 md:flex">
          <div class="hidden min-w-0 flex-1 items-center gap-2 md:flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="返回设置"
              class="-ml-2 flex-none rounded-full text-ink-2"
              as="a"
              href="/settings"
              @click.prevent="back('/settings')"
            >
              <ArrowLeft class="size-4" />
            </Button>
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">连接</h1>
          </div>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新连接与供应商状态"
                class="size-11 flex-none rounded-full text-ink-2 md:size-8"
                :disabled="SETTINGS.connectionsState === 'loading'"
                @click="void loadConnections(mine); void loadMedia(mine)"
              >
                <RefreshCw class="size-4" :class="SETTINGS.connectionsState === 'loading' ? 'animate-spin' : ''" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>刷新</TooltipContent>
          </Tooltip>
        </header>

        <!-- 配对码 -->
        <section class="space-y-2" aria-labelledby="pairing-cap">
          <h2 id="pairing-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">配对新助手</h2>
          <div class="ios-group space-y-3.5 px-4 py-4 md:px-5">
            <p class="text-ui leading-6 text-ink-2 md:leading-7">生成连接码后，在助手中运行连接命令。连接码仅可使用一次，10 分钟内有效，重新生成后旧码失效。</p>
            <div class="flex flex-wrap items-center gap-2">
              <Button size="sm" class="min-h-11 rounded-full px-4 text-ui font-medium sm:min-h-9" :disabled="SETTINGS.codePending" data-generate @click="onGenerate">
                <IconLink class="size-4" />{{ code && !codeExpired ? '重新生成连接码' : '生成连接码' }}
              </Button>
            </div>
            <div v-if="code" class="space-y-3 rounded-xl bg-grouped-bg/75 p-3 md:p-4">
              <div class="flex flex-wrap items-center gap-2">
                <code class="max-w-full select-all break-all rounded-lg bg-grouped-card px-3 py-2 font-mono text-ui tracking-wide ring-1 ring-line" data-pairing-code>{{ code.code }}</code>
                <Tooltip>
                  <TooltipTrigger as-child>
                    <Button variant="ghost" size="icon" :aria-label="SETTINGS.copied === 'ok' ? '已复制' : '复制连接命令'" class="size-11 rounded-full text-ink-2 md:size-8" @click="copyCommand">
                      <Transition name="icon-pop" mode="out-in">
                        <IconCheck v-if="SETTINGS.copied === 'ok'" key="copied" class="size-4 text-accent-brand" />
                        <Copy v-else key="copy" class="size-4" />
                      </Transition>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{{ SETTINGS.copied === 'ok' ? '已复制' : '复制命令' }}</TooltipContent>
                </Tooltip>
                <span v-if="!codeStale && !codeExpired" class="text-meta text-ink-3" data-countdown>{{ countdown }} 后过期</span>
              </div>
              <p v-if="codeStale" role="alert" class="text-meta text-brand">这个码已被更新的码取代，不能再用。请复制最新的一条命令。</p>
              <p v-else-if="codeExpired" role="alert" class="text-meta text-brand">这个码已经过期。重新生成一个。</p>
              <div>
                <span class="mb-1.5 block text-meta font-medium text-ink-2">连接命令</span>
                <div class="flex items-center gap-2">
                  <input
                    readonly
                    :value="command"
                    aria-label="连接命令"
                    class="h-11 min-w-0 flex-1 select-all rounded-lg border border-line bg-grouped-card px-3 font-mono text-field sm:h-9"
                    @focus="selectFallback"
                    @click="selectFallback"
                  >
                  <Button variant="outline" size="sm" class="min-h-11 flex-none rounded-full px-3.5 text-ui shadow-none sm:min-h-9" @click="copyCommand">复制</Button>
                </div>
                <p v-if="SETTINGS.copied === 'fallback'" class="mt-1.5 text-meta text-ink-3">剪贴板不可用，请手动全选复制。</p>
              </div>
            </div>
            <p v-if="SETTINGS.codeError" role="alert" class="text-meta text-brand">{{ SETTINGS.codeError }}</p>
          </div>
        </section>

        <!-- 有效连接 -->
        <section class="space-y-2" aria-labelledby="active-cap">
          <div class="flex items-center justify-between px-4 md:px-5">
            <h2 id="active-cap" class="text-meta font-medium text-ink-3 md:text-cap md:font-semibold md:tracking-wide">有效连接</h2>
            <Button variant="ghost" size="icon" class="size-9 rounded-full text-ink-2 md:hidden"
              aria-label="刷新连接与供应商状态" :disabled="SETTINGS.connectionsState === 'loading'"
              @click="void loadConnections(mine); void loadMedia(mine)">
              <RefreshCw class="size-4" :class="{ 'animate-spin': SETTINGS.connectionsState === 'loading' }" />
            </Button>
          </div>
          <div class="ios-group">
            <div v-if="SETTINGS.connectionsState === 'loading' && !SETTINGS.connections.length" role="status" class="space-y-2.5 p-4 md:p-5">
              <span class="sr-only">正在读取…</span>
              <div class="atelier-skeleton h-10 w-full animate-pulse" aria-hidden="true" />
              <div class="atelier-skeleton h-10 w-5/6 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="SETTINGS.connectionsState === 'error'" class="space-y-2 p-4 text-ui text-ink-2 md:p-5">
              <p>连接列表没有读出来。</p>
              <p class="text-meta text-ink-3">{{ SETTINGS.connectionsError }}</p>
              <Button variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="void loadConnections(mine)">重试</Button>
            </div>
            <p v-else-if="!active.length" class="px-4 py-4 text-ui text-ink-3 md:px-5">暂无已连接的助手。</p>
            <ul v-else class="ios-list md:[--ios-divider-inset:1.25rem]" data-connections>
              <li v-for="c in active" :key="c.connectionId" class="flex min-h-14 items-center gap-3 px-4 py-3 md:px-5">
                <div class="min-w-0 flex-1">
                  <p class="truncate text-ui font-medium text-ink">{{ c.clientName }}</p>
                  <p class="mt-0.5 text-meta text-ink-3">连接于 {{ fmtTime(c.createdAt) }}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  class="min-h-10 flex-none rounded-full px-3.5 text-ui text-ink-2 shadow-none sm:min-h-8"
                  :disabled="SETTINGS.revoking || !!SETTINGS.revokedOk[c.connectionId]"
                  :aria-label="`撤销 ${c.clientName} 的连接`"
                  @click="askRevoke(c)"
                >撤销</Button>
              </li>
            </ul>
          </div>
        </section>

        <!-- 撤销记录 -->
        <section v-if="revoked.length" class="space-y-2" aria-labelledby="revoked-cap">
          <h2 id="revoked-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">撤销记录</h2>
          <ul class="ios-group ios-list md:[--ios-divider-inset:1.25rem]">
            <li v-for="c in revoked" :key="c.connectionId" class="flex min-h-14 items-center gap-3 px-4 py-3 md:px-5">
              <div class="min-w-0 flex-1">
                <p class="truncate text-ui text-ink-2">{{ c.clientName }}</p>
                <p class="mt-0.5 text-meta text-ink-3">撤销于 {{ fmtTime(c.revokedAt!) }}</p>
              </div>
            </li>
          </ul>
        </section>

        <!-- 出图供应商 -->
        <section class="space-y-2" aria-labelledby="media-cap"
          :class="{ 'max-md:hidden': SETTINGS.media?.status === 'unconfigured' }">
          <h2 id="media-cap" class="px-4 text-meta font-medium text-ink-3 md:px-5 md:text-cap md:font-semibold md:tracking-wide">出图供应商</h2>
          <div class="ios-group px-4 py-3.5 md:px-5">
            <div v-if="SETTINGS.mediaState === 'loading' && !SETTINGS.media" role="status" class="space-y-2">
              <span class="sr-only">正在读取…</span>
              <div class="atelier-skeleton h-5 w-44 animate-pulse" aria-hidden="true" />
            </div>
            <div v-else-if="SETTINGS.mediaState === 'error'" class="space-y-2 text-ui text-ink-2">
              <p>供应商状态没有读出来。</p>
              <p class="text-meta text-ink-3">{{ SETTINGS.mediaError }}</p>
              <Button variant="outline" size="sm" class="min-h-11 rounded-full sm:min-h-8" @click="void loadMedia(mine)">重试</Button>
            </div>
            <p v-else-if="SETTINGS.media" class="text-ui font-medium" :class="mediaTone" data-media-status>{{ mediaLabel }}</p>
          </div>
        </section>

        <!-- 安装与连接帮助 -->
        <AtelierDisclosure title="如何连接助手" class="ios-group px-4 py-1.5 md:px-5" summary-class="min-h-11 py-2 text-row text-ink">
          <dl class="ios-list mt-1 rounded-xl bg-grouped-bg/75 text-ui leading-6 text-ink-2 [--ios-divider-inset:0.875rem] md:leading-7">
            <div class="p-3.5">
              <dt class="font-semibold text-ink">Hermes</dt>
              <dd class="mt-0.5 text-ink-2">在 Hermes 私聊里发送 <code class="rounded-md bg-grouped-card px-1.5 py-0.5 font-mono text-meta ring-1 ring-line">sth personal connect 连接码</code>，或把连接命令交给 Hermes 插件。</dd>
            </div>
            <div class="p-3.5">
              <dt class="font-semibold text-ink">Codex</dt>
              <dd class="mt-0.5 text-ink-2">在 Codex 终端里运行 <code class="rounded-md bg-grouped-card px-1.5 py-0.5 font-mono text-meta ring-1 ring-line">sth personal connect 连接码</code>，连接会保存为 MCP 客户端。</dd>
            </div>
            <div class="p-3.5">
              <dt class="font-semibold text-ink">Antigravity</dt>
              <dd class="mt-0.5 text-ink-2">在 Antigravity 的 MCP 配置里加入 Sth，再用上面的连接码完成配对。</dd>
            </div>
          </dl>
        </AtelierDisclosure>
      </div>
    </ScrollArea>

    <AlertDialog :open="revokeOpen" @update:open="onRevokeOpen">
      <AlertDialogContent v-if="SETTINGS.revokeTarget" class="gap-5 rounded-2xl sm:max-w-[420px]">
        <AlertDialogHeader>
          <AlertDialogTitle class="text-head">撤销「{{ SETTINGS.revokeTarget.clientName }}」的连接？</AlertDialogTitle>
          <AlertDialogDescription class="text-meta leading-relaxed">撤销后这个助手立刻连不上本工作区，需要重新生成连接码再配对。撤销记录会保留在列表里。</AlertDialogDescription>
        </AlertDialogHeader>
        <p v-if="SETTINGS.revokeError" role="alert" class="text-meta text-brand">{{ SETTINGS.revokeError }}</p>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="SETTINGS.revoking">取消</AlertDialogCancel>
          <Button class="rounded-full bg-brand text-brand-foreground hover:bg-brand/90" :disabled="SETTINGS.revoking" data-revoke-ok @click="void confirmRevoke(mine)">{{ SETTINGS.revoking ? '正在撤销' : '撤销连接' }}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
</template>
