export const BUILTIN_PROMPT_IDS = [
  'annotation_query',
  'annotation_write',
  'art_prompt',
  'art_chat',
  'writing_draft',
] as const

const BUILTIN_PROMPT_ID_SET: ReadonlySet<string> = new Set(BUILTIN_PROMPT_IDS)

export interface PromptSummary {
  promptId: string
  title: string
  revision: number
  activeVersion: number
  previousVersion: number | null
  updatedAt: string
}

export interface PromptDetail extends PromptSummary {
  version: number
  system: string
  template: string
  variables: string[]
  note: string | null
}

export interface PromptBootstrap {
  prompts: PromptSummary[]
}

export interface PromptPart {
  key: 'system' | 'template'
  label: string
  text: string
}

export interface FailureSource {
  prompt?: string
  sourceText?: string
  imageKey?: string
  imageHref?: string
}

export interface FailureSnapshot {
  text: string
  truncated: boolean
}

export const MAX_FAILURE_SNAPSHOT = 20_000

function cleanText(value: string | undefined) {
  return (value ?? '').trim()
}

function clipText(value: string, maxLength: number) {
  if (value.length <= maxLength) return { text: value, truncated: false }
  const marker = '\n…（已截断）'
  return {
    text: value.slice(0, Math.max(0, maxLength - marker.length)) + marker,
    truncated: true,
  }
}

export function isUserPrompt(promptId: string) {
  return !BUILTIN_PROMPT_ID_SET.has(promptId)
}

export function activeUserPromptSummaries(prompts: readonly PromptSummary[]) {
  return prompts.filter(item => isUserPrompt(item.promptId))
}

export function promptParts(prompt: Pick<PromptDetail, 'system' | 'template'>): PromptPart[] {
  const parts: PromptPart[] = []
  const system = prompt.system.trim()
  const template = prompt.template.trim()
  if (system) parts.push({ key: 'system', label: '系统指令', text: system })
  if (template) parts.push({ key: 'template', label: '任务模板', text: template })
  return parts
}

export function fullPrompt(prompt: Pick<PromptDetail, 'system' | 'template'>) {
  const system = prompt.system.trim()
  const template = prompt.template.trim()
  if (!system) return template
  if (!template) return system
  return system === template ? system : `${system}\n\n${template}`
}

export function matchesPrompt(prompt: PromptDetail, query: string) {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return true
  return [
    prompt.title,
    prompt.note ?? '',
    prompt.system,
    prompt.template,
    prompt.variables.join(' '),
  ].some(value => value.toLocaleLowerCase().includes(needle))
}

export function defaultFailureInput(prompt: string | undefined, sourceText: string | undefined) {
  return clipText(cleanText(prompt) || cleanText(sourceText), 20_000).text
}

export function failureCaseTitle(prompt: string | undefined, sourceText: string | undefined) {
  const basis = cleanText(prompt) || cleanText(sourceText)
  const firstLine = basis.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? ''
  const compact = firstLine.replace(/\s+/g, ' ').slice(0, 80)
  return compact ? `不满意：${compact}` : '标记不满意的图片结果'
}

export function buildFailureSnapshot(source: FailureSource): FailureSnapshot {
  let truncated = false
  const sections: string[] = []
  const addSection = (label: string, value: string | undefined, maxLength: number) => {
    const cleaned = cleanText(value)
    if (!cleaned) return
    const clipped = clipText(cleaned, maxLength)
    truncated ||= clipped.truncated
    sections.push(`${label}：\n${clipped.text}`)
  }

  addSection('来源选段', source.sourceText, 7_000)
  addSection('实际提示词', source.prompt, 7_000)
  addSection('当前图键', source.imageKey, 500)
  addSection('当前图地址', source.imageHref, 2_500)

  const combined = sections.length ? sections.join('\n\n') : '未提供来源材料'
  const clipped = clipText(combined, MAX_FAILURE_SNAPSHOT)
  return {
    text: clipped.text,
    truncated: truncated || clipped.truncated,
  }
}
