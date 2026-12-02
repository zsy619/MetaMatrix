/**
 * 表格列宽持久化。
 *
 * 宽度写在单元格的 `colwidth` 属性上（TipTap 官方约定）：
 * 数组长度等于该格横跨的列数，每个元素是那一列的像素宽度。
 * 之所以统一走这个属性，是因为只有它能随文档一起存下来；
 * 之前「各列等宽」写的就是它，但导出 HTML 时宽度没落成 style，
 * 换到别处打开就丢了，这里一并补上。
 */

import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { cellSpan, columnCount, findTable, tableRows } from './rteTableCore'

export const MIN_COLUMN_WIDTH = 60
export const DEFAULT_COLUMN_WIDTH = 160

function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_COLUMN_WIDTH
  return Math.max(MIN_COLUMN_WIDTH, Math.round(width))
}

/** 读出某一行的各列宽度；该行没写 colwidth 时用默认宽度占位。 */
export function rowColumnWidths(row: PmNode): number[] {
  const widths: number[] = []
  row.forEach((cell) => {
    const span = cellSpan(cell)
    const colwidth = cell.attrs.colwidth
    const list = Array.isArray(colwidth) ? colwidth : []
    for (let index = 0; index < span; index += 1) {
      const raw = Number(list[index])
      widths.push(Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_COLUMN_WIDTH)
    }
  })
  return widths
}

/**
 * 读出整张表的列宽。
 *
 * 表格里不同行的 colwidth 可能不一致（合并单元格、旧文档），
 * 这里按列取第一个有值的宽度，避免整张表宽度飘。
 */
export function readColumnWidths(table: PmNode): number[] {
  const rows = tableRows(table)
  const count = columnCount(rows)
  const widths = new Array<number>(count).fill(0)
  rows.forEach((row) => {
    const rowWidths = rowColumnWidths(row)
    rowWidths.forEach((width, index) => {
      if (index >= widths.length) return
      if (!widths[index] && width) widths[index] = width
    })
  })
  return widths.map((width) => width || DEFAULT_COLUMN_WIDTH)
}

/** 把宽度补齐到列数：多的截断，少的补默认宽度。 */
export function normalizeWidths(widths: number[], count: number): number[] {
  const result: number[] = []
  for (let index = 0; index < count; index += 1) {
    result.push(clampWidth(Number(widths[index])))
  }
  return result
}

/**
 * 把一组列宽写回表格节点。纯函数：返回新的表格节点，原节点不动。
 *
 * 合并单元格横跨多列时，colwidth 数组按列逐个写，
 * 这样浏览器算出来的合并宽度正好是这几列之和。
 */
export function applyColumnWidths(table: PmNode, widths: number[]): PmNode {
  const rows = tableRows(table)
  const count = columnCount(rows)
  const next = normalizeWidths(widths, count)
  const newRows: PmNode[] = []
  table.forEach((row) => {
    if (row.type.name !== 'tableRow') {
      newRows.push(row)
      return
    }
    const cells: PmNode[] = []
    let col = 0
    row.forEach((cell) => {
      const span = cellSpan(cell)
      const colwidth = next.slice(col, col + span)
      cells.push(cell.type.create({ ...cell.attrs, colwidth }, cell.content, cell.marks))
      col += span
    })
    newRows.push(row.type.create({ ...row.attrs }, cells, row.marks))
  })
  return table.type.create({ ...table.attrs }, newRows, table.marks)
}

/** 单列宽度对应的内联样式。导出 HTML 时靠它保住宽度。 */
export function cellWidthStyle(colwidth: unknown): string | null {
  if (!Array.isArray(colwidth) || !colwidth.length) return null
  const widths = colwidth.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0)
  if (!widths.length) return null
  return `width: ${widths.reduce((sum, value) => sum + value, 0)}px`
}

/** 表格内所有格子的宽度样式，导出时逐格写到 td/th 上。 */
export function tableCellWidthStyles(table: PmNode): string[] {
  const styles: string[] = []
  tableRows(table).forEach((row) => {
    row.forEach((cell) => {
      styles.push(cellWidthStyle(cell.attrs.colwidth) || '')
    })
  })
  return styles
}

function stayInTable(tr: Transaction, tablePos: number): Transaction {
  const node = tr.doc.nodeAt(tablePos)
  if (!node || node.type.name !== 'table') return tr
  const target = Math.min(tablePos + 3, tablePos + node.nodeSize - 1)
  try {
    return tr.setSelection(TextSelection.near(tr.doc.resolve(target)))
  } catch {
    return tr
  }
}

/** 设置某一列的宽度（像素）。只改列宽属性，不动单元格内容。 */
export function setColumnWidth(editor: Editor, colIndex: number, width: number): boolean {
  const found = findTable(editor)
  if (!found) return false
  const widths = readColumnWidths(found.table)
  if (colIndex < 0 || colIndex >= widths.length) return false
  const next = widths.slice()
  next[colIndex] = clampWidth(width)
  return setColumnWidths(editor, next)
}

/** 一次性设置所有列的宽度。 */
export function setColumnWidths(editor: Editor, widths: number[]): boolean {
  const found = findTable(editor)
  if (!found) return false
  const next = applyColumnWidths(found.table, widths)
  if (next.eq(found.table)) return false
  let tr = editor.state.tr.replaceWith(found.pos, found.pos + found.table.nodeSize, next)
  tr = stayInTable(tr, found.pos)
  editor.view.dispatch(tr)
  return true
}
