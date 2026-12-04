// @vitest-environment happy-dom
/**
 * 公式栏的函数提示面板：
 * 敲函数名 → 弹候选；↑↓ 选；Enter 插入函数名；Esc 关掉候选。
 */
import { Editor } from '@tiptap/core'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import StarterKit from '@tiptap/starter-kit'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { RteTableCell, RteTableHeader } from '../../extensions/rteTableCells'
import RteTableFormulaBar from './RteTableFormulaBar.vue'

const TABLE_HTML = `
<table>
  <thead>
    <tr><th><p>项目</p></th><th><p>金额</p></th></tr>
  </thead>
  <tbody>
    <tr><td><p>A</p></td><td><p>10</p></td></tr>
    <tr><td><p>B</p></td><td><p>20</p></td></tr>
    <tr><td><p>合计</p></td><td><p></p></td></tr>
  </tbody>
</table>
`

let editor: Editor | null = null

function mountEditor() {
  editor = new Editor({
    element: document.createElement('div'),
    content: TABLE_HTML,
    extensions: [StarterKit, Table, TableRow, RteTableCell, RteTableHeader],
  })
  document.body.appendChild(editor.view.dom)
  return editor
}

function focusCell(row: number, col: number) {
  const ed = editor!
  let tablePos = -1
  ed.state.doc.descendants((node, pos) => {
    if (tablePos >= 0) return false
    if (node.type.name === 'table') tablePos = pos
    return tablePos < 0
  })
  let cellPos = -1
  let rowIndex = 0
  const table = ed.state.doc.nodeAt(tablePos)!
  table.forEach((rowNode, rowOffset) => {
    if (cellPos >= 0) return
    const rowPos = tablePos + 1 + rowOffset
    let colIndex = 0
    rowNode.forEach((_cellNode, cellOffset) => {
      if (cellPos >= 0) return
      if (rowIndex === row && colIndex === col) cellPos = rowPos + 1 + cellOffset
      colIndex += 1
    })
    rowIndex += 1
  })
  ed.commands.setTextSelection(cellPos + 2)
}

afterEach(() => {
  editor?.destroy()
  editor = null
  document.body.innerHTML = ''
})

describe('公式栏函数提示', () => {
  it('敲出函数名后弹出候选，列出签名与示例', async () => {
    const ed = mountEditor()
    const wrapper = mount(RteTableFormulaBar, { props: { editor: ed } })
    focusCell(3, 1)
    await flushPromises()

    const input = wrapper.find('.rte-formula-input')
    await input.setValue('=SU')
    await flushPromises()

    const list = wrapper.find('.rte-formula-suggest')
    expect(list.exists()).toBe(true)
    const text = list.text()
    expect(text).toContain('SUM')
    expect(text).toContain('SUM(')
    expect(text).toContain('=SUM(B2:B9)')
    wrapper.unmount()
  })

  it('↑↓ 移动高亮，Enter 插入函数名并补上左括号', async () => {
    const ed = mountEditor()
    const wrapper = mount(RteTableFormulaBar, { props: { editor: ed } })
    focusCell(3, 1)
    await flushPromises()

    const input = wrapper.find('.rte-formula-input')
    await input.setValue('=SU')
    await flushPromises()

    const items = wrapper.findAll('.rte-formula-suggest__item')
    expect(items.length).toBeGreaterThan(1)
    expect(items[0]!.classes()).toContain('is-active')

    await input.trigger('keydown.arrowdown')
    await flushPromises()
    expect(items[1]!.classes()).toContain('is-active')
    expect(items[0]!.classes()).not.toContain('is-active')

    await input.trigger('keydown.enter')
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('=SUMIF(')
    // 插入后候选收起，公式还没写进单元格
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(false)
    expect(ed.getHTML()).not.toContain('data-formula')
    wrapper.unmount()
  })

  it('Esc 先关掉候选，再按一次才放弃编辑', async () => {
    const ed = mountEditor()
    const wrapper = mount(RteTableFormulaBar, { props: { editor: ed } })
    focusCell(3, 1)
    await flushPromises()

    const input = wrapper.find('.rte-formula-input')
    await input.setValue('=SU')
    await flushPromises()
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(true)

    await input.trigger('keydown.esc')
    await flushPromises()
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(false)
    wrapper.unmount()
  })

  it('不是公式、或正在写参数时不弹候选', async () => {
    const ed = mountEditor()
    const wrapper = mount(RteTableFormulaBar, { props: { editor: ed } })
    focusCell(3, 1)
    await flushPromises()

    const input = wrapper.find('.rte-formula-input')
    await input.setValue('SUM(A1)')
    await flushPromises()
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(false)

    await input.setValue('=SUM(')
    await flushPromises()
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(false)

    await input.setValue('=A1')
    await flushPromises()
    expect(wrapper.find('.rte-formula-suggest').exists()).toBe(false)
    wrapper.unmount()
  })
})
