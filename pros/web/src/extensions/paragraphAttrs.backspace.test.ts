// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ParagraphAttrs } from './paragraphAttrs'
import { listBackspaceTarget } from '../utils/rteListBackspace'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function makeEditor(content: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), ParagraphAttrs],
    content,
  })
  return editor
}

/** 把光标放到第 n 个段落（按文档顺序，从 0 开始）的开头。 */
function focusParagraph(ed: Editor, index = 0) {
  const positions: number[] = []
  ed.state.doc.descendants((node, pos) => {
    if (node.type.name === 'paragraph') positions.push(pos + 1)
    return true
  })
  const target = positions[index]
  if (target == null) throw new Error('没有找到目标段落')
  ed.commands.setTextSelection(target)
}

describe('空列表项按 Backspace 提升层级', () => {
  it('空的嵌套列表项判定为提升一级', () => {
    const ed = makeEditor('<ul><li><p>甲</p></li><li><p>乙</p><ul><li><p></p></li></ul></li></ul>')
    focusParagraph(ed, 2)
    expect(listBackspaceTarget(ed.state)).toBe('listItem')
  })

  it('最外层的空列表项也判定为可提升（提升后变成段落）', () => {
    const ed = makeEditor('<ul><li><p></p></li></ul>')
    focusParagraph(ed, 0)
    expect(listBackspaceTarget(ed.state)).toBe('listItem')
  })

  it('列表项里有文字时不接管', () => {
    const ed = makeEditor('<ul><li><p>甲</p></li><li><p>乙</p><ul><li><p>有文字</p></li></ul></li></ul>')
    focusParagraph(ed, 2)
    expect(listBackspaceTarget(ed.state)).toBeNull()
  })

  it('有选区时不接管', () => {
    const ed = makeEditor('<ul><li><p>甲</p></li><li><p>乙</p></li></ul>')
    ed.commands.setTextSelection({ from: 1, to: 3 })
    expect(listBackspaceTarget(ed.state)).toBeNull()
  })

  it('普通段落不接管', () => {
    const ed = makeEditor('<p>普通段落</p>')
    focusParagraph(ed, 0)
    expect(listBackspaceTarget(ed.state)).toBeNull()
  })
})
