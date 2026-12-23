// 读写页用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准，这里只写前端读取的部分。

export interface Rev { revision: number }

export interface ProjectSummary { projectId: string, title: string }

export interface ChapterSummary extends Rev {
  chapterId: string
  projectId: string
  title: string
  position: number
  href: string
  sceneCount: number
}

export interface DraftPin { draftId: string, revision: number }

export interface SceneSummary extends Rev {
  sceneId: string
  title: string
  href: string
  placement?: { chapterId: string, projectId: string, position: number }
  adopted?: DraftPin
}

export interface Chapter extends ChapterSummary { scenes: SceneSummary[] }

export interface SourcePin { sourceId: string, revision: number, excerpt: string, href: string }

export interface Scene extends SceneSummary {
  characters: { characterId: string, revision: number, name: string, persona: string }[]
  sources: SourcePin[]
}

export interface DraftSummary extends Rev { draftId: string, sceneId: string, sceneRevision: number, title: string, href: string }
export interface Draft extends DraftSummary { body: string, records?: import('../../src/library/record-pin-contracts').LinkedRecordPin[] }

export interface SourceSummary extends Rev { sourceId: string, title: string, href: string, projectIds: string[] }
export interface Source extends SourceSummary { body: string }

export interface Diary extends Rev { updatedAt?: number, noteId: string, title: string, untitled?: true, body: string, diaryDate?: string, href: string, projectId?: string, tags?: string[] }

export interface RecentItem extends Rev { kind: 'diary' | 'draft' | 'scene', id: string, title: string, href: string, sceneId?: string, updatedAt: number }

export interface JudgmentSummary extends Rev { judgmentId: string, title: string, href: string, scope?: string }
export interface Judgment extends JudgmentSummary {
  statement: string
  evidence: { stance: 'support' | 'counter', pin: { sourceId: string, revision: number, excerpt: string, href: string } }[]
}

export type GenerationStatus = 'prepared' | 'queued' | 'running' | 'succeeded' | 'failed' | 'uncertain' | 'canceled'
/** mode：current-chat 是准备好的上下文；delegation 是按方案真正执行的那一次，带 sourceGenerationId */
export interface GenerationSummary { generationId: string, title: string, href: string, status: GenerationStatus, createdAt: string, mode: 'current-chat' | 'delegation', sourceGenerationId?: string }

export interface PlanSummary extends Rev { planId: string, title: string, href: string }

export interface Batch {
  batchId: string
  title: string
  href: string
  status: GenerationStatus | 'partial'
  items: { position: number, generation: GenerationSummary }[]
}

export interface Prompt {
  generationId: string
  status: 'provided' | 'prepared' | 'sent' | 'unknown'
  messages: { role: 'system' | 'user', parts: ({ type: 'text', text: string } | { type: 'image' | 'audio', asset: { href: string } })[] }[]
  parameters: { plan?: { title: string, provider: string, model: string }, requestOptions?: { model?: string } }
}

export interface Composition {
  compositionId: string
  projectId: string
  scene: { sceneId: string, revision: number, title: string }
  selectedCandidateId?: string
  selectionRevision: number
  candidates: { candidateId: string, title: string, prompt: string }[]
}

export type JobStatus = 'queued' | 'submitting' | 'submitted' | 'unknown' | 'failed' | 'succeeded' | 'canceled'
export interface Job { jobId: string, title: string, href: string, items: { itemId: string, status: JobStatus }[] }

export interface List<T> { items: T[] }
