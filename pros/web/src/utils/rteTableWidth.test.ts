// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { RteTableCell, RteTableHeader } from '../extensions/rteTableCells'
import {
  applyColumnWidths,
  cellWidthStyle,
  normalizeWidths,
  readColumnWidths,
  setColumnWidth,
  setColumnWidths,
} from './rteTableWidth'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

const TABLE = `<table><tbody>
<tr><th><p>品名</p></th><th><p>数量</p></th></tr>
<tr><td><p>苹果</p></td><td><p>3</p></td></tr>
</tbody></table>`

function createEditor(content = TABLE): Editor {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = new Editor({
    element: host,
    extensions: [StarterKit, Table.configure({ resizable: false }), TableRow, RteTableHeader, RteTableCell],
    content,
  })
  instance.commands.setTextSelection(4)
  return instance
}

describe('表格列宽持久化', () => {
  it('没写宽度时按默认宽度占位', () => {
    editor = createEditor()
    const table = editor.state.doc.firstChild
    expect(readColumnWidths(table!)).toEqual([160, 160])
  })

  it('设置某一列宽度后写进所有行的同一列', () => {
    editor = createEditor()
    expect(setColumnWidth(editor, 1, 240)).toBe(true)
    const table = editor.state.doc.firstChild!
    expect(readColumnWidths(table)).toEqual([160, 240])
    const rows: number[][] = []
    table.forEach((row) => {
      const widths: number[] = []
      row.forEach((cell) => {
        widths.push(...(cell.attrs.colwidth as number[]))
      })
      rows.push(widths)
    })
    expect(rows).toEqual([
      [160, 240],
      [160, 240],
    ])
  })

  it('宽度会跟着导出的 HTML 一起走', () => {
    editor = createEditor()
    setColumnWidth(editor, 0, 200)
    const html = editor.getHTML()
    expect(html).toContain('colwidth="200"')
    expect(html).toContain('width: 200px')
  })

  it('合并单元格按跨列数写宽度', () => {
    editor = createEditor(
      `<table><tbody>
      <tr><th colspan="2"><p>合并</p></th></tr>
      <tr><td><p>甲</p></td><td><p>乙</p></td></tr>
      </tbody></table>`,
    )
    setColumnWidths(editor, [180, 220])
    const table = editor.state.doc.firstChild!
    const headerCell = table.child(0).child(0)
    expect(headerCell.attrs.colwidth).toEqual([180, 220])
  })

  it('applyColumnWidths 是纯函数，不改原节点', () => {
    editor = createEditor()
    const table = editor.state.doc.firstChild!
    const next = applyColumnWidths(table, [100, 120])
    expect(readColumnWidths(table)).toEqual([160, 160])
    expect(readColumnWidths(next)).toEqual([100, 120])
  })

  it('宽度不足最小值时兜底', () => {
    expect(normalizeWidths([10, 300], 2)).toEqual([60, 300])
  })

  it('单元格宽度样式按跨列求和', () => {
    expect(cellWidthStyle([100, 60])).toBe('width: 160px')
    expect(cellWidthStyle(null)).toBeNull()
  })
})
