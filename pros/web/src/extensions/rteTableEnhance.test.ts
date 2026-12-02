// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { RteTableCell, RteTableHeader } from './rteTableCells'
import { RteTableEnhance, RteTableEnhanceView } from './rteTableEnhance'
import { sortTable } from '../utils/rteTableSort'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

const TABLE = `<table><tbody>
<tr><th><p>品名</p></th><th><p>数量</p></th></tr>
<tr><td><p>香蕉</p></td><td><p>10</p></td></tr>
<tr><td><p>苹果</p></td><td><p>2</p></td></tr>
<tr><td><p>橙子</p></td><td><p>30</p></td></tr>
</tbody></table>`

function createEditor(withEnhanceView: boolean): Editor {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = new Editor({
    element: host,
    extensions: [
      StarterKit,
      Table.configure(
        withEnhanceView
          ? { resizable: false, View: RteTableEnhanceView }
          : { resizable: false },
      ),
      TableRow,
      RteTableHeader,
      RteTableCell,
      RteTableEnhance,
    ],
    content: TABLE,
  })
  instance.commands.setTextSelection(4)
  return instance
}

function bodyRows(ed: Editor): HTMLElement[] {
  return [...ed.view.dom.querySelectorAll('tbody tr')] as HTMLElement[]
}

/** 数据行的某一列文本（跳过表头行）。 */
function dataValues(ed: Editor, colIndex: number): string[] {
  return bodyRows(ed)
    .slice(1)
    .map((row) => row.children[colIndex]?.textContent ?? '')
}

function textPos(ed: Editor, text: string): number {
  let pos = -1
  ed.state.doc.descendants((node, at) => {
    if (pos < 0 && node.isText && node.text === text) pos = at
  })
  return pos
}

describe('表格增强插件', () => {
  it('排序后表格行按新顺序显示，文档内容不变', () => {
    editor = createEditor(true)
    const before = editor.getHTML()
    sortTable(editor!, 1, 'asc')
    expect(dataValues(editor!, 1)).toEqual(['2', '10', '30'])
    expect(editor.getHTML()).toBe(before)
  })

  it('降序同样只改显示顺序', () => {
    editor = createEditor(true)
    const before = editor.getHTML()
    sortTable(editor!, 1, 'desc')
    expect(dataValues(editor!, 1)).toEqual(['30', '10', '2'])
    expect(editor.getHTML()).toBe(before)
  })

  it('没有挂增强节点视图时不动 DOM，避免被当成外部改动', () => {
    editor = createEditor(false)
    const before = dataValues(editor!, 1)
    sortTable(editor!, 1, 'asc')
    expect(dataValues(editor!, 1)).toEqual(before)
  })

  it('排序列的表头显示方向指示', () => {
    editor = createEditor(true)
    sortTable(editor!, 1, 'asc')
    // 打印用的表头副本里也会带一份，所以只查正文表格。
    const indicators = [...editor.view.dom.querySelectorAll('tbody span')].filter((el) =>
      (el.textContent === '▲' || el.textContent === '▼'),
    )
    expect(indicators).toHaveLength(1)
    expect(indicators[0]!.textContent).toBe('▲')
  })

  it('单元格里按回车换段落，不拆表格行', () => {
    editor = createEditor(true)
    const rowsBefore = editor.state.doc.firstChild!.childCount
    editor.commands.setTextSelection(textPos(editor!, '香蕉'))
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    editor.view.dom.dispatchEvent(event)
    const cellAfter = editor.state.doc.firstChild!.child(1).child(0)
    expect(cellAfter.childCount).toBe(2)
    expect(editor.state.doc.firstChild!.childCount).toBe(rowsBefore)
  })

  it('单元格可以放内嵌块，表格结构不塌', () => {
    editor = createEditor(true)
    const cell = editor.state.doc.firstChild!.child(1).child(0)
    const end = cell.nodeSize - 2
    const image = editor.schema.nodes.image
    if (!image) return
    const tr = editor.state.tr.insert(end, image.create({ src: 'a.png' }))
    editor.view.dispatch(tr)
    const table = editor.state.doc.firstChild!
    expect(table.childCount).toBe(4)
    expect(table.child(1).child(0).childCount).toBe(2)
  })
})
