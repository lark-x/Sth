// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import StoryProse from '../../frontend/workbench/StoryProse.vue'
import { createPlainTextState, docToText, plainTextToSlice, textToDoc } from '../../frontend/writing/prosemirror-plain'

describe('prosemirror-plain & StoryProse', () => {
  it('round-trips LF, CRLF, empty string, and blank lines faithfully', () => {
    for (const sample of ['', '单行文字', '第一段\n\n第三段', '甲\n乙\n丙']) {
      expect(docToText(textToDoc(sample))).toBe(sample)
    }
    const crlf = '第一行\r\n\r\n第二行'
    expect(docToText(textToDoc(crlf), crlf)).toBe(crlf)
  })

  it('normalizes pasted text into plain-text paragraph slices without marks', () => {
    const slice = plainTextToSlice('第一段\r\n第二段\n第三段')
    expect(slice.openStart).toBe(1)
    expect(slice.openEnd).toBe(1)
    expect(slice.content.childCount).toBe(3)
    expect(slice.content.child(0).textContent).toBe('第一段')
    expect(slice.content.child(1).textContent).toBe('第二段')
    expect(slice.content.child(2).textContent).toBe('第三段')
  })

  it('creates an undoable state and syncs StoryProse accessibility, readonly, and modelValue in DOM', async () => {
    const state = createPlainTextState('初始')
    expect(docToText(state.doc)).toBe('初始')

    const wrapper = mount(StoryProse, {
      props: { modelValue: '第一段\n第二段', id: 'scene-body', 'aria-describedby': 'hint-1' },
    })
    const textbox = wrapper.find('.ProseMirror')
    expect(textbox.exists()).toBe(true)
    expect(textbox.attributes('role')).toBe('textbox')
    expect(textbox.attributes('aria-label')).toBe('本幕正文')
    expect(textbox.attributes('aria-multiline')).toBe('true')
    expect(textbox.attributes('id')).toBe('scene-body')
    expect(textbox.attributes('aria-describedby')).toBe('hint-1')
    expect(textbox.attributes('contenteditable')).toBe('true')
    expect(textbox.findAll('p').map(p => p.text())).toEqual(['第一段', '第二段'])

    await wrapper.setProps({ readonly: true, immersive: true })
    await nextTick()
    expect(textbox.attributes('aria-readonly')).toBe('true')
    expect(textbox.attributes('contenteditable')).toBe('false')
    expect(textbox.classes()).toContain('min-h-[75dvh]')

    await wrapper.setProps({ modelValue: '外部更新的内容' })
    await nextTick()
    expect(textbox.findAll('p').map(p => p.text())).toEqual(['外部更新的内容'])

    wrapper.unmount()
  })
})
