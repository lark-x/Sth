export type ResourceKind =
  | 'project'
  | 'character'
  | 'entity'
  | 'chapter'
  | 'scene'
  | 'draft'
  | 'decision'
  | 'question'
  | 'fact'
  | 'asset'
  | 'source'
  | 'diary'

export type ActorKind = 'human' | 'harness' | 'legacy'
export type ReviewStatus = 'unseen_ai' | 'human_draft' | 'discuss' | 'reviewed'
export type ProvenanceAction = 'created' | 'updated' | 'adopted' | 'confirmed' | 'imported' | 'reviewed'

export interface ProvenanceEvent {
  eventId: string
  resourceKind: ResourceKind
  resourceId: string
  projectId?: string
  revision?: number
  operationId: string
  action: ProvenanceAction
  actorKind: 'human' | 'harness'
  actorLabel: string
  summary: string
  createdAt: string
}

export interface ProvenanceState {
  resourceKind: ResourceKind
  resourceId: string
  projectId?: string
  title: string
  createdByKind: ActorKind
  createdByLabel: string
  createdAt: string
  lastEditedByKind: ActorKind
  lastEditedByLabel: string
  lastEditedAt: string
  lastRevision?: number
  coAuthored: boolean
  reviewStatus: ReviewStatus
  reviewNote?: string
  reviewUpdatedAt?: string
  reviewUpdatedByLabel?: string
}

export interface ProvenanceCounts {
  unseenAi: number
  discuss: number
  humanDraft: number
  reviewed: number
  coAuthored: number
}

export interface ProvenanceActivityResult {
  states: ProvenanceState[]
  events: ProvenanceEvent[]
  counts: ProvenanceCounts
}

export interface SearchItem {
  resourceKind: ResourceKind
  resourceId: string
  projectId?: string
  title: string
  summary?: string
  excerpt: string
  href: string
  revision?: number
  thumbnailAssetId?: string
  meta?: Record<string, string | number | boolean>
  provenance: ProvenanceState | null
  updatedAt?: string
}

export interface SearchResult {
  items: SearchItem[]
  total: number
}

export interface InventoryCounts {
  chapters: number
  scenes: number
  adoptedScenes: number
  adoptedWithNewerDraft: number
  unadoptedScenes: number
  emptyScenes: number
  multiCandidateScenes: number
  charactersOwned: number
  charactersInherited: number
  charactersReferenced: number
  entitiesOwned: number
  entitiesInherited: number
  entitiesReferenced: number
  relations: number
  sources: number
  judgments: number
  diaries: number
  branches: number
  events: number
  narratives: number
  pendingDecisions: number
  confirmedDecisions: number
  openQuestions: number
  facts: number
  projectAssets: number
  workspaceAssets: number
}

export type InventorySceneStatus = 'adopted' | 'adopted_newer_draft' | 'unadopted' | 'empty'

export interface InventoryScene {
  sceneId: string
  revision: number
  title: string
  status: InventorySceneStatus
  candidateCount: number
  href: string
  adoptedRevision?: number
  latestDraftRevision?: number
  branchId?: string
}

export interface InventoryChapter {
  chapterId: string
  title: string
  position: number
  revision: number
  href: string
  scenes: InventoryScene[]
}

export type InventoryOwnership = 'owned' | 'inherited' | 'referenced'

export interface InventoryCharacter {
  characterId: string
  name: string
  revision: number
  ownership: InventoryOwnership
  href: string
  projectId?: string
}

export interface InventoryEntity {
  entityId: string
  name: string
  kind: string
  revision: number
  ownership: InventoryOwnership
  href: string
  projectId?: string
}

export interface InventorySource {
  sourceId: string
  revision: number
  kind: string
  title: string
  href: string
  origin?: string
}

export interface InventoryJudgment {
  judgmentId: string
  revision: number
  title: string
  href: string
  scope?: string
}

export interface InventoryDiary {
  noteId: string
  revision: number
  title: string
  diaryDate: string
  href: string
  characterId?: string
  characterName?: string
}

export interface InventoryBranch {
  branchId: string
  name: string
  divergence: string
  href: string
}

export interface InventoryGap {
  code: 'scene_unadopted' | 'scene_newer_draft' | 'scene_empty' | 'open_question' | 'pending_decision'
  kind: 'scene' | 'question' | 'decision'
  id: string
  title: string
  detail: string
  href: string
}

export interface InventoryAssetOwner {
  kind: string
  id?: string
  label: string
}

export interface InventoryAsset {
  assetId: string
  kind: string
  name?: string
  contentType: string
  href: string
  owners: InventoryAssetOwner[]
}

export interface ProjectInventory {
  project: { projectId: string; title: string }
  parentChain: { projectId: string; title: string }[]
  counts: InventoryCounts
  chapters: InventoryChapter[]
  characters: InventoryCharacter[]
  entities: InventoryEntity[]
  sources: InventorySource[]
  judgments: InventoryJudgment[]
  diaries: InventoryDiary[]
  branches: InventoryBranch[]
  gaps: InventoryGap[]
  assets: InventoryAsset[]
}
