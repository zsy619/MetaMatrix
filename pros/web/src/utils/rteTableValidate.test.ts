// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table } from '@tiptap/extension-table'
import { TableRow } from '@tiptap/extension-table-row'
import { RteTableCell, RteTableHeader } from '../extensions/rteTableCells'
import { RteTableEnhance } from '../extensions/rteTableEnhance'
import {
  checkRule,
  setTableValidationRules,
  tableValidationRules,
  validateTable,
} from './rteTableValidate'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

const TABLE = `<table><tbody>
<tr><th><p>品名</p></th><th><p>数量</p></th></tr>
<tr><td><p>香蕉</p></td><td><p>10</p></td></tr>
<tr><td><p>苹果</p></td><td><p></p></td></tr>
<tr><td><p>橙子</p></td><td><p>99</p></td></tr>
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

describe('表格数据校验', () => {
  it('必填规则命中空格子', () => {
    expect(checkRule('', { col: 0, kind: 'required' })).toBe('这一格不能为空')
    expect(checkRule('有值', { col: 0, kind: 'required' })).toBeNull()
  })

  it('范围规则看数值', () => {
    expect(checkRule('99', { col: 1, kind: 'range', min: 1, max: 50 })).toBe('取值应在 1 ~ 50 之间')
    expect(checkRule('10', { col: 1, kind: 'range', min: 1, max: 50 })).toBeNull()
    expect(checkRule('不是数字', { col: 1, kind: 'range', min: 1, max: 50 })).toBe('取值应在 1 ~ 50 之间')
  })

  it('正则规则不合法时不把整表判红', () => {
    expect(checkRule('abc', { col: 0, kind: 'pattern', pattern: '^[0-9]+$' })).toBe('格式不符合要求')
    expect(checkRule('abc', { col: 0, kind: 'pattern', pattern: '[bad(' })).toBeNull()
  })

  it('校验返回出错的行和列', () => {
    editor = createEditor()
    const issues = validateTable(editor!, [
      { col: 1, kind: 'required' },
      { col: 1, kind: 'range', min: 1, max: 50 },
    ])
    expect(issues).toHaveLength(2)
    expect(issues[0]).toMatchObject({ row: 1, col: 1 })
    expect(issues[1]).toMatchObject({ row: 2, col: 1 })
  })

  it('规则登记后可被读回', () => {
    editor = createEditor()
    setTableValidationRules(editor!, [{ col: 1, kind: 'required' }])
    expect(tableValidationRules(editor!)).toHaveLength(1)
  })

  it('出错的格子在界面上被标出来', () => {
    editor = createEditor()
    setTableValidationRules(editor!, [{ col: 1, kind: 'required' }])
    const cells = [...editor.view.dom.querySelectorAll('tbody td')] as HTMLElement[]
    const marked = cells.filter((cell) => (cell.getAttribute('style') || '').includes('var(--tg-red)'))
    expect(marked).toHaveLength(1)
    expect(marked[0]!.textContent).toBe('')
    expect(marked[0]!.closest('tr')?.textContent).toContain('苹果')
    expect(marked[0]!.getAttribute('title')).toBe('这一格不能为空')
  })
})
