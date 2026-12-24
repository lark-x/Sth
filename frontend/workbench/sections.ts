import {
  MapIcon as Compass,
  ArrowDownTrayIcon as Download,
  DocumentTextIcon as FileText,
  PhotoIcon as Images,
  ScaleIcon as Scale,
  UsersIcon as Users,
} from '@/components/icons/solar'

// 作品模块顺序严格对齐 PRODUCT.md：世界与画风 → 人物与地点 → 章节与正文 → 拍板与事实 → 素材画廊 → 导出
export const PROJECT_SECTIONS = [
  { id: 'world', label: '世界与画风', short: '世界', icon: Compass },
  { id: 'cast', label: '人物与地点', short: '人物', icon: Users },
  { id: 'story', label: '章节与正文', short: '正文', icon: FileText },
  { id: 'canon', label: '拍板与事实', short: '拍板', icon: Scale },
  { id: 'gallery', label: '素材画廊', short: '画廊', icon: Images },
  { id: 'export', label: '导出', short: '导出', icon: Download },
] as const
