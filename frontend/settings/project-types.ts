export interface StyleBible {
  aesthetic?: string
  eraAndCulture?: string
  paletteKeywords?: string[]
  lightingMood?: string
  architectureMaterials?: string[]
  framingRules?: string
  negativeConstraints?: string[]
  masterAssetIds?: string[]
  notes?: string
}
export interface ProjectProfile {
  projectId: string
  title: string
  revision: number
  kind: 'standalone' | 'universe' | 'world'
  slug?: string
  parentProjectId?: string
  summary: string
  styleBible?: StyleBible
  parentChain?: ProjectProfile[]
  resolvedStyleBible?: StyleBible
  styleBibleSources?: Partial<Record<keyof StyleBible, { inheritedFromProjectId: string, revision: number }>>
}
export interface ProfileDraft {
  kind: ProjectProfile['kind']
  slug: string
  parentProjectId: string
  summary: string
  styleBible: StyleBible
}
export interface PackCheck {
  contentSha256: string
  counts: Record<'chapters' | 'scenes' | 'adoptedScenes' | 'entities' | 'characters' | 'confirmedDecisions' | 'facts' | 'assets' | 'branches' | 'relations', number>
  validation: { errors: Diagnostic[], warnings: Diagnostic[] }
}
export interface Diagnostic { code: string, message: string, resourceKind?: string, resourceId?: string }
export interface ImageAsset { assetId: string, name?: string, href: string }
export const BIBLE_FIELDS: { key: Exclude<keyof StyleBible, 'masterAssetIds'>, label: string, array?: boolean }[] = [
  { key: 'aesthetic', label: '审美基调' }, { key: 'eraAndCulture', label: '时代与文化' },
  { key: 'paletteKeywords', label: '色板关键词', array: true }, { key: 'lightingMood', label: '光影氛围' },
  { key: 'architectureMaterials', label: '建筑与环境材质', array: true }, { key: 'framingRules', label: '构图规则' },
  { key: 'negativeConstraints', label: '禁止项', array: true }, { key: 'notes', label: '补充说明' },
]
