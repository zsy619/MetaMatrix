// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import type { Node as PmNode } from '@tiptap/pm/model'
import { RteTableCell, RteTableHeader } from '../extensions/rteTableCells'
import { RteTableEnhance } from '../extensions/rteTableEnhance'
import { tableEnhanceKey } from './rteTableCore'
import { nextSortDir, sortRowsByColumn, sortTable, tableSortState } from './rteTableSort'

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

function createEditor(content = TABLE): Editor {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = new Editor({
    element: host,
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      RteTableHeader,
      RteTableCell,
      RteTableEnhance,
    ],
    content,
  })
  instance.commands.setTextSelection(4)
  return instance
}

describe('表格排序（本地视图）', () => {
  it('方向按升 → 降 → 取消循环', () => {
    expect(nextSortDir(null)).toBe('asc')
    expect(nextSortDir('asc')).toBe('desc')
    expect(nextSortDir('desc')).toBe(null)
  })

  it('按数量列升序排数据行，表头不动', () => {
    editor = createEditor()
    const table = editor!.state.doc.firstChild!
    const rows: PmNode[] = []
    table.forEach((row, index) => {
      if (index === 0) return
      rows.push(row)
    })
    const sorted = sortRowsByColumn(rows, 1, 'asc')
    expect(sorted.map((row) => row.child(1).textContent)).toEqual(['2', '10', '30'])
    // 纯函数：原文档的行顺序没动
    expect(table.child(1).child(1).textContent).toBe('10')
  })

  it('排序结果里表头在最上、合计行在最下', () => {
    editor = createEditor(
      `<table><tbody>
      <tr><th><p>品名</p></th><th><p>数量</p></th></tr>
      <tr><td><p>香蕉</p></td><td><p>10</p></td></tr>
      <tr><td><p>合计</p></td><td><p>12</p></td></tr>
      <tr><td><p>苹果</p></td><td><p>2</p></td></tr>
      </tbody></table>`,
    )
    const table = editor.state.doc.firstChild!
    const rows: PmNode[] = []
    table.forEach((row) => rows.push(row))
    const sorted = sortRowsByColumn(rows, 1, 'asc')
    expect(sorted.map((row) => row.textContent)).toEqual(['品名数量', '苹果2', '香蕉10', '合计12'])
  })

  it('排序只改视图状态，文档内容不动', () => {
    editor = createEditor()
    const before = editor.getHTML()
    expect(sortTable(editor!, 1)).toBe(true)
    expect(editor.getHTML()).toBe(before)
    const state = tableEnhanceKey.getState(editor.state)
    expect(state?.sort[0]?.dir).toBe('asc')
  })

  it('连点表头按三态循环', () => {
    editor = createEditor()
    sortTable(editor!, 1)
    expect(tableSortState(editor!)?.dir).toBe('asc')
    sortTable(editor!, 1)
    expect(tableSortState(editor!)?.dir).toBe('desc')
    sortTable(editor!, 1)
    expect(tableSortState(editor!)).toBeNull()
  })
})
