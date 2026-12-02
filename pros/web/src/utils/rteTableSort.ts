/**
 * 表格排序（本地视图态）。
 *
 * 排序结果只存在于插件 state 里，不写进文档：
 * 文档保存出去仍然是作者排好的顺序，排序只是「当前这一眼怎么看」。
 * 这样协同、导出、版本对比都不会被一次临时排序污染。
 */

import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { compareTableCellText } from './rteTableExtras'
import {
  cellAtColumn,
  cellText,
  findTable,
  headerRowCount,
  tableEnhanceKey,
  tableRows,
  type TableSortState,
} from './rteTableCore'

export type TableSortDir = 'asc' | 'desc' | null

/** 三态循环：升序 → 降序 → 取消排序。 */
export function nextSortDir(dir: TableSortDir): TableSortDir {
  if (dir === 'asc') return 'desc'
  if (dir === 'desc') return null
  return 'asc'
}

/** 合计行固定在最后，不参与排序。 */
export function isSumRow(row: PmNode): boolean {
  const first = row.childCount ? cellText(row.child(0)) : ''
  return first === '合计' || first === 'SUM'
}

/**
 * 按列重排行。纯函数：返回同一批行节点对象的新数组，不复制、不改内容。
 *
 * 表头行留在最上面，合计行留在最下面，只排中间的数据行。
 */
export function sortRowsByColumn(rows: PmNode[], colIndex: number, dir: TableSortDir): PmNode[] {
  if (!dir) return rows
  const headerCount = headerRowCount(rows)
  const header = rows.slice(0, headerCount)
  const body = rows.slice(headerCount)
  const sumRows = body.filter(isSumRow)
  const data = body.filter((row) => !isSumRow(row))
  const sorted = [...data].sort((left, right) => {
    const leftCell = cellAtColumn(left, colIndex)
    const rightCell = cellAtColumn(right, colIndex)
    return compareTableCellText(leftCell ? cellText(leftCell) : '', rightCell ? cellText(rightCell) : '', dir === 'asc')
  })
  return [...header, ...sorted, ...sumRows]
}

/** 当前表格的排序状态；没有排过返回 null。 */
export function tableSortState(editor: Editor): TableSortState | null {
  const found = findTable(editor)
  if (!found) return null
  const state = tableEnhanceKey.getState(editor.state)
  return state?.sort[found.pos] ?? null
}

/**
 * 切换某列的排序方向。不传 dir 时按「升 → 降 → 取消」循环。
 *
 * 只发一条带 meta 的事务，不改文档内容。
 */
export function sortTable(editor: Editor, colIndex: number, dir?: TableSortDir): boolean {
  const found = findTable(editor)
  if (!found) return false
  const current = tableEnhanceKey.getState(editor.state)?.sort[found.pos]
  const next = dir === undefined ? nextSortDir(current?.dir ?? null) : dir
  const tr = editor.state.tr.setMeta(tableEnhanceKey, {
    type: 'sort',
    pos: found.pos,
    colIndex,
    dir: next,
  })
  editor.view.dispatch(tr)
  return true
}

/** 取消当前表格的排序。 */
export function clearTableSort(editor: Editor): boolean {
  const found = findTable(editor)
  if (!found) return false
  const tr = editor.state.tr.setMeta(tableEnhanceKey, {
    type: 'sort',
    pos: found.pos,
    colIndex: 0,
    dir: null,
  })
  editor.view.dispatch(tr)
  return true
}

/** 排序后应当显示的行顺序（文档顺序的节点对象），供视图层重排 DOM 用。 */
export function sortedRowOrder(table: PmNode, colIndex: number, dir: TableSortDir): PmNode[] {
  return sortRowsByColumn(tableRows(table), colIndex, dir)
}
