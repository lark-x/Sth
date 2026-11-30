// 生成定义与生成链路用到的后端结构。字段以 `node scripts/contract.ts <operationId>` 为准。

export interface List<T> { items: T[], nextOffset?: number }

export interface TemplateSummary {
  templateId: string
  title: string
  revision: number
  href: string
}
export type TemplateField =
  | { key: string, label: string, description?: string, required?: boolean, type: 'text', maxLength?: number }
  | { key: string, label: string, description?: string, required?: boolean, type: 'integer', minimum?: number, maximum?: number }
  | { key: string, label: string, description?: string, required?: boolean, type: 'boolean' }
  | { key: string, label: string, description?: string, required?: boolean, type: 'sections', fields: Exclude<TemplateField, { type: 'sections' }>[], minItems?: number, maxItems?: number }
export interface TemplateDetail {
  templateId: string
  revision: number
  href: string
  title: string
  kind: 'diary' | 'short-story' | 'screenplay' | 'shot-list' | 'custom'
  fields: TemplateField[]
}

export interface RequirementSummary {
  requirementId: string
  title: string
  revision: number
  href: string
}
export interface RequirementDetail {
  requirementId: string
  revision: number
  href: string
  title: string
  viewpoint?: string
  tone?: string
  constraints?: string[]
}

export interface PlanSummary {
  planId: string
  title: string
  revision: number
  href: string
}
export interface PlanDetail {
  planId: string
  revision: number
  href: string
  title: string
  executor: 'openai-compatible'
  provider: string
  model: string
  parameters: {
    temperature?: number
    topP?: number
    maxOutputTokens?: number
    responseFormat?: 'json-object' | 'json-schema'
  }
}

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
  result?: { resultId: string, title: string, href: string }
  error?: { code: string, message: string }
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
export type PromptPart = { type: 'text', text: string } | { type: 'image' | 'audio', asset: PromptAsset }
export interface PromptMessage { role: 'system' | 'user', parts: PromptPart[] }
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
