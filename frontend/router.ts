// P2 路由与契约修复（2026-12 批次 2）。App.vue 的路由 computed 由这里给出，便于整体替换。
// 段数/形状/解码非法一律回 not-found；解码失败不得抛出 URIError 白屏。
/** 解码一段地址；非法编码返回 undefined（由调用方判 404），不抛出 */
export function safeDecode(segment: string): string | undefined {
  try { return decodeURIComponent(segment) } catch { return undefined }
}

/** 解码查询参数值；非法编码视为没有提供这个参数 */
export function safeParam(params: URLSearchParams, name: string): string | undefined {
  const raw = params.get(name)
  if (raw === null) return undefined
  try { return decodeURIComponent(raw) } catch { return undefined }
}

/** 旧版读写页地址头；首页由工作台接管。 */
export const WRITING_HEADS = new Set(['recent', 'diaries', 'chapters', 'drafts', 'scenes'])
export type WorkbenchStep = 'world' | 'cast' | 'story' | 'canon' | 'gallery' | 'export'
export function workbenchStep(value?: string | null, legacyTab?: string | null): WorkbenchStep {
  if (value === 'world' || value === 'cast' || value === 'story' || value === 'canon' || value === 'gallery' || value === 'export') return value
  return legacyTab === 'facts' ? 'canon' : legacyTab === 'export' ? 'export' : 'world'
}
export function workbenchHref(projectId: string, step: WorkbenchStep = 'world', target?: { resourceKind?: string, resourceId?: string }) {
  const params = new URLSearchParams({ step })
  if (target?.resourceKind) params.set('focusKind', target.resourceKind)
  if (target?.resourceId) params.set('focusId', target.resourceId)
  return `/projects/${encodeURIComponent(projectId)}?${params}`
}
export type ProjectTab = 'overview' | 'bible' | 'facts' | 'export'
export function projectTab(value: string | null): ProjectTab {
  return value === 'bible' || value === 'facts' || value === 'export' ? value : 'overview'
}

export function onEditableRoute(collection: string, id: string) {
  const route = parsePath(location.pathname + location.search)
  return !route.invalid && route.segments.length === 2 && route.head === collection && route.id === id && route.revision === undefined
}

export function replaceCreatedRoute(collection: string, id: string) {
  const current = parsePath(location.pathname + location.search)
  if (current.invalid || current.head !== collection || current.id !== 'new' || current.segments.length !== 2) return
  history.replaceState(history.state, '', `/${collection}/${encodeURIComponent(id)}${location.search}${location.hash}`)
  window.dispatchEvent(new CustomEvent('sth:navigate', { detail: { identified: true } }))
}

/** 解析结果：path 原样保留；head/id 来自解码后的段；revision 非法时给 -1 并置 invalid。 */
export interface ParsedPath {
  pathname: string
  search: string
  segments: string[]
  head: string
  id: string | undefined
  revision: number | undefined
  invalid: boolean
}

/** 唯一解析入口：App 路由与数据层共用同一结果，非法地址在数据加载前就被拦下（P2-3）。 */
export function parsePath(path: string): ParsedPath {
  const [pathname, search = ''] = path.split('?')
  const rawSegments = pathname.split('/').filter(Boolean)
  const segments: string[] = []
  let invalid = rawSegments.length > 3
  for (const raw of rawSegments) {
    const decoded = safeDecode(raw)
    if (decoded === undefined) invalid = true
    else segments.push(decoded)
  }
  // 按路径头校验允许的段数（P1-11）：读写页只收 /head 与 /head/:id 两种，三段即非法；
  // 不校验段数会让 /diaries/x/extra 这类地址穿过 App 的 404 仍被数据层当详情读出。
  const head = segments[0] ?? ''
  if (WRITING_HEADS.has(head) && segments.length > 2) invalid = true
  if (head === 'recent' && segments.length !== 1) invalid = true
  if (head === 'entities' && segments.length > 2) invalid = true
  if (head === 'projects' && segments.length !== 2) invalid = true
  if (head === 'vault' && segments.length !== 2) invalid = true
  if (head === 'home' && segments.length !== 1) invalid = true
  const params = new URLSearchParams(search)
  const revisionRaw = params.get('revision')
  let revision = revisionRaw === null ? undefined : (() => { const n = Number(revisionRaw); return Number.isInteger(n) && n >= 1 ? n : undefined })()
  if (revisionRaw !== null && revision === undefined) { revision = -1; invalid = true }
  if (head === 'entities' && revision !== undefined && (!segments[1] || segments[1] === 'new')) invalid = true
  if (head === 'projects' && revision !== undefined) invalid = true
  if ((!head || head === 'vault' || head === 'home') && revision !== undefined) invalid = true
  return { pathname, search, segments, head, id: segments[1], revision, invalid }
}
