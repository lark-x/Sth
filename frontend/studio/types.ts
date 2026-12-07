import type { AssetMetadata } from '../api/assets'
import type { ChapterSummary, Draft, Scene } from '../api/types'
import type { Character } from '../characters/types'
import type { Entity, Relation } from '../entities/types'
import type { OpenQuestion, ProposedDecision } from '../projects/decisions'
import type { StoryFact } from '../projects/facts'
import type { ProjectProfile } from '../settings/project-types'

export interface StudioModel { id: string; label: string }
export interface StudioModelsState {
  configured: boolean
  defaultModel: string
  imageModel: string
  models: StudioModel[]
  error: string | null
}

export interface StudioAttachment {
  assetId: string
  name?: string
  kind?: 'image' | 'audio'
  contentType?: string
  href?: string
}

/** Live events have id/label/summary; persisted tool records can use toolCallId. */
export interface StudioToolEvent {
  id?: string
  toolCallId?: string
  name: string
  label?: string
  status?: 'running' | 'done' | 'error'
  summary?: string
  arguments?: Record<string, unknown>
  result?: unknown
  error?: string
  canvasUpdates?: StudioCanvasUpdate[]
}

export interface StudioMessage {
  messageId: string
  threadId: string
  position: number
  role: 'user' | 'assistant'
  text: string
  attachments: StudioAttachment[]
  toolEvents: StudioToolEvent[]
  model?: string
  createdAt: string
}

export interface StudioThreadSummary {
  threadId: string
  projectId: string
  title: string
  model?: string
  createdAt: string
  updatedAt: string
}
export interface StudioThread extends StudioThreadSummary { messages: StudioMessage[] }
export interface StudioThreadsResponse { threads: StudioThreadSummary[]; activeThread: StudioThread }

export interface StudioFocus {
  kind: 'world' | 'character' | 'entity' | 'scene'
  id?: string
  label: string
}
export type StudioCanvasSection = 'world' | 'cast' | 'story' | 'canon' | 'assets'
export interface StudioCanvasUpdate {
  section: StudioCanvasSection
  resourceKind?: string
  resourceId?: string
  label: string
}

export interface StudioCanvasScene extends Scene {
  time?: string
  place?: string
  /** scene.read supplies the exact adopted revision, which may predate a candidate. */
  adopted?: Draft
  drafts: Draft[]
  latestDraft: Draft | null
}
export interface StudioCanvasChapter extends ChapterSummary { scenes: StudioCanvasScene[] }
export interface StudioCanvasSnapshot {
  projectId: string
  profile: ProjectProfile | null
  characters: Character[]
  entities: Entity[]
  relations: Relation[]
  chapters: StudioCanvasChapter[]
  /** Flat indexes share the same objects as chapters[].scenes[]. */
  scenes: StudioCanvasScene[]
  drafts: Draft[]
  pendingDecisions: ProposedDecision[]
  openQuestions: OpenQuestion[]
  facts: StoryFact[]
  /** Shared workspace image pool; project references live in the profile and entries. */
  assets: AssetMetadata[]
}

export interface StudioChatPayload {
  projectId: string
  threadId: string
  text: string
  model?: string
  attachments?: Pick<StudioAttachment, 'assetId'>[]
  focus?: StudioFocus | null
}
export interface StudioChatEvents {
  message_saved: { userMessage: StudioMessage }
  text_delta: { delta: string }
  tool_start: { id: string; name: string; label: string }
  tool_done: { id: string; name: string; label: string; status: 'done' | 'error'; summary: string }
  canvas_updated: { updates: StudioCanvasUpdate[] }
  done: { assistantMessage: StudioMessage }
  error: { code: string; message: string }
}
