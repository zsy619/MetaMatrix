/**
 * 表格增强（列宽 / 排序 / 筛选 / 校验）的公共底座。
 *
 * 四条能力必须共用同一套口径：哪些行算表头、某一列对应第几个格子、
 * 单元格文本怎么取。口径一旦分叉，「排序后高亮的那一行」和
 * 「校验报错的那一行」就会对不上，排查起来非常痛苦。
 */

import { PluginKey } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { TableFilterCondition } from './rteTableFilter'
import type { TableSortDir } from './rteTableSort'
import type { TableValidationRule } from './rteTableValidate'

export const TABLE_NODE = 'table'
export const ROW_NODE = 'tableRow'
export const CELL_NODE = 'tableCell'
export const HEADER_NODE = 'tableHeader'

/** 单元格文本：换行与多余空白压成空格，排序和筛选才不会被排版拆散。 */
export function cellText(cell: PmNode): string {
  return (cell.textContent || '').replace(/\s+/g, ' ').trim()
}

export function isCellNode(node: PmNode): boolean {
  return node.type.name === CELL_NODE || node.type.name === HEADER_NODE
}

/** 单元格横跨的列数。合并单元格按跨列数参与列口径。 */
export function cellSpan(cell: PmNode): number {
  return Math.max(1, Number(cell.attrs.colspan) || 1)
}

/** 整行都是表头单元格才算表头行；只有首列是表头的行仍然参与排序。 */
export function isHeaderRow(row: PmNode): boolean {
  if (!row.childCount) return false
  let headers = 0
  row.forEach((cell) => {
    if (cell.type.name === HEADER_NODE) headers += 1
  })
  return headers === row.childCount
}

export function tableRows(table: PmNode): PmNode[] {
  const rows: PmNode[] = []
  table.forEach((row) => {
    if (row.type.name === ROW_NODE) rows.push(row)
  })
  return rows
}

export function rowCells(row: PmNode): PmNode[] {
  const cells: PmNode[] = []
  row.forEach((cell) => {
    cells.push(cell)
  })
  return cells
}

/** 表格的总列数：各行按 colspan 展开后的最大列数。 */
export function columnCount(rows: PmNode[]): number {
  let max = 0
  rows.forEach((row) => {
    let span = 0
    row.forEach((cell) => {
      span += cellSpan(cell)
    })
    if (span > max) max = span
  })
  return max
}

/** 开头连续的表头行数量。 */
export function headerRowCount(rows: PmNode[]): number {
  let count = 0
  while (count < rows.length && isHeaderRow(rows[count]!)) count += 1
  return count
}

/** 按「视觉列号」取格子：合并单元格横跨的每一列都指向同一个格子。 */
export function cellAtColumn(row: PmNode, colIndex: number): PmNode | null {
  let col = 0
  let found: PmNode | null = null
  row.forEach((cell) => {
    if (found) return
    const span = cellSpan(cell)
    if (colIndex >= col && colIndex < col + span) found = cell
    col += span
  })
  return found
}

/** 光标所在的那张表。表格外返回 null。 */
export function findTable(editor: Editor): { table: PmNode; pos: number } | null {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== TABLE_NODE) continue
    return { table: $from.node(depth), pos: $from.before(depth) }
  }
  return null
}

export interface TableRowEntry {
  node: PmNode
  pos: number
}

export interface TableEntry {
  pos: number
  table: PmNode
  rows: TableRowEntry[]
}

/** 列出文档里所有表格及每一行的位置。装饰、筛选、校验都基于它。 */
export function collectTables(doc: PmNode): TableEntry[] {
  const entries: TableEntry[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== TABLE_NODE) return true
    const rows: TableRowEntry[] = []
    let rowPos = pos + 1
    node.forEach((row) => {
      if (row.type.name === ROW_NODE) rows.push({ node: row, pos: rowPos })
      rowPos += row.nodeSize
    })
    entries.push({ pos, table: node, rows })
    return true
  })
  return entries
}

export interface TableCellEntry {
  node: PmNode
  pos: number
  rowIndex: number
  colIndex: number
}

/** 表格里所有格子的位置。colIndex 是展开合并单元格后的视觉列号。 */
export function collectCells(entry: TableEntry): TableCellEntry[] {
  const cells: TableCellEntry[] = []
  entry.rows.forEach((row, rowIndex) => {
    let cellPos = row.pos + 1
    let col = 0
    row.node.forEach((cell) => {
      cells.push({ node: cell, pos: cellPos, rowIndex, colIndex: col })
      cellPos += cell.nodeSize
      col += cellSpan(cell)
    })
  })
  return cells
}

export interface TableSortState {
  colIndex: number
  dir: TableSortDir
}

export interface TableEnhanceState {
  sort: Record<number, TableSortState>
  filter: Record<number, TableFilterCondition[]>
  rules: Record<number, TableValidationRule[]>
}

export type TableEnhanceMeta =
  | { type: 'sort'; pos: number; colIndex: number; dir: TableSortDir }
  | { type: 'filter'; pos: number; conditions: TableFilterCondition[] }
  | { type: 'rules'; pos: number; rules: TableValidationRule[] }
  | { type: 'clear'; pos: number }

export const tableEnhanceKey = new PluginKey<TableEnhanceState>('rteTableEnhance')

export function emptyEnhanceState(): TableEnhanceState {
  return { sort: {}, filter: {}, rules: {} }
}
