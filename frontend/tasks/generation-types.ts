export interface GenerationListItem {
  generationId: string
  title: string
  href: string
  projectId?: string
  mode: 'current-chat' | 'delegation'
  status: 'prepared' | 'queued' | 'running' | 'succeeded' | 'failed' | 'uncertain' | 'canceled'
  sourceGenerationId?: string
  createdAt: string
  startedAt?: string
  finishedAt?: string
  result?: { resultId: string; title: string; href: string }
  error?: { code: string; message: string }
}

export interface GenerationDetail extends GenerationListItem {
  composition: Record<string, unknown>
  execution: Record<string, unknown>
  plan?: {
    planId: string
    revision: number
    href: string
    title: string
    executor: string
    provider: string
    model: string
    parameters: Record<string, unknown>
  }
}

export interface GenerationResult {
  resultId: string
  title: string
  href: string
  generationId: string
  createdAt: string
  output: Record<string, unknown>
}

export interface PromptAsset {
  assetId: string
  contentType: string
  byteLength: number
  sha256: string
  href: string
  kind: 'image' | 'audio'
}

export type PromptPart = { type: 'text'; text: string } | { type: 'image' | 'audio'; asset: PromptAsset }
export interface PromptMessage { role: 'system' | 'user'; parts: PromptPart[] }

export interface PromptProvenance {
  kind: string
  path: string
  disposition: string
  messageIndex: number
  partIndex: number
  target?: Record<string, unknown>
}

export interface GenerationPrompt {
  generationId: string
  title: string
  href: string
  mode: 'current-chat' | 'delegation'
  status: 'provided' | 'prepared' | 'sent' | 'unknown'
  historical: boolean
  messages: PromptMessage[]
  provenance: PromptProvenance[]
  parameters: Record<string, unknown>
}
