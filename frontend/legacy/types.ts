// 旧页面承接用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准。

export interface List<T> { items: T[], nextOffset?: number }

export interface JudgmentSummary {
  judgmentId: string
  revision: number
  href: string
  title: string
  scope?: string
  projectId?: string
}
export interface JudgmentDetail extends JudgmentSummary {
  statement: string
  evidence: { stance: 'support' | 'counter', pin: { sourceId: string, revision: number, excerpt: string, range?: { start: number, end: number }, href: string } }[]
}

export interface EventSummary {
  eventId: string
  revision: number
  branchId: string | null
  title: string
  href: string
}
export interface EventDetail extends EventSummary {
  summary: string
  evidence: ({ kind: 'source', sourceId: string, revision: number, excerpt: string, range?: { start: number, end: number }, href: string }
    | { kind: 'draft', draftId: string, revision: number, excerpt: string, range?: { start: number, end: number }, href: string }
    | { kind: 'judgment', judgmentId: string, revision: number, href: string })[]
}

export interface NarrativeSummary {
  narrativeId: string
  revision: number
  sceneId: string
  sceneRevision: number
  branchId: string | null
  title: string
  href: string
}
export interface NarrativeDetail extends NarrativeSummary {
  eventOrder: { eventId: string, revision: number }[]
  viewpoint: { kind: 'omniscient' } | { kind: 'character', characterId: string, revision: number }
  knownEvents: { eventId: string, revision: number }[]
  draft?: { draftId: string, revision: number }
}

export interface BranchSummary {
  branchId: string
  revision: number
  name: string
  originSceneId: string
  originSceneRevision: number
  latestSceneId: string
  latestSceneRevision: number
  href: string
}
export interface BranchDetail extends BranchSummary {
  divergence: string
  originDraft?: { draftId: string, revision: number }
  originNarrative?: { narrativeId: string, revision: number }
  sharedEvents: { eventId: string, revision: number }[]
  checkpoint: { sceneId: string, sceneRevision: number, narrative?: { narrativeId: string, revision: number }, draft?: { draftId: string, revision: number }, note?: string, characterStates: { characterId: string, revision: number, state: Record<string, unknown> }[] }
}

export interface MediaSummary {
  mediaId: string
  title: string
  href: string
  contentHref: string
  jobId: string
  itemId: string
  projectId: string
  scene: { sceneId: string, revision: number, title: string, href: string }
  compositionId: string
  candidateId: string
  contentType: string
  byteLength: number
  sha256: string
  width: number
  height: number
  createdAt: string
}
export interface MediaDetail extends MediaSummary {
  attempt: { number: number, requestId: string, provider: string, providerJobId?: string, message?: string, parameters: Record<string, string | number | boolean>, startedAt: string, updatedAt: string }
}

export interface CompositionSummary {
  compositionId: string
  projectId: string
  scene: { sceneId: string, revision: number, title: string, href: string }
  selectedCandidateId?: string
  selectionRevision: number
  createdAt: string
}
export interface CompositionDetail extends CompositionSummary {
  candidates: { candidateId: string, title: string, prompt: string }[]
}
