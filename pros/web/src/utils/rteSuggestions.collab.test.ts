// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { afterEach, describe, expect, it } from 'vitest'
import { SuggestionDelete, SuggestionInsert } from '../extensions/suggestionMarks'
import { SuggestionFormat } from '../extensions/suggestionFormatMark'
import { SuggestionMode } from '../extensions/suggestionMode'
import { collectSuggestionRanges } from './rteSuggestions'

const author = { id: 'u1', name: '甲' }
let editor: Editor | null = null

function mount() {
  editor = new Editor({
    element: document.createElement('div'),
    content: '<p>你好世界</p>',
    extensions: [
      StarterKit,
      SuggestionInsert,
      SuggestionDelete,
      SuggestionFormat,
      SuggestionMode.configure({
        enabled: () => true,
        author: () => author,
      }),
    ],
  })
  document.body.appendChild(editor.view.dom)
  return editor
}

afterEach(() => {
  editor?.destroy()
  editor = null
  document.body.innerHTML = ''
})

describe('条 013：协同远端事务不能记成本地修订', () => {
  it('带 ySyncPluginKey 的事务原样放过，不产生建议标记', () => {
    const ed = mount()
    const tr = ed.state.tr
    tr.insertText('远端加的', 1)
    tr.setMeta(ySyncPluginKey, { isChangeOrigin: true })
    ed.view.dispatch(tr)

    expect(ed.getHTML()).not.toContain('data-suggestion')
    expect(collectSuggestionRanges(ed.state.doc)).toEqual([])
    expect(ed.getText()).toContain('远端加的')
  })

  it('本地事务仍然记成建议', () => {
    const ed = mount()
    ed.commands.setTextSelection(1)
    ed.commands.insertContent('本地')
    expect(ed.getHTML()).toContain('data-suggestion="insert"')
    expect(collectSuggestionRanges(ed.state.doc).length).toBeGreaterThan(0)
  })
})
