// @vitest-environment happy-dom
/** 表格公式跨表引用：命名区域定义在别的表上时，公式要按那张表的网格求值。 */
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableRow } from '@tiptap/extension-table-row'
import type { Node as PmNode } from '@tiptap/pm/model'
import { RteTable } from '../extensions/rteTableNamed'
import { RteTableCell, RteTableHeader } from '../extensions/rteTableCells'
import { evaluateFormula } from './rteTableFormula'
import {
  buildFormulaScope,
  formulaScopeFor,
  tableFormulaUpdates,
  tableGrid,
} from './rteTableFormulaOps'
import { tableNameMap } from './rteTableNamedRange'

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
    extensions: [StarterKit.configure({ dropcursor: false }), RteTable, TableRow, RteTableHeader, RteTableCell],
    content,
  })
  return editor
}

/** 文档里第 index 张表（0 基）。 */
function tableAt(doc: Editor['state']['doc'], index: number): PmNode {
  const tables: PmNode[] = []
  doc.descendants((node) => {
    if (node.type.name === 'table') tables.push(node)
    return true
  })
  return tables[index]!
}

/** 给表节点挂命名区域（模拟用户在「命名」面板里建区域）。 */
function setNamedRanges(ed: Editor, tableIndex: number, ranges: Array<Record<string, unknown>>) {
  let pos = -1
  let seen = 0
  ed.state.doc.descendants((node, nodePos) => {
    if (node.type.name !== 'table') return true
    if (seen === tableIndex) {
      pos = nodePos
      return false
    }
    seen += 1
    return true
  })
  const tr = ed.state.tr.setNodeMarkup(pos, undefined, {
    ...ed.state.doc.nodeAt(pos)!.attrs,
    namedRanges: ranges,
  })
  ed.view.dispatch(tr)
}

const TWO_TABLES = `
<table>
  <tbody>
    <tr><th><p>项目</p></th><th><p>合计</p></th></tr>
    <tr><td><p>甲</p></td><td><p>=SUM(数量列)</p></td></tr>
  </tbody>
</table>
<p>中间段落</p>
<table>
  <tbody>
    <tr><th><p>数量列</p></th><th><p>备注</p></th></tr>
    <tr><td><p>10</p></td><td><p>a</p></td></tr>
    <tr><td><p>32</p></td><td><p>b</p></td></tr>
  </tbody>
</table>`

describe('表格公式跨表引用', () => {
  it('引用别的表上的命名区域时按那张表的网格求值', () => {
    const ed = makeEditor(TWO_TABLES)
    setNamedRanges(ed, 1, [{ name: '数量列', from: 'A2', to: 'A3' }])

    const tableA = tableAt(ed.state.doc, 0)
    const scope = formulaScopeFor(ed.state.doc, tableA)
    expect(scope).not.toBeNull()

    const result = evaluateFormula(
      '=SUM(数量列)',
      tableGrid(tableA),
      1,
      1,
      tableNameMap(tableA),
      scope ?? undefined,
    )
    expect(result.ok).toBe(true)
    expect(result.value).toBe('42')
  })

  it('两张表有同名地址时，跨表引用取的是被引用表的值', () => {
    const ed = makeEditor(TWO_TABLES)
    setNamedRanges(ed, 1, [{ name: '数量列', from: 'A2', to: 'A3' }])
    const tableA = tableAt(ed.state.doc, 0)
    const scope = formulaScopeFor(ed.state.doc, tableA)
    // 表 A 的 A2 写的是公式，取值必须来自表 B 的 A2:A3。
    const gridA = tableGrid(tableA)
    expect(gridA[1]?.[0]).toBe('甲')
    const result = evaluateFormula('=SUM(数量列)+7', gridA, 1, 1, tableNameMap(tableA), scope ?? undefined)
    expect(result.ok).toBe(true)
    expect(result.value).toBe('49')
  })

  it('目标表不存在时报 #REF!', () => {
    const ed = makeEditor(TWO_TABLES)
    // 命名区域显式指向文档里不存在的第 7 张表。
    setNamedRanges(ed, 0, [{ name: '数量列', from: 'A2', to: 'A3', table: 7 }])
    const tableA = tableAt(ed.state.doc, 0)
    const scope = formulaScopeFor(ed.state.doc, tableA)!
    const result = evaluateFormula(
      '=SUM(数量列)',
      tableGrid(tableA),
      1,
      1,
      tableNameMap(tableA),
      scope,
    )
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#REF!')
  })

  it('跨表循环引用不会死循环，报 #REF!', () => {
    const ed = makeEditor(`
      <table>
        <tbody>
          <tr><th><p>环</p></th><th><p>值</p></th></tr>
          <tr><td><p>=SUM(环)</p></td><td><p>=SUM(环)</p></td></tr>
        </tbody>
      </table>
      <table>
        <tbody>
          <tr><th><p>环</p></th><th><p>值</p></th></tr>
          <tr><td><p>=SUM(环)</p></td><td><p>1</p></td></tr>
        </tbody>
      </table>`)
    setNamedRanges(ed, 0, [{ name: '环', from: 'A2', to: 'A2' }])
    setNamedRanges(ed, 1, [{ name: '环', from: 'A2', to: 'A2' }])

    const tableA = tableAt(ed.state.doc, 0)
    const scope = formulaScopeFor(ed.state.doc, tableA)
    const result = evaluateFormula(
      '=SUM(环)',
      tableGrid(tableA),
      1,
      1,
      tableNameMap(tableA),
      scope ?? undefined,
    )
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#REF!')
  })

  it('整表重算时跨表公式也能拿到结果', () => {
    const ed = makeEditor(TWO_TABLES)
    setNamedRanges(ed, 1, [{ name: '数量列', from: 'A2', to: 'A3' }])
    const tableA = tableAt(ed.state.doc, 0)
    const built = buildFormulaScope(ed.state.doc)
    const index = built.indexOf(tableA)
    const scope = { scopes: built.scopes, index }
    const updates = tableFormulaUpdates(tableA, scope)
    const hit = updates.find((item) => item.next === '42')
    expect(hit).toBeTruthy()
  })

  it('没有作用域时，别的表上的命名区域一律 #NAME?', () => {
    const ed = makeEditor(TWO_TABLES)
    setNamedRanges(ed, 1, [{ name: '数量列', from: 'A2', to: 'A3' }])
    const tableA = tableAt(ed.state.doc, 0)
    const result = evaluateFormula('=SUM(数量列)', tableGrid(tableA), 1, 1, tableNameMap(tableA))
    expect(result.ok).toBe(false)
    expect(result.error).toBe('#NAME?')
  })
})
