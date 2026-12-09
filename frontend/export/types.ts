export type DocumentTarget = { target: 'document'; kind: 'draft' | 'diary' | 'source' | 'judgment'; id: string; revision?: number; format?: 'md' | 'html' }
export type ReadableInput = DocumentTarget | { target: 'project'; projectId: string; preset?: 'book-text' | 'manuscript'; format?: 'md' | 'html'; includeMissingList?: boolean }
export interface PreparedReadable {
  options: ReadableInput
  title: string
  filename: string
  fingerprint: string
  templateVersion: string
  counts: { chapters: number; scenes: number; adoptedScenes: number; characters: number; entities: number; relations: number; decisions: number; facts: number; branches: number; documents: number; attachments: number }
  missing: { code: string; id: string; title: string; message: string }[]
  attachments: { assetId: string; kind: 'image' | 'audio'; name?: string }[]
  attachmentNotice: string
}
