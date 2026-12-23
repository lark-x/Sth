<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, useId, watch } from 'vue'
import { CheckIcon as Check, DocumentDuplicateIcon as Copy, LinkIcon as Link2 } from '@heroicons/vue/24/outline'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { useRouter } from '../navigation/context'
import { describe, issueCode as issueConnectionCode, listConnections } from '../settings/rest'
import type { Connection, PairingCode } from '../settings/rest'

const props = defineProps<{ open: boolean; activeProjectTitle?: string }>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  statusChange: [activeCount: number]
}>()

const { navigate } = useRouter()

const uid = useId()
const connections = ref<Connection[]>([])
const connectionsLoaded = ref(false)
const connectionsBusy = ref(false)
const connectionsError = ref('')
const code = ref<PairingCode | null>(null)
const codeBusy = ref(false)
const codeError = ref('')
const now = ref(Date.now())
const copies = reactive<Record<string, 'pending' | 'ok' | 'fallback' | undefined>>({})
const active = computed(() => connections.value.filter(item => !item.revokedAt))
const projectTitle = computed(() => props.activeProjectTitle?.trim() || '我的第一部作品')
const prompts = computed(() => [
  {
    id: 'world', title: '从设定开始',
    text: `我已连接 Sth 工作区，请帮我在《${projectTitle.value}》中整理世界视觉圣经、创建主角设定，并提交 2 条待我确认的核心设定提案。`,
  },
  {
    id: 'story', title: '继续写故事',
    text: `请先读取 Sth 中《${projectTitle.value}》的已有设定与已确认决定，拟定第一章并写一幕候选稿；需要拍板的内容请提交提案，保留给我审阅后确认和定稿采用。`,
  },
])
const remainingSeconds = computed(() => {
  const expiry = code.value ? Date.parse(code.value.expiresAt) : 0
  return Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - now.value) / 1000)) : 0
})
const countdown = computed(() => `${Math.floor(remainingSeconds.value / 60)}:${String(remainingSeconds.value % 60).padStart(2, '0')}`)

let disposed = false
let pollTimer: ReturnType<typeof setInterval> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined
let trigger: HTMLElement | null = null
let copyEpoch = 0

function resetCopyFeedback() {
  copyEpoch++
  for (const key of Object.keys(copies)) delete copies[key]
}

async function refreshConnections() {
  if (connectionsBusy.value || disposed) return
  connectionsBusy.value = true
  try {
    const result = await listConnections()
    if (disposed) return
    connections.value = result.items
    connectionsLoaded.value = true
    connectionsError.value = ''
    // Keep the workbench header current even when this dialog is closed.
    emit('statusChange', active.value.length)
  } catch (error) {
    if (!disposed) connectionsError.value = describe(error)
  } finally {
    if (!disposed) connectionsBusy.value = false
  }
}

function resumePolling() {
  if (pollTimer) clearInterval(pollTimer)
  if (!document.hidden) void refreshConnections()
  pollTimer = setInterval(() => {
    if (!document.hidden) void refreshConnections()
  }, props.open ? 5000 : 30000)
}

function updateClock() {
  now.value = Date.now()
  if (clockTimer) clearInterval(clockTimer)
  clockTimer = undefined
  if (props.open && code.value && remainingSeconds.value > 0) {
    clockTimer = setInterval(() => {
      now.value = Date.now()
      if (!remainingSeconds.value && clockTimer) {
        clearInterval(clockTimer)
        clockTimer = undefined
      }
    }, 1000)
  }
}

function onVisible() {
  if (document.hidden) return
  updateClock()
  void refreshConnections()
}

watch(() => props.open, () => {
  resetCopyFeedback()
  resumePolling()
  updateClock()
})
watch(projectTitle, resetCopyFeedback)
onMounted(() => {
  resumePolling()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
})
onUnmounted(() => {
  disposed = true
  copyEpoch++
  if (pollTimer) clearInterval(pollTimer)
  if (clockTimer) clearInterval(clockTimer)
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('focus', onVisible)
})

async function generateCode() {
  if (codeBusy.value) return
  codeBusy.value = true
  codeError.value = ''
  // A new issuance invalidates the old code, even if its response is lost.
  code.value = null
  resetCopyFeedback()
  updateClock()
  try {
    const result = await issueConnectionCode()
    if (disposed) return
    code.value = result
    updateClock()
  } catch (error) {
    if (!disposed) codeError.value = `${describe(error)}。请重新生成连接码，并使用最后一次生成的码。`
  } finally {
    if (!disposed) codeBusy.value = false
  }
}

async function copyText(key: string, text: string) {
  if (copies[key] === 'pending') return
  if (key === 'code' && (!code.value || Date.parse(code.value.expiresAt) <= Date.now())) return
  const epoch = copyEpoch
  copies[key] = 'pending'
  try {
    await navigator.clipboard.writeText(text)
    if (!disposed && epoch === copyEpoch) copies[key] = 'ok'
  } catch {
    if (disposed || epoch !== copyEpoch) return
    copies[key] = 'fallback'
    await nextTick()
    if (!disposed && epoch === copyEpoch) document.getElementById(`${uid}-${key}`)?.focus()
  }
}

function selectText(event: Event) {
  (event.target as HTMLInputElement | HTMLTextAreaElement).select()
}
function rememberTrigger() {
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
}
function restoreFocus(event: Event) {
  if (trigger?.isConnected) {
    event.preventDefault()
    trigger.focus({ preventScroll: true })
  }
}
function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString('zh-CN', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      :show-close-button="false"
      class="flex max-h-[90dvh] flex-col gap-0 overflow-hidden border-line bg-paper p-0 sm:max-w-2xl"
      @open-auto-focus="rememberTrigger"
      @close-auto-focus="restoreFocus"
    >
      <DialogHeader class="flex-none border-b border-line px-5 py-4 text-left">
        <div class="flex items-center justify-between gap-3">
          <DialogTitle as="h1" class="text-head font-semibold text-ink">连接 AI 助手</DialogTitle>
          <DialogClose as-child><Button variant="ghost" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8">关闭</Button></DialogClose>
        </div>
        <DialogDescription class="text-ui leading-relaxed text-ink-2">在熟悉的 AI 对话里创作，设定、角色与草稿会写入同一个 Sth 工作区。</DialogDescription>
      </DialogHeader>

      <ScrollArea class="min-h-0 flex-1 overscroll-contain">
        <div class="space-y-6 p-5">
          <section>
            <h2 class="text-row font-semibold text-ink">配对新助手</h2>
            <p class="mt-2 text-ui leading-relaxed text-ink-2">连接码 10 分钟内有效，仅可使用一次。重新生成会让上一个码失效；配对成功后的连接长期有效，直到你主动撤销。</p>
            <Button variant="default" class="mt-4 min-h-11 rounded-full px-4 text-ui sm:min-h-9" :disabled="codeBusy" :aria-busy="codeBusy" @click="generateCode">
              <Link2 class="size-4" aria-hidden="true" />{{ codeBusy ? '正在生成连接码…' : '生成 10 分钟连接码' }}
            </Button>
            <p v-if="codeError" role="alert" class="mt-2 text-ui text-brand">{{ codeError }}</p>
            <div v-if="code" class="atelier-inset mt-4 rounded-xl p-4">
              <label :for="`${uid}-code`" class="text-meta font-medium text-ink-2">本次连接码</label>
              <div class="mt-2 flex flex-wrap items-center gap-3">
                <Input :id="`${uid}-code`" :model-value="code.code" readonly class="min-w-0 flex-1 rounded-lg bg-paper font-mono text-head tracking-widest sm:text-head" :aria-describedby="`${uid}-expiry`" @focus="selectText" @click="selectText" />
                <Button variant="outline" class="min-h-11 rounded-lg px-4 text-ui sm:min-h-9" :disabled="!remainingSeconds || copies.code === 'pending'" @click="copyText('code', code.code)">
                  <Transition name="icon-pop" mode="out-in">
                    <Check v-if="copies.code === 'ok'" key="copied" class="size-4 text-accent-brand" aria-hidden="true" />
                    <Copy v-else key="copy" class="size-4" aria-hidden="true" />
                  </Transition>
                  <span>{{ copies.code === 'ok' ? '已复制' : '复制连接码' }}</span>
                </Button>
              </div>
              <p :id="`${uid}-expiry`" class="mt-2 text-meta" :class="remainingSeconds ? 'text-ink-2' : 'text-brand'">
                {{ remainingSeconds ? `${countdown} 后过期 · 截止 ${dateLabel(code.expiresAt)}` : '连接码已过期，请重新生成。' }}
              </p>
              <p role="status" class="mt-1 text-meta text-ink-2">{{ copies.code === 'ok' ? '已复制连接码。' : copies.code === 'fallback' ? '剪贴板不可用，请全选上方连接码手动复制。' : '' }}</p>
            </div>
          </section>

          <section>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-row font-semibold text-ink">{{ connectionsLoaded ? active.length ? `AI 已连接 (${active.length})` : '未连接 AI' : 'AI 助手连接状态' }}</h2>
              <Button variant="ghost" size="sm" class="min-h-11 rounded-full text-ui sm:min-h-8" :disabled="connectionsBusy" @click="refreshConnections">{{ connectionsBusy ? '正在读取…' : '刷新状态' }}</Button>
            </div>
            <div v-if="connectionsError" role="status" class="mt-2 text-ui text-brand">
              {{ connectionsError }}。请刷新状态重试。{{ connectionsLoaded ? '下面保留上次读取的连接。' : '' }}
            </div>
            <p v-if="!connectionsLoaded && !connectionsError" class="mt-2 text-ui text-ink-2">正在读取连接列表…</p>
            <p v-else-if="connectionsLoaded && !active.length" class="mt-2 text-ui text-ink-2">还没有助手连接。生成连接码后，按下方说明完成配对。</p>
            <ul v-if="active.length" role="list" class="mt-2 divide-y divide-line">
              <li v-for="connection in active" :key="connection.connectionId" class="py-3">
                <p class="break-words text-ui font-medium text-ink">{{ connection.clientName }}</p>
                <p class="mt-1 text-meta text-ink-2">连接于 <time :datetime="connection.createdAt">{{ dateLabel(connection.createdAt) }}</time></p>
              </li>
            </ul>
            <Button as="a" href="/settings/connections" variant="ghost" size="sm" class="mt-2 min-h-11 rounded-full text-ui sm:min-h-8" @click.prevent="emit('update:open', false); navigate('/settings/connections', { transition: 'push' })">管理连接与撤销权限</Button>
          </section>

          <section class="atelier-surface-group p-5">
            <h2 class="text-row font-semibold text-ink">可直接复制给 AI 的开场指令</h2>
            <p class="mt-2 break-words text-meta text-ink-2">完成配对后，在 AI 对话里发送。当前作品：{{ projectTitle }}</p>
            <div v-for="prompt in prompts" :key="prompt.id" class="mt-5">
              <h3 class="text-ui font-medium text-ink">{{ prompt.title }}</h3>
              <Textarea v-if="copies[prompt.id] === 'fallback'" :id="`${uid}-${prompt.id}`" :model-value="prompt.text" readonly :aria-label="`${prompt.title}指令，可全选复制`" class="mt-2 rounded-lg bg-paper text-body shadow-none sm:text-ui" @focus="selectText" @click="selectText" />
              <p v-else class="mt-2 select-all break-words text-ui leading-7 text-ink-2">{{ prompt.text }}</p>
              <div class="mt-3 flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" class="min-h-11 rounded-lg px-4 text-ui sm:min-h-8" :aria-label="`复制指令：${prompt.title}`" :disabled="copies[prompt.id] === 'pending'" @click="copyText(prompt.id, prompt.text)">
                  <Transition name="icon-pop" mode="out-in">
                    <Check v-if="copies[prompt.id] === 'ok'" key="copied" class="size-4 text-accent-brand" aria-hidden="true" />
                    <Copy v-else key="copy" class="size-4" aria-hidden="true" />
                  </Transition>
                  <span>{{ copies[prompt.id] === 'ok' ? '已复制' : '复制指令' }}</span>
                </Button>
                <span role="status" class="text-meta text-ink-2">{{ copies[prompt.id] === 'ok' ? '已复制' : copies[prompt.id] === 'fallback' ? '剪贴板不可用，请在上方文本框中全选复制。' : '' }}</span>
              </div>
            </div>
          </section>

          <section>
            <h2 class="text-row font-semibold text-ink">怎样连接到这个工作区</h2>
            <ul role="list" class="mt-3 space-y-3 text-ui leading-relaxed text-ink-2">
              <li><span class="font-medium text-ink">Hermes：</span>在已安装 Sth 插件的私聊里发送 <code class="break-all font-mono">sth personal connect 连接码</code>，随后即可对话写入。</li>
              <li><span class="font-medium text-ink">Codex：</span>启用 Sth 适配器后，在终端运行同一条连接命令，再让助手通过 Sth 工具写入本工作区。</li>
              <li><span class="font-medium text-ink">Antigravity：</span>在 MCP 配置里加入 Sth，使用连接码配对；生成的设定与草稿会直接出现在这里。</li>
            </ul>
          </section>
        </div>
      </ScrollArea>
    </DialogContent>
  </Dialog>
</template>
