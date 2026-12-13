import { expect, it } from 'vitest'
import { recordPrompt } from '../../frontend/records/prompt'

it('preserves cluster order and pins each saved revision without copying private text', () => {
  const refs = [
    { noteId: 'one', title: '船', revision: 7, body: '私人内容' },
    { noteId: 'a/b', title: '灯', revision: 2 },
  ]
  const text = recordPrompt(refs, 'https://author.example', { title: '北港', projectId: 'book-1' })
  expect(text).toContain('北港')
  expect(text).toContain('book-1')
  expect(text).not.toContain('私人内容')
  expect(text.match(/https:\/\/\S+/g)).toEqual([
    'https://author.example/diaries/one?revision=7',
    'https://author.example/diaries/a%2Fb?revision=2',
  ])
})
