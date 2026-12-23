import type { OperationInput, OperationOutput } from '@/api/invoke'

export type SearchMode = OperationInput<'research.search'>['mode']

export type Story = OperationOutput<'research.story.read'>

export type StoryListItem = OperationOutput<'research.story.list'>['items'][number]

export type Telling = OperationOutput<'research.telling.read'>

export type Source = Telling['sources'][number]

export type NoteLink = Story['notes'][number]

export type ReflectionTargetKind = NoteLink['targetKind']

export type Question = OperationOutput<'research.question.read'>

export type QuestionStory = Question['stories'][number]

export type RelatedQuestion = Story['relatedQuestions'][number]

export type SearchResultItem = OperationOutput<'research.search'>['items'][number]

export type DiarySummary = OperationOutput<'diary.read'>

export type SourceInput = NonNullable<OperationInput<'research.telling.create'>['sources']>[number]

export interface SourceDraft {
  title: string
  pending: boolean
  provider: string
  location: string
  href: string
  version: string
  readAt: string
  excerpt: string
}

export interface ReflectionsHandle {
  write: (tellingId?: string, tellingRevision?: number, sourceId?: string) => void
  link: (tellingId?: string, tellingRevision?: number, sourceId?: string) => void
}
