import { invoke } from './invoke'
import type { Chapter, List } from './types'

/** 分页接口每页最多 50 条，按页读到不满一页为止 */
export async function all<T>(operationId: string, input: object, current: () => boolean = () => true): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<T>>(operationId, { ...input, limit: 50, offset })
    if (!current()) return []
    out.push(...page.items)
    if (page.items.length < 50) return out
  }
}

/** chapter.read 的幕列表也是分页的，按页读全（chapter.arrange 是完整替换，绝不能把第一页当全量） */
export async function readChapterAll(chapterId: string): Promise<Chapter> {
  let chapter: Chapter | undefined
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<Chapter>('chapter.read', { chapterId, limit: 50, offset })
    if (!chapter) chapter = page
    else chapter.scenes.push(...page.scenes)
    if (page.scenes.length < 50) return chapter
  }
}
