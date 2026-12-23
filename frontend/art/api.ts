import { ApiError, describe, invoke } from '../api/invoke'

export type ArtServiceId = 'comfyui' | 'gpt-image'
export type ArtRouterProtocol = 'auto' | 'images' | 'chat'
export type ArtRouterSettings = {
  baseUrl: string
  model: string
  protocol: ArtRouterProtocol
  size: string
  quality: string
  hasKey: boolean
  activeSource: 'router' | 'env' | 'none'
}
export type ArtMethod = 'generate' | 'edit' | 'redraw'
export type ArtCandidateCount = 1 | 2 | 4
export type ArtCapabilities = { generate: boolean; edit: boolean; redraw: boolean; multi: boolean }
export type ArtServiceInfo = {
  id: ArtServiceId
  label: string
  available: boolean
  capabilities: ArtCapabilities
  message: string
}
export type ArtSettings = {
  revision: number
  textModelReady: boolean
  promptPreview: boolean
  defaultService: 'auto' | ArtServiceId
  services: ArtServiceInfo[]
  router: ArtRouterSettings
}
export type ArtConcept = {
  conceptId: string
  title: string
  sourceKind?: string
  sourceId?: string
  sourceRevision?: number
  sourceText?: string
  createdAt: number
  updatedAt: number
}
export type ArtBranch = {
  branchId: string
  conceptId: string
  imageKey?: string
  parentKey?: string
  href?: string
  createdAt: number
}
export type ArtDraft = { branchId: string; revision: number; text: string; updatedAt: number }
export type ArtMessage = {
  messageId: string
  role: 'user' | 'assistant' | 'system'
  kind: 'chat' | 'prompt' | 'result' | 'error'
  content: string
  status: 'complete' | 'pending' | 'failed'
  imageKeys: string[]
  createdAt: number
  updatedAt: number
  jobId?: string
}
export type ArtGroupItem = {
  itemId: string
  position: number
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown' | 'canceled'
  error?: string
  imageKey?: string
  href?: string
  createdAt: number
  updatedAt: number
}
export type ArtGroup = {
  groupId: string
  conceptId: string
  branchId: string
  referenceKey?: string
  prompt: string
  service: ArtServiceId
  method: ArtMethod
  count: ArtCandidateCount
  status: 'queued' | 'running' | 'succeeded' | 'partial' | 'failed' | 'unknown' | 'canceled'
  parameters: Record<string, unknown>
  createdAt: number
  completedAt?: number
  items: ArtGroupItem[]
}
export type ArtBranchState = {
  concept: ArtConcept
  branch: ArtBranch
  draft: ArtDraft
  messages: ArtMessage[]
  groups: ArtGroup[]
}

export type OpenBranchInput = {
  conceptId?: string
  imageKey?: string
  initialText?: string
  title?: string
  source?: { kind: 'diary' | 'draft' | 'text'; id: string; revision: number; text: string }
}
export type GenerateInput = {
  branchId: string
  thought?: string
  promptJob?: string
  prompt: string
  mode: ArtMethod
  referenceKey?: string
  service?: 'auto' | ArtServiceId
  count?: ArtCandidateCount
  parameters?: {
    width?: number
    height?: number
    steps?: number
    cfg?: number
    seed?: number
    negativePrompt?: string
    size?: string
    quality?: string
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof ApiError) {
    const apiError = error as ApiError
    if (apiError.kind === 'network') return describe(apiError)
    return apiError.message || describe(apiError)
  }
  if (error instanceof Error && error.message) return error.message
  return describe(error)
}

export function imageHrefFor(key: string): string {
  const [kind, id] = key.split(':', 2)
  return `/api/web/${kind === 'media' ? 'media' : 'assets'}/${encodeURIComponent(id?.split('~')[0] ?? '')}/content`
}

export function openArtBranch(input: OpenBranchInput): Promise<ArtBranchState> {
  return invoke<ArtBranchState>('art.branch.open', input, { write: true, timeoutMs: 20_000 })
}

export function readArtBranch(branchId: string): Promise<ArtBranchState> {
  return invoke<ArtBranchState>('art.branch.read', { branchId })
}

export function saveArtDraft(branchId: string, expectedRevision: number, text: string): Promise<ArtDraft> {
  return invoke<ArtDraft>('art.draft.save', { branchId, expectedRevision, text }, { write: true })
}

export function sendArtChat(branchId: string, text: string, purpose: 'chat' | 'prompt' = 'chat', generate?: Omit<GenerateInput, 'prompt' | 'branchId'>) {
  return invoke<{ jobId: string; groupId?: string; branchId: string; userMessage: ArtMessage; assistantMessage: ArtMessage }>(
    'art.chat.send', { branchId, text, purpose, generate }, { write: true },
  )
}

export function generateArt(input: GenerateInput): Promise<ArtGroup> {
  return invoke<ArtGroup>('art.generate', input, { write: true })
}

export function retryArtGroup(groupId: string, itemIds?: string[]): Promise<ArtGroup> {
  return invoke<ArtGroup>('art.group.retry', { groupId, ...(itemIds?.length ? { itemIds } : {}) }, { write: true })
}

export function readArtSettings(): Promise<ArtSettings> {
  return invoke<ArtSettings>('art.settings.read', {})
}

export function changeArtSettings(
  expectedRevision: number,
  change: {
    promptPreview?: boolean
    defaultService?: 'auto' | ArtServiceId
    router?: {
      baseUrl: string
      model: string
      protocol?: ArtRouterProtocol
      size?: string
      quality?: string
      apiKey?: string
    }
  },
): Promise<ArtSettings> {
  return invoke<ArtSettings>('art.settings.change', { expectedRevision, ...change }, { write: true })
}

export function formatArtTime(value: number): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

export function groupStatusText(status: ArtGroup['status']): string {
  switch (status) {
    case 'queued': return '排队中'
    case 'running': return '生成中'
    case 'succeeded': return '已完成'
    case 'partial': return '部分完成'
    case 'failed': return '生成失败'
    case 'unknown': return '结果未确认'
    default: return '已取消'
  }
}

export function itemStatusText(status: ArtGroupItem['status']): string {
  switch (status) {
    case 'queued': return '排队中'
    case 'running': return '生成中'
    case 'succeeded': return '已完成'
    case 'failed': return '失败'
    case 'unknown': return '未确认'
    default: return '已取消'
  }
}
