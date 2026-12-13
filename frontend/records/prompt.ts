import type { Diary } from '../api/types'

type Reference = Pick<Diary, 'noteId' | 'revision' | 'title'>

export function recordPrompt(notes: readonly Reference[], origin: string, group?: { title: string, projectId?: string }) {
  if (!notes.length) throw new Error('请先选择记录。')
  const destination = group?.projectId ? '作品 ' + group.projectId : '合适的作品'
  const label = group ? '故事团「' + group.title + '」的' : ''
  return [
    '请将' + label + notes.length + ' 条 Sth 记录编入' + destination + '，先按下面的 noteId 和修订号用 diary.read 读原文。',
    ...notes.map(({ noteId, title, revision }, index) => {
      const url = new URL('/diaries/' + encodeURIComponent(noteId), origin)
      url.searchParams.set('revision', String(revision))
      return (index + 1) + '. ' + title.replace(/[\r\n]+/g, ' ') + '（noteId ' + noteId + '，修订 ' + revision + '）\n' + url.href
    }),
    '写场景或候选稿时，在 records 中引用实际使用的 noteId 和 revision。保留已有引用，将候选稿链接发给我，由我决定采用。',
  ].join('\n')
}
