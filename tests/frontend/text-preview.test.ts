import { describe, expect, it } from 'vitest'
import { noteListPreview } from '../../frontend/lib/text-preview.ts'

describe('noteListPreview', () => {
  it('uses explicit title and first collapsed body line for titled notes', () => {
    expect(
      noteListPreview({
        title: '2026-12-07 日记',
        body: '  今天   下雨了\n傍晚放晴  ',
        untitled: false,
      }),
    ).toEqual({
      headline: '2026-12-07 日记',
      excerpt: '今天 下雨了',
    })
  })

  it('omits excerpt when titled note body matches title', () => {
    expect(
      noteListPreview({
        title: '老家修房笔记',
        body: '  老家修房笔记  ',
        untitled: false,
      }),
    ).toEqual({
      headline: '老家修房笔记',
      excerpt: '',
    })
  })

  it('splits multi-line untitled notes at the first newline', () => {
    expect(
      noteListPreview({
        untitled: true,
        body: '第一行是想法\n第二行是补充细节\n第三行继续写',
      }),
    ).toEqual({
      headline: '第一行是想法',
      excerpt: '第二行是补充细节 第三行继续写',
    })
  })

  it('splits long single-line untitled notes at sentence or clause punctuation', () => {
    expect(
      noteListPreview({
        untitled: true,
        body: '如何才能回到过去呢？似乎是没有办法的，只能往前看了。',
      }),
    ).toEqual({
      headline: '如何才能回到过去呢？',
      excerpt: '似乎是没有办法的，只能往前看了。',
    })

    expect(
      noteListPreview({
        untitled: true,
        body: '想知道老家的房子是怎么做起来的，回忆起过去，似乎老家的房子做的还是很不错的',
      }),
    ).toEqual({
      headline: '想知道老家的房子是怎么做起来的',
      excerpt: '回忆起过去，似乎老家的房子做的还是很不错的',
    })
  })

  it('keeps short single-line untitled notes intact and falls back when empty', () => {
    expect(
      noteListPreview({
        untitled: true,
        body: '不知道每天该做什么',
      }),
    ).toEqual({
      headline: '不知道每天该做什么',
      excerpt: '',
    })

    expect(
      noteListPreview({
        untitled: true,
        body: '   \n  ',
      }),
    ).toEqual({
      headline: '无标题记录',
      excerpt: '',
    })
  })
})
