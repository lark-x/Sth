import { workbenchHref } from '../router.ts'

export const PROJECT_KIND_LABEL = { standalone: '独立作品', universe: '母宇宙', world: '子世界' } as const
export const ENTRY_ROLE_LABEL = {
  note: '普通笔记', appearance_spec: '外貌约束', visual_ref: '视觉母图', voice_ref: '声音参考',
  dialogue_hook: '对话线索', behavior_routine: '日常作息', canon_rule: '世界法则', wip: '废案（默认不导出）',
} as const
export const ENTRY_ROLE_DESCRIPTION: Record<keyof typeof ENTRY_ROLE_LABEL, string> = {
  note: '记录补充信息和创作想法。',
  appearance_spec: '描述外貌、服饰等约束，供画图参考。',
  visual_ref: '锁定参考图，让后续画面保持一致。',
  voice_ref: '保留音色、语气和说话方式的参考。',
  dialogue_hook: '记录可用于对话的话题、口头禅和关系线索。',
  behavior_routine: '说明日常作息、习惯和行动规律。',
  canon_rule: '记录创作时需要遵守的世界设定。',
  wip: '保留暂不采用的内容，默认不会导出；显式设为包含时仍可导出。',
}

/** Readable ASCII words survive mixed Chinese input; fallback IDs are short and deterministic. */
export function generateSlug(input: string, fallbackPrefix = 'world'): string {
  const ascii = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^[-_]+|[-_]+$/g, '')
  const prefix = ascii(fallbackPrefix).replace(/^[^a-z]+/, '').slice(0, 24).replace(/[-_]+$/g, '') || 'world'
  const words = ascii(input)
  if (words) return (/^[a-z]/.test(words) ? words : `${prefix}-${words}`).slice(0, 64).replace(/[-_]+$/g, '')
  let hash = 2166136261
  for (const char of input.trim()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  return `${prefix}-${(hash >>> 0).toString(36).padStart(6, '0').slice(-6)}`
}

export interface PackDiagnostic { code: string, message: string, resourceKind?: string, resourceId?: string }
export interface HumanizedDiagnostic { title: string, detail: string, actionLabel?: string, href?: string }

export function formatPackDiagnostic(d: PackDiagnostic, context: { projectId?: string, names?: Record<string, string> } = {}): HumanizedDiagnostic {
  const projectId = d.resourceKind === 'project' ? d.resourceId ?? context.projectId : context.projectId
  const projectHref = projectId ? `/projects/${encodeURIComponent(projectId)}` : '/settings/projects'
  const bibleHref = projectId ? workbenchHref(projectId, 'world') : projectHref
  const overviewHref = bibleHref
  const name = d.resourceId ? context.names?.[`${d.resourceKind}:${d.resourceId}`] ?? context.names?.[d.resourceId] : undefined
  const subject = (fallback: string) => name ? `「${name}」` : fallback
  const resourceHref = (collection: string) => projectId
    ? workbenchHref(projectId, collection === 'scenes' ? 'story' : 'cast', { resourceKind: collection === 'scenes' ? 'scene' : collection === 'characters' ? 'character' : 'entity', resourceId: d.resourceId })
    : `/${collection}${d.resourceId ? `/${encodeURIComponent(d.resourceId)}` : ''}`
  switch (d.code) {
    case 'missing_style_bible': return { title: '还没有视觉规范', detail: `${subject('这个作品')}尚未设置可用的视觉规范。补充画风、配色和参考图，方便后续创作保持一致。`, actionLabel: '补充视觉规范', href: bibleHref }
    case 'scene_missing_adopted_draft': return { title: '场景还没有采用稿', detail: `${subject('这个场景')}尚未确定采用哪份稿件。打开场景，核对稿件后采用需要的修订。`, actionLabel: '选择采用稿', href: resourceHref('scenes') }
    case 'unresolved_open_questions': {
      const count = d.message.match(/^(\d+)\s/)
      return { title: '还有待定问题', detail: `${subject('这个作品')}${count ? `还有 ${count[1]} 个` : '还有'}基线问题未解决。请核对已确认的决定，再关闭已解决的问题。`, actionLabel: '查看作品', href: projectId ? workbenchHref(projectId, 'canon') : projectHref }
    }
    case 'character_missing_visual_ref': return { title: '角色缺少视觉母图', detail: `${subject('这个角色')}没有会随作品导出的参考图片。添加图片条目，将用途设为「视觉母图」，并允许导出。`, actionLabel: '补充参考图', href: resourceHref('characters') }
    case 'character_missing_appearance_spec': return { title: '角色缺少外貌约束', detail: `为${subject('这个角色')}补充外貌和服饰说明，将条目用途设为「外貌约束」，并允许导出。`, actionLabel: '补充外貌约束', href: resourceHref('characters') }
    case 'missing_project_slug': return { title: '作品缺少英文标识', detail: `为${subject('这个作品')}设置一个以字母开头的英文标识，供导出后识别；可使用小写字母、数字、短横线和下划线，最多 64 个字符。`, actionLabel: '设置作品标识', href: overviewHref }
    case 'missing_entity_slug': return { title: '设定实体缺少英文标识', detail: `为${subject('这个设定实体')}设置英文标识，方便导出后关联和复用。标识应以字母开头，最多 64 个字符。`, actionLabel: '设置实体标识', href: resourceHref('entities') }
    case 'missing_asset': return { title: '引用的素材不存在', detail: `${subject('有一份图片或音频')}已无法读取。请检查作品参考图和角色、实体条目，重新上传素材并替换引用。`, actionLabel: '检查作品素材', href: bibleHref }
    case 'invalid_master_asset_kind': return { title: '视觉母图必须是图片', detail: `${subject('选中的母图素材')}是音频。请在作品视觉规范中移除它，改选 PNG、JPEG、GIF 或 WebP 图片。`, actionLabel: '更换视觉母图', href: bibleHref }
    default: return { title: '导出检查发现问题', detail: d.message.trim() || '请检查相关内容后重新执行导出检查。', actionLabel: '查看作品', href: projectHref }
  }
}
