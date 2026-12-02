/**
 * 表格筛选（本地视图态）。
 *
 * 与排序一样，筛选只改视图不改文档：条件存在插件 state 里，
 * 命中的行用装饰隐藏，顶部提示「已筛选 x / y 行」。
 */

import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import {
  cellAtColumn,
  cellText,
  findTable,
  headerRowCount,
  tableEnhanceKey,
  tableRows,
} from './rteTableCore'

export type TableFilterOp = 'eq' | 'contains' | 'gt' | 'lt' | 'empty' | 'notEmpty'

export interface TableFilterCondition {
  col: number
  op: TableFilterOp
  value?: string
}

export const TABLE_FILTER_OPS: Array<{ value: TableFilterOp; label: string }> = [
  { value: 'eq', label: '等于' },
  { value: 'contains', label: '包含' },
  { value: 'gt', label: '大于' },
  { value: 'lt', label: '小于' },
  { value: 'empty', label: '为空' },
  { value: 'notEmpty', label: '不为空' },
]

function numericValue(text: string): number | null {
  const cleaned = text.replace(/[,\s¥￥$]/g, '')
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

/** 单个条件是否命中。两边都是数字时按数值比，否则按文字比。 */
export function matchFilterCondition(text: string, condition: TableFilterCondition): boolean {
  const raw = (text || '').trim()
  const target = (condition.value ?? '').trim()
  switch (condition.op) {
    case 'eq':
      return raw === target
    case 'contains':
      return target !== '' && raw.includes(target)
    case 'gt':
    case 'lt': {
      const left = numericValue(raw)
      const right = numericValue(target)
      if (left != null && right != null) {
        return condition.op === 'gt' ? left > right : left < right
      }
      const compared = raw.localeCompare(target, 'zh')
      return condition.op === 'gt' ? compared > 0 : compared < 0
    }
    case 'empty':
      return raw === ''
    case 'notEmpty':
      return raw !== ''
    default:
      return true
  }
}

/** 一行是否满足全部条件（AND）。 */
export function rowMatchesFilter(row: PmNode, conditions: TableFilterCondition[]): boolean {
  if (!conditions.length) return true
  return conditions.every((condition) => {
    const cell = cellAtColumn(row, condition.col)
    return matchFilterCondition(cell ? cellText(cell) : '', condition)
  })
}

/** 命中的行（可见行）与被隐藏的行。 */
export function filterRows(rows: PmNode[], conditions: TableFilterCondition[], headerCount = 0) {
  const visible: PmNode[] = []
  const hidden: PmNode[] = []
  rows.forEach((row, index) => {
    if (index < headerCount) {
      visible.push(row)
      return
    }
    if (rowMatchesFilter(row, conditions)) visible.push(row)
    else hidden.push(row)
  })
  return { visible, hidden }
}

export interface TableFilterSummary {
  shown: number
  total: number
  active: boolean
}

/** 当前表格的筛选状态；没有筛选条件返回 null。 */
export function tableFilterConditions(editor: Editor): TableFilterCondition[] | null {
  const found = findTable(editor)
  if (!found) return null
  const state = tableEnhanceKey.getState(editor.state)
  const conditions = state?.filter[found.pos]
  return conditions && conditions.length ? conditions : null
}

/** 「已筛选 x / y 行」的数据来源。 */
export function tableVisibleRowCount(editor: Editor): TableFilterSummary {
  const found = findTable(editor)
  if (!found) return { shown: 0, total: 0, active: false }
  const rows = tableRows(found.table)
  const headerCount = headerRowCount(rows)
  const conditions = tableFilterConditions(editor) || []
  const { visible } = filterRows(rows, conditions, headerCount)
  const total = Math.max(0, rows.length - headerCount)
  const shown = Math.max(0, visible.length - headerCount)
  return { shown, total, active: conditions.length > 0 }
}

/** 设置筛选条件。传空数组等于清除筛选。 */
export function filterTable(editor: Editor, conditions: TableFilterCondition[]): boolean {
  const found = findTable(editor)
  if (!found) return false
  const tr = editor.state.tr.setMeta(tableEnhanceKey, {
    type: 'filter',
    pos: found.pos,
    conditions: conditions.slice(),
  })
  editor.view.dispatch(tr)
  return true
}

/** 清除当前表格的筛选。 */
export function clearTableFilter(editor: Editor): boolean {
  const found = findTable(editor)
  if (!found) return false
  const tr = editor.state.tr.setMeta(tableEnhanceKey, {
    type: 'filter',
    pos: found.pos,
    conditions: [],
  })
  editor.view.dispatch(tr)
  return true
}
