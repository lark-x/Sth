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

export type VaultSection = 'overview' | 'inbox' | 'gallery' | 'characters' | 'entities' | 'story' | 'canon'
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
