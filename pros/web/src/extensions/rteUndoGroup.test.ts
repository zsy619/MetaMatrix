// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, FontSize } from '@tiptap/extension-text-style'
import { undoDepth } from '@tiptap/pm/history'
import { applyFontSizeToSelection } from '../components/rte/selectionFormat'
import { RteUndoGroup } from './rteUndoGroup'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function mount(content = '<p>甲乙</p>') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), RteUndoGroup, TextStyle, FontSize],
    content,
  })
  return editor
}

describe('撤销按手势切开', () => {
  it('连续打字仍是一步，回车单独一步', () => {
    const ed = mount('<p></p>')
    ed.commands.insertContent('甲')
    ed.commands.insertContent('乙')
    expect(undoDepth(ed.state)).toBe(1)
    ed.commands.splitBlock()
    expect(undoDepth(ed.state)).toBe(2)
    ed.commands.undo()
    expect(ed.getText()).toBe('甲乙')
    expect(ed.state.doc.childCount).toBe(1)
  })

  it('粘贴整段不把前面的句子一起撤掉', () => {
    const ed = mount('<p></p>')
    ed.commands.insertContent('原文')
    ed.commands.insertContent('<p>粘进来</p>')
    expect(undoDepth(ed.state)).toBe(2)
    ed.commands.undo()
    expect(ed.getText()).toBe('原文')
  })

  it('连续改字号仍然只占一步', () => {
    const ed = mount('<p>甲乙</p>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    applyFontSizeToSelection(ed, '12pt')
    applyFontSizeToSelection(ed, '18pt')
    expect(ed.getHTML()).toContain('18pt')
    expect(undoDepth(ed.state)).toBe(1)
    ed.commands.undo()
    expect(ed.getHTML()).not.toContain('font-size')
  })
})
