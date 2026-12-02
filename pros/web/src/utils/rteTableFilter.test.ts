// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import type { Node as PmNode } from '@tiptap/pm/model'
import { RteTableCell, RteTableHeader } from '../extensions/rteTableCells'
import { RteTableEnhance } from '../extensions/rteTableEnhance'
import {
  clearTableFilter,
  filterRows,
  filterTable,
  matchFilterCondition,
  tableFilterConditions,
  tableVisibleRowCount,
} from './rteTableFilter'
import { tableEnhanceKey } from './rteTableCore'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

const TABLE = `<table><tbody>
<tr><th><p>品名</p></th><th><p>数量</p></th></tr>
<tr><td><p>香蕉</p></td><td><p>10</p></td></tr>
<tr><td><p>苹果</p></td><td><p>2</p></td></tr>
<tr><td><p>橙子</p></td><td><p></p></td></tr>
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

describe('表格筛选（本地视图）', () => {
  it('六种条件各自命中', () => {
    expect(matchFilterCondition('苹果', { col: 0, op: 'eq', value: '苹果' })).toBe(true)
    expect(matchFilterCondition('苹果', { col: 0, op: 'contains', value: '苹' })).toBe(true)
    expect(matchFilterCondition('30', { col: 1, op: 'gt', value: '10' })).toBe(true)
    expect(matchFilterCondition('2', { col: 1, op: 'lt', value: '10' })).toBe(true)
    expect(matchFilterCondition('', { col: 1, op: 'empty' })).toBe(true)
    expect(matchFilterCondition('10', { col: 1, op: 'notEmpty' })).toBe(true)
  })

  it('带千分位的数字按数值比', () => {
    expect(matchFilterCondition('1,200', { col: 0, op: 'gt', value: '1000' })).toBe(true)
  })

  it('隐藏不满足条件的行，表头保留', () => {
    editor = createEditor()
    const table = editor.state.doc.firstChild!
    const rows: PmNode[] = []
    table.forEach((row) => rows.push(row))
    const { visible, hidden } = filterRows(rows, [{ col: 1, op: 'gt', value: '5' }], 1)
    expect(hidden).toHaveLength(2)
    expect(visible).toHaveLength(2)
    expect(visible[0]!.textContent).toContain('品名')
  })

  it('筛选后统计出「已筛选 x / y 行」，文档不变', () => {
    editor = createEditor()
    const before = editor.getHTML()
    expect(filterTable(editor!, [{ col: 1, op: 'gt', value: '5' }])).toBe(true)
    expect(tableFilterConditions(editor!)).toHaveLength(1)
    expect(tableVisibleRowCount(editor!)).toEqual({ shown: 1, total: 3, active: true })
    expect(editor.getHTML()).toBe(before)
  })

  it('被筛掉的行在界面上隐藏', () => {
    editor = createEditor()
    filterTable(editor!, [{ col: 1, op: 'gt', value: '5' }])
    const rows = [...editor.view.dom.querySelectorAll('tbody tr')] as HTMLElement[]
    const displays = rows.map((row) => row.style.display)
    expect(displays[0]).toBe('')
    expect(displays[1]).toBe('')
    expect(displays[2]).toBe('none')
    expect(displays[3]).toBe('none')
  })

  it('顶部出现筛选提示条', () => {
    editor = createEditor()
    filterTable(editor!, [{ col: 1, op: 'gt', value: '5' }])
    const bar = editor.view.dom.querySelector('[contenteditable="false"]')
    expect(bar?.textContent).toContain('已筛选 1 / 3 行')
  })

  it('清除筛选后恢复全部行', () => {
    editor = createEditor()
    filterTable(editor!, [{ col: 1, op: 'gt', value: '5' }])
    expect(clearTableFilter(editor!)).toBe(true)
    expect(tableFilterConditions(editor!)).toBeNull()
    expect(tableVisibleRowCount(editor!)).toEqual({ shown: 3, total: 3, active: false })
    const rows = [...editor.view.dom.querySelectorAll('tbody tr')] as HTMLElement[]
    expect(rows.map((row) => row.style.display)).toEqual(['', '', '', ''])
  })

  it('筛选状态存在插件 state 里，不进文档', () => {
    editor = createEditor()
    filterTable(editor!, [{ col: 0, op: 'eq', value: '苹果' }])
    const state = tableEnhanceKey.getState(editor.state)
    expect(state?.filter[0]).toHaveLength(1)
    expect(editor.getHTML()).not.toContain('已筛选')
  })

  it('提示条上的「清除筛选」按钮能还原全部行', () => {
    editor = createEditor()
    filterTable(editor!, [{ col: 1, op: 'gt', value: '5' }])
    const button = [...editor.view.dom.querySelectorAll('button')].find(
      (el) => el.textContent === '清除筛选',
    )
    expect(button).toBeTruthy()
    button!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(tableFilterConditions(editor!)).toBeNull()
    const rows = [...editor.view.dom.querySelectorAll('tbody tr')] as HTMLElement[]
    expect(rows.map((row) => row.style.display)).toEqual(['', '', '', ''])
  })
})
