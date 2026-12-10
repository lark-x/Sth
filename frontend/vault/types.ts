import type { AssetMetadata } from '../api/assets'
import type { ChapterSummary, Draft, Scene } from '../api/types'
import type { Character } from '../characters/types'
import type { Entity, Relation } from '../entities/types'
import type { ConfirmedDecision, OpenQuestion, ProposedDecision, ResolvedQuestion } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile } from '../settings/project-types'

export type ResourceKind = 'project' | 'character' | 'entity' | 'chapter' | 'scene' | 'draft' | 'decision' | 'question' | 'fact' | 'asset' | 'source' | 'diary'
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
export interface VaultSearchItem {
  resourceKind: ResourceKind
  resourceId: string
  projectId?: string
  title: string
  subtitle?: string
  excerpt: string
  thumbnailAssetId?: string
  meta?: Record<string, string | number | boolean>
  provenance: ProvenanceState | null
  updatedAt?: string
}
export interface ProvenanceActivityResult {
  states: ProvenanceState[]
  events: ProvenanceEvent[]
  counts: ProvenanceCounts
}
export interface VaultSearchInput {
  projectId?: string
  query?: string
  kinds?: ResourceKind[]
  actorKind?: 'human' | 'harness' | 'co_authored'
  reviewStatus?: ReviewStatus
  limit?: number
}
export interface VaultSearchResult { items: VaultSearchItem[]; total: number }

export type VaultSection = 'overview' | 'inbox' | 'inventory' | 'gallery' | 'characters' | 'entities' | 'story' | 'canon'
export type VaultFilterSource = 'all' | 'unseen_ai' | 'human_draft' | 'discuss' | 'co_authored'
export interface VaultScene extends Scene {
  time?: string
  place?: string
  /** The exact adopted revision, which may predate the latest candidate. */
  adopted?: Draft
  drafts: Draft[]
  latestDraft: Draft | null
}
export interface VaultChapter extends ChapterSummary { scenes: VaultScene[] }
export interface VaultGalleryItem {
  assetId: string
  kind: 'image' | 'audio'
  name: string
  contentType: string
  href: string
  ownerLabel: string
  ownerKind: 'world' | 'character' | 'entity' | 'library'
  ownerId?: string
  isMaster?: boolean
  provenance: ProvenanceState | null
}
export interface VaultInspectorTarget { kind: ResourceKind; id: string }

// project.inventory 契约（与 src/library/project-inventory.ts 对应）
export interface InventoryCounts {
  chapters: number; scenes: number; adoptedScenes: number; adoptedWithNewerDraft: number; unadoptedScenes: number
  emptyScenes: number; multiCandidateScenes: number
  charactersOwned: number; charactersInherited: number; charactersReferenced: number
  entitiesOwned: number; entitiesInherited: number; entitiesReferenced: number; relations: number
  sources: number; judgments: number; diaries: number
  branches: number; events: number; narratives: number
  pendingDecisions: number; confirmedDecisions: number; openQuestions: number; facts: number
  projectAssets: number; workspaceAssets: number
}
export type InventorySceneStatus = 'adopted' | 'adopted_newer_draft' | 'unadopted' | 'empty'
export interface InventoryScene {
  sceneId: string; revision: number; title: string; status: InventorySceneStatus
  candidateCount: number; href: string; adoptedRevision?: number; latestDraftRevision?: number; branchId?: string
}
export interface InventoryChapter {
  chapterId: string; title: string; position: number; revision: number; href: string; scenes: InventoryScene[]
}
export type InventoryOwnership = 'owned' | 'inherited' | 'referenced'
export interface InventoryCharacter {
  characterId: string; name: string; revision: number; ownership: InventoryOwnership; href: string; projectId?: string
}
export interface InventoryEntity {
  entityId: string; name: string; kind: string; revision: number; ownership: InventoryOwnership; href: string; projectId?: string
}
export interface InventorySource { sourceId: string; revision: number; kind: string; title: string; href: string; origin?: string }
export interface InventoryJudgment { judgmentId: string; revision: number; title: string; href: string; scope?: string }
export interface InventoryDiary { noteId: string; revision: number; title: string; diaryDate: string; href: string; characterId?: string; characterName?: string }
export interface InventoryBranch { branchId: string; name: string; divergence: string; href: string }
export interface InventoryGap {
  code: 'scene_unadopted' | 'scene_newer_draft' | 'scene_empty' | 'open_question' | 'pending_decision'
  kind: 'scene' | 'question' | 'decision'; id: string; title: string; detail: string; href: string
}
export interface InventoryAsset {
  assetId: string; kind: string; name?: string; contentType: string; href: string
  owners: { kind: string; id?: string; label: string }[]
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
export interface VaultSnapshot {
  projectId: string
  profile: ProjectProfile | null
  characters: Character[]
  entities: Entity[]
  relations: Relation[]
  chapters: VaultChapter[]
  /** Shares scene objects with chapters[].scenes[]. */
  scenes: VaultScene[]
  pendingDecisions: ProposedDecision[]
  confirmedDecisions: ConfirmedDecision[]
  openQuestions: OpenQuestion[]
  resolvedQuestions: ResolvedQuestion[]
  facts: StoryFact[]
  /** Workspace-wide image and audio pool; ownership comes from project references. */
  assets: AssetMetadata[]
}
