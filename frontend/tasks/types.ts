// 任务列表与详情用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准。

export type TaskKind = 'media' | 'batch' | 'writing' | 'research'
export interface TaskItem {
  kind: TaskKind
  id: string
  title: string
  createdAt: string
  status: string
  href: string
}
export interface TaskList {
  items: TaskItem[]
  nextOffset?: number
}

export type MediaItemStatus = 'queued' | 'submitting' | 'submitted' | 'unknown' | 'failed' | 'succeeded' | 'canceled'
export interface JobProgress {
  queued: number
  submitting: number
  submitted: number
  unknown: number
  failed: number
  succeeded: number
  canceled: number
}
export interface JobAttempt {
  number: number
  requestId: string
  provider: string
  providerJobId?: string
  message?: string
  parameters: Record<string, string | number | boolean>
  startedAt: string
  updatedAt: string
}
export interface JobItem {
  itemId: string
  position: number
  compositionId: string
  candidateId: string
  title: string
  scene: { sceneId: string, revision: number, title: string, href: string }
  status: MediaItemStatus
  attempt?: JobAttempt
  mediaId?: string
  mediaHref?: string
  reconciliationQueued: boolean
}
export interface JobDetail {
  jobId: string
  projectId: string
  title: string
  href: string
  mode: 'manual' | 'autonomous'
  maxImages?: number
  attemptsStarted: number
  createdAt: string
  progress: JobProgress
  items: JobItem[]
}

export type BatchStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'uncertain' | 'canceled' | 'partial'
export interface BatchCounts {
  queued: number
  running: number
  succeeded: number
  failed: number
  uncertain: number
  canceled: number
}
export type GenerationStatus = 'prepared' | 'queued' | 'running' | 'succeeded' | 'failed' | 'uncertain' | 'canceled'
export interface GenerationSummary {
  generationId: string
  title: string
  href: string
  projectId?: string
  mode: 'current-chat' | 'delegation'
  status: GenerationStatus
  sourceGenerationId?: string
  createdAt: string
  startedAt?: string
  finishedAt?: string
  result?: { resultId: string, title: string, href: string }
  error?: { code: string, message: string }
}
export interface BatchAttemptItem {
  position: number
  attempt: number
  generation: GenerationSummary
}
export interface BatchDetail {
  batchId: string
  title: string
  href: string
  createdAt: string
  status: BatchStatus
  counts: BatchCounts
  plan: {
    planId: string
    revision: number
    href: string
    title: string
    executor: string
    provider: string
    model: string
    parameters: Record<string, string | number | boolean | undefined>
  }
  items: BatchAttemptItem[]
  attempts: BatchAttemptItem[]
  nextAttemptOffset?: number
}

export interface ExternalSearchItem {
  provider: string
  docId: string
  title: string
  origin: string
  url?: string
  upstreamRevision?: string
  license?: string
  snippet?: string
}
export interface ExternalDocument {
  provider: string
  docId: string
  title: string
  origin: string
  url?: string
  upstreamRevision?: string
  license?: string
  body: string
  offset: number
  nextOffset?: number
  totalChars: number
}
export interface ExternalDetail {
  jobId: string
  provider: string
  kind: 'search' | 'read'
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  query?: string
  docId?: string
  cursor?: string
  attempts: number
  createdAt: string
  updatedAt: string
  error?: { code: string, message: string, retryable: boolean }
  result?: { items: ExternalSearchItem[], nextCursor?: string } | { documents: ExternalDocument[], nextCursor?: string }
}

export interface ListResult<T> { items: T[], nextOffset?: number }
