<script setup lang="ts">
import type { Component } from 'vue'
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { BookOpen, FileText, Lightbulb } from '@lucide/vue'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { DOCS, SCENES } from './writing/docs'
import type { Col } from './writing/store'
import { LIBRARY, S, applyPath, freezeAndAwaitInflight, beginEdit, discardAllDrafts as discardWritingDrafts, doAdopt, endEdit, escape, hasUnsaved as writingUnsaved, hotJudgment, isAdoptedDoc, listModel, moveCol, openDoc, sceneOf, start, stepLib, stepList, stepView, switchCompareSide } from './writing/store'
import { P, restorePendingWrites as restorePanelWrites } from './panel/panel'
import EditorPane from './writing/EditorPane.vue'
import LibraryPane from './library/LibraryPane.vue'
import { libItem } from './library/library'
import CreateDialog from './library/CreateDialog.vue'
import { CREATION, openCreation, takeCreationTarget } from './library/creation'
import ListPane from './writing/ListPane.vue'
import PanelPane from './panel/PanelPane.vue'
import CharacterPage from './characters/CharacterPage.vue'
import { CHARACTERS, discardAllDrafts as discardCharacterDrafts, hasUnsaved as charactersUnsaved, restorePendingWrites as restoreCharacterWrites } from './characters/store'
import SourcePage from './sources/SourcePage.vue'
import EntityPage from './entities/EntityPage.vue'
import { ENTITIES, discardAllDrafts as discardEntityDrafts, hasUnsaved as entitiesUnsaved, restorePendingWrites as restoreEntityWrites } from './entities/store'
import { KIND_LABEL as ENTITY_KINDS, entityHref, type EntityKind } from './entities/types'
import { discardAllDrafts as discardProfileDrafts, hasUnsaved as profilesUnsaved, restorePendingWrites as restoreProfileWrites } from './settings/projects'
import { SOURCES, discardAllDrafts as discardSourceDrafts, hasUnsaved as sourcesUnsaved, restorePendingWrites as restoreSourceWrites } from './sources/store'
import { discardAllDrafts as discardGenerationDrafts, hasUnsaved as generationUnsaved, restorePendingWrites as restoreGenerationWrites } from './generation/store'
import SettingsPage from './settings/SettingsPage.vue'
import HomeDashboard from './workbench/HomeDashboard.vue'
import VaultPage from './vault/VaultPage.vue'
import TodayPage from './today/TodayPage.vue'
import WorkbenchHeader from './workbench/WorkbenchHeader.vue'
import WorkbenchShell from './workbench/WorkbenchShell.vue'
import TaskPage from './tasks/TaskPage.vue'
import type { TaskItem } from './tasks/types'
import { TASKS, filteredTasks } from './tasks/store'
import GenerationPage from './generation/GenerationPage.vue'
import DefinitionPage from './generation/DefinitionPage.vue'
import { GENERATION } from './generation/store'
import LegacyPage from './legacy/LegacyPage.vue'
import { LEGACY, legacyHref } from './legacy/store'
import type { SourceKind } from './sources/types'
import { parsePath, workbenchHref, workbenchStep } from './router'
import LoginScreen from './auth/LoginScreen.vue'
import { AUTH, expireAuth, initializeAuth } from './auth/store'

const editor = ref<InstanceType<typeof EditorPane> | null>(null)
const homeHeader = ref<InstanceType<typeof WorkbenchHeader>>()
const todayHeader = ref<InstanceType<typeof WorkbenchHeader>>()
const activeConnections = ref(0)
const workspaceMounted = ref(false)
let workspaceStarted = false

watch(() => AUTH.authenticated, authenticated => {
  if (!authenticated) { workspaceMounted.value = false; return }
  workspaceMounted.value = true
  if (workspaceStarted) return
  workspaceStarted = true
  void start()
  void restoreCharacterWrites()
  void restoreSourceWrites()
  void restoreGenerationWrites()
  void restoreEntityWrites()
  void restoreProfileWrites()
  void restorePanelWrites()
}, { flush: 'post' })

function onAuthRequired() { expireAuth() }

/** 完整地址（含查询）驱动正文区路由；popstate 与 pushState 都从这里进 */
const routePath = ref(location.pathname + location.search)
provide('routePath', routePath)
function syncRoute() { routePath.value = location.pathname + location.search }
/** 有未保存输入（含保存结果未确认、正在保存）的任一领域，离开页面或换路由前都要给作者一个明示 */
function anyUnsaved() { return writingUnsaved() || charactersUnsaved() || sourcesUnsaved() || generationUnsaved() || entitiesUnsaved() || profilesUnsaved() }
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (anyUnsaved()) e.preventDefault()
}
/** 应用内导航守卫：草稿存在 store 里，继续/返回都不丢；只有明确选「丢弃草稿」才清。
   popstate 无法取消，先放行再补询问，选「继续编辑」时回到原地址。 */
const leaveGuard = ref<{ proceed: () => void } | null>(null)
function requestLeave(proceed: () => void) {
  // Workbench profiles persist in the profile store and journal; Cast/Story own
  // persistent buffers too. Switching steps/projects retains those drafts.
  if (route.value.page === 'projects' && !writingUnsaved() && !charactersUnsaved() && !sourcesUnsaved() && !generationUnsaved() && !entitiesUnsaved()) { proceed(); return }
  if (!anyUnsaved()) { proceed(); return }
  leaveGuard.value = { proceed }
}
async function confirmLeave() {
  // 确认/取消唯一出口。丢弃语义（P1-7）：先把写作域还在防抖窗口里的定时器取消（绝不主动发送未落盘输入），
  // 再单独等已经在途的请求把已发送内容对账结清（回执/别名/pending 日志）；迟到 UI 回调由代次检查隔离。
  // 对账只管写作域；其他领域是手动保存，没有挂起的防抖提交。对账失败不拦丢弃（作者已明确选择）。
  const g = leaveGuard.value
  leaveGuard.value = null
  if (!g) return
  discardCharacterDrafts()
  discardSourceDrafts()
  discardGenerationDrafts()
  discardEntityDrafts()
  discardProfileDrafts()
  await freezeAndAwaitInflight()
  discardWritingDrafts()
  g.proceed()
}
function stayForEdit() {
  // reka AlertDialogAction 点击时 update:open(false) 先于 @click 触发（离页丢弃回归）：
  // 推迟一拍，让「丢弃草稿」的 confirmLeave 先同步把 leaveGuard 置 null——届时这里看到守卫已清即不再推回地址。
  // 「继续编辑」/Esc 关闭时守卫未被 confirmLeave 消费，一拍后仍在，正常推回原地址。
  setTimeout(() => {
    if (!leaveGuard.value) return
    leaveGuard.value = null
    // popstate 已经把地址换走了：回到进来前的地址，组件草稿还在
    if (routePath.value !== location.pathname + location.search) {
      history.pushState(null, '', routePath.value)
      void applyPath(location.pathname + location.search)
    }
  }, 0)
}
function onPopState() { requestLeave(() => { syncRoute(); void applyPath(location.pathname + location.search) }) }
function navigate(path: string) {
  requestLeave(() => {
    history.pushState(null, '', path)
    syncRoute()
    void applyPath(location.pathname + location.search)
  })
}
// writing store 内部导航只通知地址变了，不重新 applyPath（store 已处理焦点与数据）
function onInternalNavigate(event: Event) {
  const sync = () => {
    syncRoute()
    // 读写页内部地址（/、/diaries、/chapters、/drafts、/scenes）由 writing store 自己读数据并定焦点，
    // App 不重复 applyPath——applyPath 的列表落点会在同一个 tick 里盖掉方向键刚设好的资料库焦点。
    // 其他地址（Esc 退出、领域页链接）仍由路由驱动。
    const head = location.pathname.split('/').filter(Boolean)[0]
    if (['recent', 'diaries', 'chapters', 'drafts', 'scenes'].includes(head ?? '')) return
    void applyPath(location.pathname + location.search)
  }
  if ((event as CustomEvent<{ identified?: boolean }>).detail?.identified) sync()
  else requestLeave(sync)
}
provide('navigate', navigate)

/** 后端产出链接、但页面尚未重建的路径头：这里承接地址，等对应批次落地真实页面 */
const PENDING: Record<string, { lib: string, label: string }> = {}

const route = computed(() => {
  const { pathname, search, segments, head, id, revision, invalid } = parsePath(routePath.value)
  const params = new URLSearchParams(search)
  // 来源地址给 not-found 文案：用解码后的段拼回（如 /diaries/不存在的编号），作者看得懂是抄错还是旧链接。
  // location.pathname 是浏览器编码后的（%E4%B8%8D…），直接插进文案对中文用户不可读。
  const displayPath = segments.length ? `/${segments.join('/')}` : pathname
  const notFound = { page: 'not-found' as const, path: pathname, displayPath, id: undefined as string | undefined, revision: undefined as number | undefined, projectId: undefined as string | undefined, kind: undefined as SourceKind | undefined, q: undefined as string | undefined, invalid: true }
  // 段数或解码非法在 parsePath 里已判定：整个地址走受控 404，不抛异常、不兜底回首页。
  // 非法 revision（revision === -1）不算这里的致命非法，透传给各领域页/数据层显示 404。
  if (invalid && revision !== -1) return notFound
  const projectId = params.get('projectId') ?? undefined
  const sceneId = params.get('sceneId') ?? undefined
  const kindRaw = params.get('kind')
  const kind = kindRaw === 'setting' || kindRaw === 'inspiration' || kindRaw === 'excerpt' ? kindRaw as SourceKind : undefined
  const q = params.get('q') ?? undefined
  // 不带参数的 / 是首页「今天」；/?projectId= 与 /vault/:id 仍是资产馆（PRODUCT.md 网页结构）。
  if (!invalid && !head && !params.has('projectId')) return { page: 'today' as const, path: pathname, id, revision, projectId: undefined, kind, q, invalid }
  if (!invalid && (!head || head === 'vault')) return { page: 'vault' as const, path: pathname, id, revision, projectId: id || projectId, kind, q, invalid }
  if (!invalid && head === 'home') return { page: 'home' as const, path: pathname, id, revision, projectId, kind, q, invalid }
  if (!invalid && head === 'projects' && id) return { page: 'projects' as const, path: pathname, id, step: workbenchStep(params.get('step'), params.get('tab')), revision, projectId: id, kind, q, invalid }
  // characters/sources 的地址形状与非法 revision 都交给领域页处理，领域页显示领域 404 文案
  if (head === 'characters' && segments.length <= 3) return { page: 'characters' as const, path: pathname, id, revision, projectId, kind, q, invalid }
  if (head === 'sources' && segments.length <= 3) return { page: 'sources' as const, path: pathname, id, revision, projectId, kind, q, invalid }
  if (head === 'entities') return { page: 'entities' as const, path: pathname, id, revision, projectId, kind: kindRaw && Object.hasOwn(ENTITY_KINDS, kindRaw) ? kindRaw as EntityKind : undefined, q, invalid }
  if (!invalid && head === 'settings' && (segments.length === 1 || (segments.length === 2 && ['connections', 'projects'].includes(segments[1]!)))) return { page: 'settings' as const, path: pathname, id, revision, projectId, kind, q, invalid }
  // 任务列表：/jobs 与 /tasks 同一页；详情地址是后端产出的任务 href（/jobs/:id、/generation-batches/:id、/generations/:id、/research/:id）
  // 列表消费 ?kind= 筛选（任务类与资料类共用参数名，按页面各自取值）；详情页的 kind 由路径头决定，不看查询
  if (!invalid && (head === 'jobs' || head === 'tasks')) {
    const taskKind = kindRaw === 'media' || kindRaw === 'batch' || kindRaw === 'writing' || kindRaw === 'research' ? kindRaw as TaskItem['kind'] : undefined
    if (segments.length === 1) return { page: 'tasks' as const, path: pathname, kind: taskKind, href: undefined, revision, projectId, q, invalid }
    if (segments.length === 2) return { page: 'tasks' as const, path: pathname, kind: 'media' as const, href: pathname, revision, projectId, q, invalid }
  }
  if (!invalid && head === 'generation-batches') {
    if (segments.length === 1) return { page: 'generation-batches' as const, path: pathname, revision, projectId, q, invalid }
    if (segments.length === 2) return { page: 'tasks' as const, path: pathname, kind: 'batch' as const, href: pathname, revision, projectId, q, invalid }
  }
  if (!invalid && head === 'generations') {
    const sub = segments[2]
    if (segments.length === 1) return { page: 'generations' as const, path: pathname, id: undefined, sub: 'detail' as const, resultId: undefined, revision, projectId, q, invalid }
    if (segments.length === 2) return { page: 'generations' as const, path: pathname, id, sub: 'detail' as const, resultId: undefined, revision, projectId, q, invalid }
    if (segments.length === 3 && sub === 'prompt') return { page: 'generations' as const, path: pathname, id, sub: 'prompt' as const, resultId: undefined, revision, projectId, q, invalid }
    // 结果地址的段是 generationId（后端 result.href 就是 /generations/:generationId/result），不是 resultId；
    // 真正的 resultId 由 generations.get 的 result.resultId 给出
    if (segments.length === 3 && sub === 'result') return { page: 'generations' as const, path: pathname, id, sub: 'result' as const, resultId: undefined, revision, projectId, q, invalid }
  }
  if (!invalid && ['templates', 'writing-requirements', 'generation-plans'].includes(head) && segments.length <= 2) {
    const defKind = (head === 'templates' ? 'template' : head === 'writing-requirements' ? 'requirement' : 'plan') as 'template' | 'requirement' | 'plan'
    return { page: 'definitions' as const, path: pathname, defKind, id, revision, projectId, q, invalid }
  }
  if (!invalid && ['judgments', 'events', 'narratives', 'branches', 'media', 'compositions'].includes(head) && segments.length <= 2) {
    const legacyKind = (head === 'judgments' ? 'judgment' : head === 'events' ? 'event' : head === 'narratives' ? 'narrative' : head === 'branches' ? 'branch' : head === 'media' ? 'media' : 'composition') as 'judgment' | 'event' | 'narrative' | 'branch' | 'media' | 'composition'
    return { page: 'legacy' as const, path: pathname, legacyKind, id, revision, projectId, sceneId, q, invalid }
  }
  // 外部研究：列表与详情都走任务域（/research 渲染 TaskList preset-kind="research"）
  if (!invalid && head === 'research') {
    if (segments.length === 1) return { page: 'tasks' as const, path: pathname, kind: 'research' as const, href: undefined, revision, projectId, q, invalid }
    if (segments.length === 2) return { page: 'tasks' as const, path: pathname, kind: 'research' as const, href: pathname, revision, projectId, q, invalid }
  }
  // 读写页深链接：日记/章节/稿件/场景消费 id 与 revision（场景、章节的 ?revision= 也落在 S.revision）。
  // 形状严格：只收 /head 与 /head/:id 两种；多余片段（如 /diaries/a/b）上面已按段数 404。
  const writingHead = ['recent', 'diaries', 'chapters', 'drafts', 'scenes'].includes(head)
  if (!invalid && writingHead && segments.length <= 2) {
    return { page: 'writing' as const, path: pathname, id, revision, projectId: undefined, kind: undefined, q: undefined, invalid: false }
  }
  return notFound
})

// 进入任何非读写页时逻辑焦点落在正文（领域列表在正文区，方向键/Enter 由 onDomainKey 接管）；
// 返回读写页时回到列表。不能用 popstate 之外的方式再推导，直接看路由。
watch(() => route.value.page, page => {
  if (page !== 'writing' && S.focus !== 'editor' && S.focus !== 'lib') S.focus = 'editor'
  if (page === 'writing' && !['lib', 'list', 'editor', 'panel'].includes(S.focus)) S.focus = 'list'
}, { immediate: true })

// 领域集合的选中项与行 id。每个领域一份小适配：行 id、选中读写、详情地址、集合地址都在路由表里显式给出，
// 不由渲染组件类型反推业务 URL（/templates Esc 回 /templates，/media、/research 回各自集合，绝不拼 /definitions、/legacy）。
interface DomainAdapter {
  ids: () => string[]
  selected: () => string | null
  select: (id: string | null) => void
  detailHref: (id: string) => string
  collectionHref: () => string
  isCollection: () => boolean
}
/** 旧页面键盘行源与可见列表一致：q 过滤后的集合（P1-8）。research 的 /research 列表渲染 TaskList，走 tasks 适配。 */
function legacyIds(): string[] {
  const kind = route.value.page === 'legacy' ? route.value.legacyKind : undefined
  const list = kind === 'judgment' ? LEGACY.judgments : kind === 'event' ? LEGACY.events : kind === 'narrative' ? LEGACY.narratives
    : kind === 'branch' ? LEGACY.branches : kind === 'media' ? LEGACY.media : LEGACY.compositions
  const q = (route.value.q ?? '').trim().toLowerCase()
  const visible = q ? list.filter(x => String((x as { title?: string, name?: string }).title ?? (x as { name?: string }).name ?? '').toLowerCase().includes(q)) : list
  return visible.map(x => String((x as unknown as Record<string, unknown>)[`${kind}Id`] ?? ''))
}
const DOMAIN: Record<string, DomainAdapter> = {
  entities: {
    ids: () => ENTITIES.list.map(e => e.entityId),
    selected: () => ENTITIES.selectedId,
    select: id => { ENTITIES.selectedId = id },
    detailHref: id => entityHref(id, route.value.page === 'entities' ? route.value : {}),
    collectionHref: () => entityHref(undefined, route.value.page === 'entities' ? route.value : {}),
    isCollection: () => route.value.path === '/entities',
  },
  characters: {
    ids: () => CHARACTERS.list.map(c => c.characterId),
    selected: () => CHARACTERS.selectedId,
    select: id => { CHARACTERS.selectedId = id },
    detailHref: id => `/characters/${encodeURIComponent(id)}`,
    collectionHref: () => '/characters',
    isCollection: () => route.value.path === '/characters',
  },
  sources: {
    ids: () => SOURCES.list.map(x => x.sourceId),
    selected: () => SOURCES.selectedId,
    select: id => { SOURCES.selectedId = id },
    detailHref: id => {
      const params = new URLSearchParams()
      if (route.value.kind) params.set('kind', route.value.kind)
      if (route.value.q) params.set('q', route.value.q)
      if (route.value.projectId) params.set('projectId', route.value.projectId)
      return `/sources/${encodeURIComponent(id)}${params.size ? `?${params}` : ''}`
    },
    collectionHref: () => {
      const params = new URLSearchParams()
      if (route.value.kind) params.set('kind', route.value.kind)
      if (route.value.q) params.set('q', route.value.q)
      if (route.value.projectId) params.set('projectId', route.value.projectId)
      return `/sources${params.size ? `?${params}` : ''}`
    },
    isCollection: () => route.value.path === '/sources',
  },
  generations: {
    ids: () => GENERATION.generations.map(x => x.href),
    selected: () => GENERATION.selected,
    select: href => { GENERATION.selected = href },
    detailHref: href => href,
    collectionHref: () => '/generations',
    isCollection: () => route.value.path === '/generations',
  },
  tasks: {
    // 键盘行源与可见列表一致：filteredTasks（kind 筛选后的集合）。href 即详情地址，天然唯一。
    ids: () => filteredTasks().map(x => x.href),
    selected: () => TASKS.selectedHref,
    select: href => { TASKS.selectedHref = href },
    detailHref: href => href,
    collectionHref: () => {
      if (route.value.kind === 'research') return '/research'
      return route.value.kind ? `/jobs?kind=${route.value.kind}` : '/jobs'
    },
    isCollection: () => route.value.path === '/jobs' || route.value.path === '/tasks' || route.value.path === '/research',
  },
  definitions: {
    // 键盘行源与可见列表一致：DefinitionList 无前端过滤，直接取当前 defKind 集合
    ids: () => {
      const kind = route.value.page === 'definitions' ? route.value.defKind : undefined
      const list = kind === 'template' ? GENERATION.templates : kind === 'requirement' ? GENERATION.requirements : GENERATION.plans
      return list.map(x => String((x as unknown as Record<string, unknown>)[`${kind}Id`] ?? ''))
    },
    selected: () => GENERATION.selected,
    select: key => { GENERATION.selected = key },
    detailHref: id => {
      const base = route.value.page === 'definitions' && route.value.defKind === 'requirement' ? '/writing-requirements'
        : route.value.page === 'definitions' && route.value.defKind === 'plan' ? '/generation-plans' : '/templates'
      return `${base}/${encodeURIComponent(id)}`
    },
    collectionHref: () => route.value.page === 'definitions' && route.value.defKind === 'requirement' ? '/writing-requirements'
      : route.value.page === 'definitions' && route.value.defKind === 'plan' ? '/generation-plans' : '/templates',
    isCollection: () => route.value.page === 'definitions' && !route.value.id,
  },
  legacy: {
    ids: legacyIds,
    selected: () => LEGACY.selected,
    select: key => { LEGACY.selected = key },
    // 鼠标、Enter、Esc 共用同一个 URL 构造函数：scope 与搜索词 q 由它统一贯通（P2-2）
    detailHref: id => legacyHref(
      (route.value.page === 'legacy' ? route.value.legacyKind : undefined) ?? 'judgment', id,
      { sceneId: route.value.page === 'legacy' ? route.value.sceneId : undefined, projectId: route.value.projectId, q: route.value.q }),
    collectionHref: () => legacyHref(
      (route.value.page === 'legacy' ? route.value.legacyKind : undefined) ?? 'judgment', undefined,
      { sceneId: route.value.page === 'legacy' ? route.value.sceneId : undefined, projectId: route.value.projectId, q: route.value.q }),
    isCollection: () => route.value.page === 'legacy' && !route.value.id,
  },
}
const domain = computed<DomainAdapter | undefined>(() => DOMAIN[route.value.page as string])
// 任务列表 store 的选中用 href（行 href 即详情地址）；生成定义与旧页面的选中用 `${kind}:${id}` 便于跨类型共存
const domainKey = (id: string) => route.value.page === 'definitions' && route.value.defKind ? `${route.value.defKind}:${id}`
  : route.value.page === 'legacy' ? `${route.value.legacyKind}:${id}` : id
function domainIds() { return domain.value?.ids() ?? [] }
function domainSelected() { return domain.value?.selected() ?? null }
function selectDomain(id: string | null) {
  if (id === null) { domain.value?.select(null); return }
  domain.value?.select(route.value.page === 'tasks' ? id : domainKey(id))
}
function domainCollectionHref() { return domain.value?.collectionHref() ?? '/recent' }
function domainDetailHref(id: string) { return domain.value?.detailHref(id) ?? '/' }
function domainCollection() { return domain.value?.isCollection() ?? false }
function stepDomain(dir: number) {
  const ids = domainIds()
  if (!ids.length) return
  // 选中值对 definitions/legacy 是 `${kind}:${id}` 行键；还原成裸 ID 再定位
  const sel = domainSelected() ?? ''
  const selId = sel.includes(':') && (route.value.page === 'definitions' || route.value.page === 'legacy') ? sel.slice(sel.indexOf(':') + 1) : sel
  const current = ids.indexOf(selId)
  const next = current < 0 ? (dir > 0 ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, current + dir))
  selectDomain(ids[next]!)
}
function openDomain() {
  // 选中值对 definitions/legacy 是 `${kind}:${id}` 行键；先还原成裸 ID，再统一走选中与详情地址（P2-1）
  const sel = domainSelected() ?? domainIds()[0]
  if (!sel) return
  const id = sel.includes(':') && (route.value.page === 'definitions' || route.value.page === 'legacy') ? sel.slice(sel.indexOf(':') + 1) : sel
  selectDomain(id)
  navigate(domainDetailHref(id))
}
function escapeDomain() {
  if (route.value.page === 'projects') S.focus = 'lib'
  else if (!domainCollection()) navigate(domainCollectionHref())
  else S.focus = 'lib'
}
provide('domainEscape', escapeDomain)
function onDomainKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { if (S.focus !== 'lib') escapeDomain(); return }
  if (S.focus === 'lib') {
    if ((e.key === 'ArrowRight' || e.key === 'Enter') && libItem(S.lib)?.projectId && !libItem(S.lib)?.chapter) { navigate(libItem(S.lib)!.path); return }
    if (e.key === 'ArrowRight' || e.key === 'Enter') S.focus = 'editor'
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') stepLib(e.key === 'ArrowDown' ? 1 : -1)
    return
  }
  if (S.focus !== 'editor') return
  if (e.key === 'ArrowLeft') { S.focus = 'lib'; return }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    // 集合页用方向键移动选中项（roving tabindex 与 aria-selected 随行）；详情/管理页用方向键滚动正文
    if (domain.value && domainCollection()) { stepDomain(e.key === 'ArrowDown' ? 1 : -1); return }
    document.querySelector('[data-col="editor"] [data-slot="scroll-area"]')?.scrollBy({ top: e.key === 'ArrowDown' ? 120 : -120 })
    return
  }
  if (e.key === 'Enter') {
    if (domain.value && domainCollection()) { openDomain(); return }
    // 详情页 Enter 回集合（角色/资料保持原语义：Esc 与 Enter 都返回）
    if (domain.value) escapeDomain()
  }
}

const adoptDoc = computed(() => S.adoptPending ? DOCS[S.adoptPending] : undefined)
const adoptScene = computed(() => sceneOf(S.adoptPending))
const adoptCur = computed(() => {
  void S.tick
  const a = adoptScene.value?.adopted
  if (!a) return '无'
  return `${Object.values(DOCS).find(d => d.id === a.draftId)?.name ?? '另一份稿件'} · 修订 ${a.revision}`
})
function focusAdopt(e: Event) {
  e.preventDefault()
  requestAnimationFrame(() => (document.querySelector('[data-adopt-ok]') as HTMLElement | null)?.focus())
}

// 命令面板只搜已经读进来的内容：打开过的章节、最近写过、日记、判断
const palette = computed(() => {
  void S.tick
  const docs = Object.values(DOCS).filter(d => d.kind !== 'empty' && (d.kind !== 'cand' || d.id))
  const judgments = Object.values(P.judgments).flatMap(j => j.value ?? [])
  return {
    稿件: docs.filter(d => d.kind === 'cand').map(d => ({ id: d.key, t: `${sceneOf(d.key)?.title ?? '场景'} · ${d.name}`, s: isAdoptedDoc(d.key) ? '采用稿' : '', go: () => openDoc(d.key) })),
    素材与日记: docs.filter(d => d.kind !== 'cand').map(d => ({ id: d.key, t: d.name, s: d.kind === 'mat' ? '素材' : '日记', go: () => openDoc(d.key) })),
    判断: [...new Map(judgments.map(j => [j.judgmentId, j])).values()].map(j => ({ id: j.judgmentId, t: j.title, s: j.scope ?? '', go: () => hotJudgment(j.judgmentId) })),
  }
})
const GROUP_ICON: Record<string, Component> = { 稿件: FileText, 素材与日记: BookOpen, 判断: Lightbulb }
function runPalette(go: () => unknown) { hold(); S.palette = false; void go() }

const HELP: [string, string][] = [
  ['← →', '在资料库、列表、正文、本稿面板之间移动'],
  ['↑ ↓', '在当前栏里选择；正文里滚动'],
  ['↩', '进入下一栏；在正文里开始编辑'],
  ['Esc', '结束编辑，或逐级返回'],
  ['Shift ↑ ↓', '在列表里选第二份稿件并排比稿'],
  ['Ctrl K', '快速打开稿件、素材、判断'],
  ['?', '显示这份说明'],
]

const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape']
function onKey(e: KeyboardEvent) {
  pointerDown = false // 有键盘输入就不再是指针操作中，否则松开鼠标后立刻按键会跳过焦点同步
  if (e.defaultPrevented || e.isComposing) return
  // The new surfaces own their native controls and step navigation. Four-column
  // keyboard shortcuts must never steal arrows/Escape from the workbench.
  if (route.value.page === 'vault' || route.value.page === 'today' || route.value.page === 'home' || route.value.page === 'projects') return
  const t = e.target as HTMLElement
  // 采用确认框和菜单打开时不允许切换上下文，Ctrl K 也不例外
  if (CREATION.open || S.adoptTarget || t.closest('[role="menu"], [role="alertdialog"]')) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); endEdit(); S.help = false; S.palette = !S.palette; return }
  if (S.palette || S.help) return
  if (t.closest('[role="dialog"]')) return
  if (S.editing) {
    if (e.key === 'Escape') { e.preventDefault(); endEdit(); editor.value?.focusPaper() }
    return
  }
  if (t.closest('input, textarea, select, [contenteditable="true"]')) return
  if (e.key === '?') { e.preventDefault(); S.help = true; return }
  if (!NAV_KEYS.includes(e.key)) return
  // 焦点在普通按钮、页签等控件上时，回车和上下键交给控件自己处理
  const onNav = t === document.body || !!t.closest('[data-nav]')
  if (!onNav && (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) return
  e.preventDefault()
  if (route.value.page !== 'writing') return onDomainKey(e)
  if (S.multi && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return stepList(e.key === 'ArrowDown' ? 1 : -1, true)
  if (e.key === 'Escape') return escape()
  // 比稿中焦点在正文时 ←→ 在两侧之间切换（手机单栏：比稿占正文，左右换边；桌面并排：换当前侧）。
  // 焦点在列表/资料库时 ←→ 仍是栏间移动：列表里 ← 打开资料库（平板是侧边浮层），资料库里 → 回列表。
  if (S.multi && S.focus === 'editor' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return switchCompareSide()
  if (e.key === 'ArrowLeft') return moveCol(-1)
  if (e.key === 'ArrowRight') return moveCol(1)
  const dir = e.key === 'ArrowDown' ? 1 : -1
  if (S.focus === 'lib') { if (e.key === 'Enter') return moveCol(1); return stepLib(dir) }
  if (S.focus === 'list') { if (e.key === 'Enter') return moveCol(1); return stepList(dir, e.shiftKey) }
  if (S.focus === 'editor') {
    if (e.key === 'Enter') return beginEdit()
    return editor.value?.scrollBy(dir * 120)
  }
  if (S.focus === 'panel' && e.key !== 'Enter') stepView(dir)
}
// 实际焦点 → 逻辑焦点：Tab、读屏器或脚本把焦点移到另一栏时，S.focus 跟过去；
// 离开正文会经 store 里的 watch 结束编辑。浮层渲染在 portal 里，没有 data-col，不参与同步。
function onFocusIn(e: FocusEvent) {
  if (holdFocus) return // 浮层关闭途中焦点陷阱和恢复逻辑造成的焦点跳动，不代表用户意图
  const col = (e.target as HTMLElement).closest<HTMLElement>('[data-col]')?.dataset.col as Col | undefined
  if (col && col !== S.focus) S.focus = col
}
/** 视口档位媒体查询：<40rem 手机（xs）、40-64rem 平板（md）、≥64rem 桌面（lg）。
   断点与 theme.css 的 --breakpoint-* 一致；80/96rem 预留，不设 JS 门槛。
   只用 xs/lg 两条不重叠的查询，md 取中间兜底，避免 calc 边界在 64rem 处两侧同时命中。 */
const mq: { xs?: MediaQueryList, lg?: MediaQueryList } = {}
function syncTier() {
  S.tier = mq.xs?.matches ? 'xs' : mq.lg?.matches ? 'lg' : 'md'
}
onMounted(() => {
  // 先于 start() 设置档位，手机/平板深链接和资料库路由才能选对初始 pane
  mq.xs = window.matchMedia('(width < 40rem)')
  mq.lg = window.matchMedia('(width >= 64rem)')
  syncTier()
  mq.xs.addEventListener('change', syncTier)
  mq.lg.addEventListener('change', syncTier)
  window.addEventListener('keydown', onKey)
  window.addEventListener('focusin', onFocusIn)
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('popstate', onPopState)
  window.addEventListener('sth:navigate', onInternalNavigate)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('sth:auth-required', onAuthRequired)
  void initializeAuth()
})
onUnmounted(() => {
  mq.xs?.removeEventListener('change', syncTier)
  mq.lg?.removeEventListener('change', syncTier)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('focusin', onFocusIn)
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('pointerup', onPointerUp, true)
  window.removeEventListener('popstate', onPopState)
  window.removeEventListener('sth:navigate', onInternalNavigate)
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('sth:auth-required', onAuthRequired)
})

// 逻辑焦点 → 实际焦点：把浏览器焦点移到该栏的当前项，读屏器和 Tab 顺序与界面一致。
// 两种情况不同步：
//  - 指针按下到松开之间：点击自己会把焦点放到点中的元素，提前聚焦旧当前项会把长列表滚回去、让点击落空；
//  - 浮层正在关闭（holdFocus）：焦点陷阱还在，抢焦点会被拉回，关闭完成后由 close-auto-focus 统一落点。
let pointerDown = false
let holdFocus = false
const onPointerDown = () => { pointerDown = true }
const onPointerUp = () => { setTimeout(() => {
  pointerDown = false
  if (CREATION.open) return
  // 路由切换会卸载被点击的行；桌面和手机都要在指针保护结束后把焦点补到新栏的当前项。
  const active = document.activeElement as HTMLElement | null
  // Non-modal pickers live in a portal. Their focus belongs to the open menu,
  // even though it is outside the pane that owns the trigger.
  if (active?.closest('[role="menu"], [role="dialog"], [role="alertdialog"]')) return
  if (!active?.closest(`[data-col="${S.focus}"]`)) currentNav()?.focus({ preventScroll: true })
}) }
/**
 * 当前栏的当前项。`fallback` 只给浮层关闭落点用：那时焦点不能停在 body。
 * 平时的同步不退到正文，否则列表还在加载时焦点会被抢到正文，逻辑焦点也跟着跳过去。
 */
function currentNav(fallback = false) {
  if (route.value.page === 'vault' || route.value.page === 'today' || route.value.page === 'home' || route.value.page === 'projects') return null
  return document.querySelector<HTMLElement>(`[data-col="${S.focus}"] [data-nav][data-current="true"]`)
    ?? (fallback ? document.querySelector<HTMLElement>('[data-col="editor"] [data-nav]') : null)
}
function finishLibraryCreation(event: Event) {
  event.preventDefault()
  const { path, trigger } = takeCreationTarget()
  if (path) {
    const created = parsePath(path)
    // 资产馆里新建作品留在资产馆；首页「今天」新建作品进入作品页。
    const destination = route.value.page === 'vault' && CREATION.kind === 'project' && created.head === 'projects' && created.id
      ? `/?projectId=${encodeURIComponent(created.id)}` : path
    hold(); navigate(destination)
    requestAnimationFrame(() => {
      holdFocus = false
      const target = currentNav() ?? document.querySelector<HTMLElement>('[data-vault-search], [data-workbench] [aria-current="step"]')
      target?.focus({ preventScroll: true })
    })
  }
  else requestAnimationFrame(() => {
    if (trigger?.isConnected && !trigger.closest('[inert]')) trigger.focus({ preventScroll: true })
    else currentNav(true)?.focus({ preventScroll: true })
  })
}
// listModel 的行数也要监听：列表加载完成后，当前项才出现，焦点要补上
watch(() => [S.focus, S.row, S.multi, S.lib, S.view, S.panel, S.focusMode, S.tier, S.palette, S.help, S.listState[S.lib], routePath.value, CHARACTERS.selectedId, SOURCES.selectedId, ENTITIES.selectedId, CHARACTERS.list.length, SOURCES.list.length, ENTITIES.list.length, TASKS.selectedHref, TASKS.items.length, GENERATION.selected, LEGACY.selected], async () => {
  await nextTick()
  if (pointerDown || holdFocus || CREATION.open || S.editing || S.palette || S.adoptTarget || S.help) return
  const a = document.activeElement as HTMLElement | null
  if (a && a !== document.body && a.closest(`[data-col="${S.focus}"]`) && !a.closest('[data-nav]')) return
  const el = currentNav()
  if (!el) return
  if (el !== a) el.focus({ preventScroll: true })
  await nextTick()
  // 路由切换可能同时改变当前栏与当前项；焦点可能在同一轮被另一处的旧当前项抢占，这里以最终状态为准
  const active = document.activeElement as HTMLElement | null
  if (!pointerDown && !holdFocus && active !== el && el.isConnected) el.focus({ preventScroll: true })
  // 键盘移动后把当前项滚进可视区（指针操作已在上面排除，不会把列表拉回旧选中项）
  if (S.focus !== 'editor' || route.value.page !== 'writing') el.scrollIntoView({ block: 'nearest' })
})
/** 浮层关闭完成后的统一落点：跳过默认的「恢复到打开前的元素」，聚焦当前栏的当前项 */
function landAfterOverlay(e: Event) {
  e.preventDefault()
  holdFocus = false
  requestAnimationFrame(() => currentNav(true)?.focus({ preventScroll: true }))
}
// 命令面板：执行了命令才改落点；取消搜索时保留默认行为，回到打开前的位置
function onPaletteClose(e: Event) { if (holdFocus) landAfterOverlay(e) }
// 采用确认框：无论确认还是取消，打开它的菜单项都已卸载，必须显式落点
watch(() => S.adoptTarget, (v, old) => { if (old && !v) hold() }, { flush: 'sync' })
/**
 * 进入「浮层关闭中」。确认采用时内容层会随 v-if 立刻卸载，close-auto-focus 不一定触发，
 * 所以留一个兜底：退出动画（约 200ms）结束后仍未落点，就由这里落点并解除。
 */
let holdSeq = 0
function hold() {
  holdFocus = true
  const mine = ++holdSeq // 只认最新一轮：上一轮的兜底不能提前解除这一轮
  setTimeout(() => {
    if (!holdFocus || mine !== holdSeq) return
    holdFocus = false
    currentNav(true)?.focus({ preventScroll: true })
  }, 320)
}

function claim(c: Col, e?: MouseEvent) {
  // 领域页资料库保持可见，但点击其空白处不应把详情正文的逻辑焦点抢走；真实导航项仍可通过 focusin 认领。
  if (route.value.page !== 'writing' && c === 'lib' && !(e?.target instanceof Element && e.target.closest('[data-nav]'))) return
  if (S.focus !== c) S.focus = c
}

// 手机（xs）复用同一四栏实例，只显示逻辑焦点所在 pane；平板（md）读写页默认列表+正文两栏，
// 资料库以浮层盖在正文上（DESIGN.md：窄于 64rem 主动打开资料库时以浮层呈现），不占栏宽。
// 所有隐藏栏都 inert；浮层开着时只有正文 inert。
const hideLib = computed(() => S.tier === 'xs' ? S.focus !== 'lib' : S.tier === 'md' ? route.value.page === 'writing' ? S.focus !== 'lib' : true : S.focusMode)
// 资料库浮层开着时，下面的列表+正文保持展开（DESIGN.md：浮层盖在正文上，正文体宽度保留；比稿中也不让列表塌缩）。
const hideList = computed(() => route.value.page !== 'writing' || (S.tier === 'xs' ? S.focus !== 'list' : S.tier === 'md' ? !libOverlay.value && (!(S.focus === 'list' || S.focus === 'editor') || !!S.multi) : S.focusMode))
const hideEditor = computed(() => S.tier === 'xs' ? S.focus !== 'editor' : false)
const emptyWelcome = computed(() => S.lib === 'recent' && LIBRARY.state === 'ready' && !LIBRARY.projects.length && listModel.value.state === 'ready' && !listModel.value.groups.length)
const hidePanel = computed(() => route.value.page !== 'writing' || emptyWelcome.value || (S.tier === 'xs' ? S.focus !== 'panel' : S.tier === 'md' ? S.focus !== 'panel' : !S.panel || S.focusMode || !!S.multi))
// 平板档（md）读写页里，焦点进入资料库时它以侧边浮层盖在左侧：自身脱离文档流并脱离宽度过渡，
// 宽度与列表栏一致（300px），右侧正文保持原宽、继续可读（DESIGN.md：浮层盖在正文上，不整宽替换）。
// 手机档（xs）不走浮层：资料库整宽占满单 pane。浮层保持栏流内（参与 inert 与 data-pane），开着时只有列表+正文 inert。
const libOverlay = computed(() => S.tier === 'md' && route.value.page === 'writing' && !hideLib.value)
const colBase = 'relative overflow-hidden transition-[width,opacity] duration-[240ms] ease-[cubic-bezier(.2,.7,.2,1)]'
const libCls = computed(() => cn(colBase, 'flex-none', libOverlay.value
  ? 'absolute inset-y-0 left-0 z-10 w-[300px] border-r border-line transition-none shadow-xl shadow-ink/10'
  : S.tier !== 'lg'
    ? hideLib.value ? 'w-0 opacity-0' : 'w-full'
    : hideLib.value ? 'w-0 opacity-0' : 'w-[236px]'))
</script>

<template>
  <TooltipProvider :delay-duration="500">
    <div v-if="workspaceMounted && AUTH.authenticated" class="contents">
    <VaultPage v-if="route.page === 'vault'" :project-id="route.projectId" />
    <div v-else-if="route.page === 'today'" class="flex h-dvh min-w-0 flex-col overflow-hidden bg-paper">
      <WorkbenchHeader ref="todayHeader" @status-change="activeConnections = $event" />
      <TodayPage class="min-h-0 flex-1" :active-connections="activeConnections" @open-ai-connect="todayHeader?.openAi()" @create-project="openCreation('project')" />
    </div>
    <div v-else-if="route.page === 'home'" class="flex h-dvh min-w-0 flex-col overflow-hidden bg-paper">
      <WorkbenchHeader ref="homeHeader" @status-change="activeConnections = $event" />
      <HomeDashboard class="min-h-0 flex-1" :active-connections="activeConnections" @open-project="(id, step) => navigate(workbenchHref(id, step))" @open-ai-connect="homeHeader?.openAi()" @create-project="openCreation('project')" @open-diary="navigate('/diaries')" />
    </div>
    <WorkbenchShell v-else-if="route.page === 'projects'" :project-id="route.id" :initial-step="route.step" />
    <div v-else class="flex h-dvh w-full overflow-hidden">
      <div data-pane="lib" :class="libCls" :inert="hideLib" @mousedown="claim('lib', $event)">
        <div class="h-full w-full"><LibraryPane /></div>
      </div>
      <div data-pane="list" :class="cn(colBase, 'flex-none sm:border-r', S.tier === 'xs' ? (hideList ? 'w-0 opacity-0' : 'w-full') : S.tier === 'md' ? (hideList ? 'w-0 opacity-0 sm:border-0' : 'w-[300px]') : hideList ? 'w-0 opacity-0 sm:border-0' : 'w-[300px]')" :inert="hideList || libOverlay" @mousedown="claim('list')">
        <div :class="cn('h-full', S.tier !== 'lg' ? 'w-full' : 'w-[300px]')"><ListPane /></div>
      </div>
      <div data-pane="editor" :class="cn(colBase, hideEditor ? 'w-0 flex-none opacity-0' : 'min-w-0 flex-1')" :inert="hideEditor || libOverlay">
        <CharacterPage v-if="route.page === 'characters'" v-bind="route" />
        <SourcePage v-else-if="route.page === 'sources'" v-bind="route" />
        <EntityPage v-else-if="route.page === 'entities'" v-bind="route" />
        <SettingsPage v-else-if="route.page === 'settings'" :path="route.path" :project-id="route.projectId" />
        <TaskPage v-else-if="route.page === 'tasks'" :path="route.path" :kind="route.kind" :href="route.href" />
        <GenerationPage v-else-if="route.page === 'generations'" :path="route.path" :id="route.id" :page="route.sub" :result-id="route.resultId" :q="route.q" />
        <section v-else-if="route.page === 'generation-batches'" data-col="editor" class="flex h-full flex-col bg-paper">
          <header class="flex h-[52px] flex-none items-center gap-2 px-5">
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">生成批次</h1>
          </header>
          <div class="px-5 py-4 text-ui leading-7 text-ink-2">
            <p>批次详情从任务列表进入；这里承接地址，批次列表页在后续批次接回。</p>
          </div>
        </section>
        <DefinitionPage v-else-if="route.page === 'definitions'" :kind="route.defKind" :path="route.path" :id="route.id" :revision="route.revision" />
        <LegacyPage v-else-if="route.page === 'legacy'" :kind="route.legacyKind" :id="route.id" :revision="route.revision" :scene-id="route.sceneId" :project-id="route.projectId" :q="route.q" />
        <section v-else-if="route.page === 'not-found'" data-col="editor" class="flex h-full flex-col bg-paper">
          <header class="flex h-[52px] flex-none items-center gap-2 px-5">
            <h1 class="page-title min-w-0 flex-1 truncate tracking-tight">没有这个页面</h1>
          </header>
          <div class="px-5 py-4 text-ui leading-7 text-ink-2">
            <p>「{{ route.displayPath }}」不是 Sth 的页面。地址可能抄错了，也可能来自已经删除的旧链接。</p>
            <p class="mt-2">
              <a href="/recent" class="text-ink underline" @click.prevent="navigate('/recent')">回到最近写过</a>
            </p>
          </div>
        </section>
        <EditorPane v-else ref="editor" />
      </div>
      <div data-pane="panel" :class="cn(colBase, 'flex-none', S.tier !== 'lg' ? (hidePanel ? 'w-0 opacity-0' : 'w-full') : hidePanel ? 'w-0 opacity-0' : 'w-[340px]')" :inert="hidePanel" @mousedown="claim('panel')">
        <div :class="cn('h-full', S.tier !== 'lg' ? 'w-full' : 'w-[340px]')"><PanelPane /></div>
      </div>
    </div>

    <CreateDialog @close="finishLibraryCreation" />
    <CommandDialog v-model:open="S.palette" title="快速打开" description="搜索稿件、素材、判断" @close-auto-focus="onPaletteClose">
      <CommandInput placeholder="搜索稿件、素材、判断" />
      <CommandList class="max-h-[380px]">
        <CommandEmpty>没有找到。只搜索已经打开过的章节、最近写过和日记。</CommandEmpty>
        <template v-for="(items, g) in palette" :key="g">
          <CommandGroup v-if="items.length" :heading="g">
            <CommandItem v-for="x in items" :key="x.id" :value="`${g} ${x.t} ${x.id}`" @select="runPalette(x.go)">
              <component :is="GROUP_ICON[g]" class="text-ink-3" />
              <span class="truncate">{{ x.t }}</span>
              <span class="ml-auto text-meta text-ink-3">{{ x.s }}</span>
            </CommandItem>
          </CommandGroup>
        </template>
      </CommandList>
    </CommandDialog>

    <Dialog v-model:open="S.help">
      <DialogContent class="gap-5 sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle class="text-base">键盘操作</DialogTitle>
          <DialogDescription class="text-meta">整个读写页只用方向键、回车、Esc 和 Ctrl K。</DialogDescription>
        </DialogHeader>
        <dl class="divide-y">
          <div v-for="[k, l] in HELP" :key="k" class="flex items-center gap-4 py-2.5">
            <dt class="w-[88px] flex-none"><Kbd>{{ k }}</Kbd></dt>
            <dd class="text-ink-2">{{ l }}</dd>
          </div>
        </dl>
      </DialogContent>
    </Dialog>

    <AlertDialog :open="!!S.adoptTarget" @update:open="v => { if (!v && !S.adopting) S.adoptTarget = null }">
      <AlertDialogContent v-if="adoptDoc" class="gap-5 sm:max-w-[440px]" @open-auto-focus="focusAdopt" @close-auto-focus="landAfterOverlay">
        <AlertDialogHeader>
          <AlertDialogTitle class="text-base">采用「{{ adoptDoc.name }}」？</AlertDialogTitle>
          <AlertDialogDescription class="text-meta leading-relaxed">「{{ adoptScene?.title }}」的章节采用记录会改指这份稿件。原采用稿留在候选里，随时可以换回。</AlertDialogDescription>
        </AlertDialogHeader>
        <dl class="divide-y border-y text-ui">
          <div class="flex py-2.5"><dt class="w-[88px] text-ink-3">当前采用</dt><dd class="text-ink-2">{{ adoptCur }}</dd></div>
          <div class="flex py-2.5"><dt class="w-[88px] text-ink-3">改为</dt><dd class="font-semibold">{{ adoptDoc.name }} · 修订 {{ adoptDoc.rev }}</dd></div>
        </dl>
        <p v-if="S.adoptNote" role="alert" class="text-meta text-brand">{{ S.adoptNote }}</p>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="S.adopting">取消</AlertDialogCancel>
          <Button data-adopt-ok class="bg-brand text-brand-foreground hover:bg-brand/90" :disabled="S.adopting" @click="doAdopt()">{{ S.adopting ? '正在采用' : '采用' }}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog :open="!!leaveGuard" @update:open="v => { if (!v && leaveGuard) stayForEdit() }">
      <AlertDialogContent class="gap-5 sm:max-w-[440px]">
        <AlertDialogHeader>
          <AlertDialogTitle class="text-base">有还没保存的改动</AlertDialogTitle>
          <AlertDialogDescription class="text-meta leading-relaxed">继续编辑不会丢；丢弃后这次输入就没了。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="stayForEdit">继续编辑</AlertDialogCancel>
          <AlertDialogAction class="bg-brand text-brand-foreground hover:bg-brand/90" @click="confirmLeave">丢弃草稿</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <Toaster position="bottom-right" />
    </div>
    <LoginScreen v-if="!AUTH.authenticated" />
  </TooltipProvider>
</template>
