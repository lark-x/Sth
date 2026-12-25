// 路由解析与历史链接重定向表。段数/形状/解码非法一律判 invalid，由 App 展示受控 404，绝不抛出 URIError 白屏。

export type LegacyResourceKind =
  | 'chapter'
  | 'scene'
  | 'draft'
  | 'character'
  | 'entity'
  | 'source'
  | 'judgment'
  | 'event'
  | 'narrative'
  | 'branch'
  | 'media'
  | 'composition'
  | 'template'
  | 'requirement'
  | 'plan'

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

export const WRITING_HEADS = new Set(['recent', 'diaries', 'chapters', 'drafts', 'scenes'])
export type WorkbenchStep = 'hub' | 'world' | 'cast' | 'story' | 'canon' | 'gallery' | 'export'

export function workbenchStep(value?: string | null, legacyTab?: string | null): WorkbenchStep {
  if (value === 'hub' || value === 'world' || value === 'cast' || value === 'story' || value === 'canon' || value === 'gallery' || value === 'export') return value
  return legacyTab === 'facts' ? 'canon' : legacyTab === 'export' ? 'export' : 'world'
}

export function workbenchHref(
  projectId: string,
  step: WorkbenchStep = 'world',
  target?: { resourceKind?: string, resourceId?: string, sceneId?: string },
) {
  const params = new URLSearchParams({ step })
  if (target?.resourceKind) params.set('focusKind', target.resourceKind)
  if (target?.resourceId) params.set('focusId', target.resourceId)
  if (target?.sceneId && step === 'story') params.set('sceneId', target.sceneId)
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

const SINGLE_SEGMENT_ONLY = new Set(['recent', 'home'])

/** 唯一解析入口：非法地址在数据加载前就被拦下。 */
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
  const head = segments[0] ?? ''
  if (WRITING_HEADS.has(head) && segments.length > 2) invalid = true
  if (SINGLE_SEGMENT_ONLY.has(head) && segments.length !== 1) invalid = true
  if (head === 'entities' && segments.length > 2) invalid = true
  if (head === 'projects' && segments.length !== 2) invalid = true
  if (head === 'vault' && segments.length !== 2) invalid = true

  const params = new URLSearchParams(search)
  const revisionRaw = params.get('revision')
  let revision = revisionRaw === null ? undefined : (() => { const n = Number(revisionRaw); return Number.isInteger(n) && n >= 1 ? n : undefined })()
  if (revisionRaw !== null && revision === undefined) { revision = -1; invalid = true }
  if (head === 'entities' && revision !== undefined && (!segments[1] || segments[1] === 'new')) invalid = true
  if (head === 'projects' && revision !== undefined) invalid = true
  if ((!head || head === 'vault' || head === 'home') && revision !== undefined) invalid = true
  return { pathname, search, segments, head, id: segments[1], revision, invalid }
}

const COLLECTION_STEP_MAP: Record<string, WorkbenchStep> = {
  characters: 'cast',
  entities: 'cast',
  chapters: 'story',
  scenes: 'story',
  drafts: 'story',
  events: 'story',
  narratives: 'story',
  branches: 'story',
  judgments: 'canon',
  media: 'gallery',
  compositions: 'gallery',
  sources: 'world',
  templates: 'world',
  'writing-requirements': 'world',
  'generation-plans': 'world',
}

export const LEGACY_RESOURCE_KIND: Record<string, LegacyResourceKind> = {
  chapters: 'chapter',
  scenes: 'scene',
  drafts: 'draft',
  characters: 'character',
  entities: 'entity',
  sources: 'source',
  judgments: 'judgment',
  events: 'event',
  narratives: 'narrative',
  branches: 'branch',
  media: 'media',
  compositions: 'composition',
  templates: 'template',
  'writing-requirements': 'requirement',
  'generation-plans': 'plan',
}

/** 同步历史集合与旧入口重定向：不额外发请求，把旧壳入口干净迁回双层结构。 */
export function resolveSyncRedirect(path: string): string | null {
  const parsed = parsePath(path)
  if (parsed.invalid) return null
  const params = new URLSearchParams(parsed.search)
  const projectId = params.get('projectId')

  if (!parsed.head && projectId) return workbenchHref(projectId)
  if (parsed.head === 'vault' && parsed.id && parsed.segments.length === 2) return workbenchHref(parsed.id)
  if ((parsed.head === 'home' || parsed.head === 'recent') && parsed.segments.length === 1) return '/'
  if (parsed.head === 'settings' && parsed.segments[1] === 'projects' && parsed.segments.length === 2) {
    return projectId ? workbenchHref(projectId, 'world') : '/'
  }
  if (parsed.segments.length === 1 && (parsed.head === 'generations' || parsed.head === 'generation-batches')) {
    return '/jobs'
  }
  if (parsed.segments.length === 1 && Object.hasOwn(COLLECTION_STEP_MAP, parsed.head)) {
    return projectId ? workbenchHref(projectId, COLLECTION_STEP_MAP[parsed.head]!) : '/'
  }
  return null
}

export type RouteLayout = 'page' | 'workbench'
export type TaskKind = 'media' | 'batch' | 'writing' | 'research'

export type MatchedRoute =
  | { name: 'books' | 'more' | 'gallery'; layout: 'page'; path: string; search?: string }
  | { name: 'today'; layout: 'page'; path: string }
  | { name: 'projects'; layout: 'workbench'; path: string; id: string; step: WorkbenchStep; search?: string }
  | { name: 'records'; layout: 'page'; path: string; id?: string; revision?: number; annotation?: string }
  | { name: 'research'; layout: 'page'; path: string; view: 'find' | 'stories' | 'story' | 'questions' | 'question'; id?: string }
  | { name: 'tasks'; layout: 'page'; path: string; kind?: TaskKind; href?: string }
  | { name: 'settings'; layout: 'page'; path: string; projectId?: string }
  | { name: 'legacy-resource'; layout: 'page'; path: string; kind: LegacyResourceKind; id: string; revision?: number }
  | { name: 'not-found'; layout: 'page'; path: string; displayPath: string }

interface RouteDefinition {
  name: MatchedRoute['name']
  layout: RouteLayout
  match: (parsed: ParsedPath, params: URLSearchParams) => MatchedRoute | null
}

const TASK_KINDS = new Set<string>(['media', 'batch', 'writing', 'research'])

const ROUTE_DEFINITIONS: RouteDefinition[] = [
  ...(['books', 'more', 'gallery'] as const).map((name): RouteDefinition => ({
    name,
    layout: 'page',
    match: ({ pathname, head, segments, invalid, revision }) =>
      !invalid && head === name && segments.length === 1 && revision === undefined
        ? { name, layout: 'page', path: pathname }
        : null,
  })),
  {
    name: 'today',
    layout: 'page',
    match: ({ pathname, head, invalid }, params) =>
      !invalid && !head && !params.has('projectId')
        ? { name: 'today', layout: 'page', path: pathname }
        : null,
  },
  {
    name: 'projects',
    layout: 'workbench',
    match: ({ pathname, head, id, invalid }, params) =>
      !invalid && head === 'projects' && id
        ? { name: 'projects', layout: 'workbench', path: pathname, id, step: workbenchStep(params.get('step'), params.get('tab')) }
        : null,
  },
  {
    name: 'records',
    layout: 'page',
    match: ({ pathname, head, segments, id, revision }, params) =>
      head === 'diaries' && segments.length <= 2
        ? { name: 'records', layout: 'page', path: pathname, id, revision,
            ...(id && safeParam(params, 'annotation') ? { annotation: safeParam(params, 'annotation') } : {}) }
        : null,
  },
  {
    name: 'settings',
    layout: 'page',
    match: ({ pathname, head, segments, invalid }, params) =>
      !invalid && head === 'settings' && (segments.length === 1 || (segments.length === 2 && ['connections', 'models', 'art', 'lab'].includes(segments[1]!)))
        ? { name: 'settings', layout: 'page', path: pathname, projectId: params.get('projectId') ?? undefined }
        : null,
  },
  {
    name: 'research',
    layout: 'page',
    match: ({ pathname, head, segments, invalid, revision }) => {
      if (invalid || head !== 'research' || revision !== undefined) return null
      const [, section, id] = segments
      if (section === 'find' && !id) return { name: 'research', layout: 'page', path: pathname, view: 'find' }
      if (section !== 'stories' && section !== 'questions') return null
      if (!id) return { name: 'research', layout: 'page', path: pathname, view: section }
      if (id.includes('/')) return null
      return { name: 'research', layout: 'page', path: pathname, view: section === 'stories' ? 'story' : 'question', id }
    },
  },
  {
    name: 'tasks',
    layout: 'page',
    match: ({ pathname, head, segments, invalid }, params) => {
      if (invalid) return null
      if (head === 'jobs' || head === 'tasks') {
        const kindRaw = params.get('kind')
        const taskKind = kindRaw && TASK_KINDS.has(kindRaw) ? (kindRaw as TaskKind) : undefined
        if (segments.length === 1) return { name: 'tasks', layout: 'page', path: pathname, kind: taskKind, href: undefined }
        if (segments.length === 2) return { name: 'tasks', layout: 'page', path: pathname, kind: 'media', href: pathname }
      }
      if (head === 'generation-batches' && segments.length === 2) {
        return { name: 'tasks', layout: 'page', path: pathname, kind: 'batch', href: pathname }
      }
      if (head === 'generations') {
        const sub = segments[2]
        if (segments.length === 2 || (segments.length === 3 && (sub === 'prompt' || sub === 'result'))) {
          return { name: 'tasks', layout: 'page', path: pathname, kind: 'writing', href: pathname }
        }
      }
      if (head === 'research') {
        if (['stories', 'questions', 'find'].includes(segments[1] ?? '')) return null
        if (segments.length === 1) return { name: 'tasks', layout: 'page', path: pathname, kind: 'research', href: undefined }
        if (segments.length === 2) return { name: 'tasks', layout: 'page', path: pathname, kind: 'research', href: pathname }
      }
      return null
    },
  },
  {
    name: 'legacy-resource',
    layout: 'page',
    match: ({ pathname, head, segments, id, revision }) =>
      segments.length === 2 && id && Object.hasOwn(LEGACY_RESOURCE_KIND, head)
        ? { name: 'legacy-resource', layout: 'page', path: pathname, kind: LEGACY_RESOURCE_KIND[head]!, id, revision }
        : null,
  },
]

export type PrimaryTab = 'today' | 'records' | 'projects' | 'more' | 'gallery'

export function routeTabOf(route: MatchedRoute): PrimaryTab {
  switch (route.name) {
    case 'today': return 'today'
    case 'research':
    case 'records': return 'records'
    case 'books':
    case 'projects': return 'projects'
    case 'gallery': return 'gallery'
    case 'more':
    case 'tasks':
    case 'settings':
      return 'more'
    default: return 'today'
  }
}

export function routeDepthOf(route: MatchedRoute): number {
  switch (route.name) {
    case 'books':
    case 'more':
    case 'today': return 0
    case 'gallery': {
      const params = new URLSearchParams(route.search ?? '')
      const base = params.has('album') ? 1 : 0
      if (params.has('compare')) return base + 2
      if (params.has('image') || params.has('compose')) return base + 1
      return base
    }
    case 'records': return route.id ? 2 : 0
    case 'research': return route.id ? 2 : 1
    case 'projects': {
      if (route.step === 'hub') return 1
      const params = new URLSearchParams(route.search ?? '')
      return params.has('sceneId') || params.has('focusId') ? 3 : 2
    }
    case 'tasks': return route.href ? 2 : 1
    case 'settings': return route.path === '/settings' ? 1 : 2
    case 'legacy-resource': return 1
    default: return 0
  }
}

export function matchRoute(path: string): MatchedRoute {
  const parsed = parsePath(path)
  const params = new URLSearchParams(parsed.search)
  const displayPath = parsed.segments.length ? `/${parsed.segments.join('/')}` : parsed.pathname
  const notFound: MatchedRoute = { name: 'not-found', layout: 'page', path: parsed.pathname, displayPath }

  if (parsed.invalid && parsed.revision !== -1) return notFound
  for (const definition of ROUTE_DEFINITIONS) {
    const matched = definition.match(parsed, params)
    if (matched && parsed.search && (matched.name === 'gallery' || matched.name === 'projects')) {
      return { ...matched, search: parsed.search }
    }
    if (matched) return matched
  }
  return notFound
}
