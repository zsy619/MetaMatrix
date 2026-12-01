// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'
import { HundredBlock } from './hundredBlock'

describe('百项块', () => {
  it('投票块写入正文后还能读回选项', () => {
    const host = document.createElement('div')
    const editor = new Editor({
      element: host,
      extensions: [StarterKit.configure({ dropcursor: false }), HundredBlock],
      content: '<p>正文</p>',
    })
    editor.chain().focus('end').insertHundredBlock({
      kind: 'vote',
      label: '下周怎么排',
      payload: JSON.stringify({ options: ['周一', '周三'], multiple: false, votes: {} }),
    }).run()
    const html = editor.getHTML()
    expect(html).toContain('data-type="hundred-block"')
    expect(html).toContain('下周怎么排')
    const again = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit.configure({ dropcursor: false }), HundredBlock],
      content: html,
    })
    expect(again.getJSON().content?.some((node) => node.type === 'hundredBlock' && node.attrs?.kind === 'vote')).toBe(true)
    editor.destroy()
    again.destroy()
  })
})
