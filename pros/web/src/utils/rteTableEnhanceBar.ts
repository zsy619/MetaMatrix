/**
 * 表格增强工具条（排序 / 筛选的入口）的纯逻辑。
 *
 * 排序、筛选的能力早就在 `rteTableSort` / `rteTableFilter` 里，
 * 但没有入口就等于没有功能——这一层只负责把「光标落在哪一列」
 * 「当前是什么状态」「输入框回车后要写什么条件」这三件事算清楚，
 * DOM 交给扩展层。
 */

import type { TableFilterCondition, TableFilterOp } from './rteTableFilter'
import type { TableSortDir } from './rteTableSort'
import { filterOpNeedsValue, type FilterOp } from './rteTableFilterOps'

export interface TableEnhanceBarState {
  /** 光标所在列（视觉列号，0 基）。 */
  colIndex: number
  /** 当前排序列的方向，没有排序就是 null。 */
  sortDir: TableSortDir
  /** 当前列的筛选运算符。 */
  filterOp: TableFilterOp
  /** 当前列的筛选文本。 */
  filterValue: string
  /** 表格上是否已经有筛选。 */
  filterActive: boolean
}

/** 「第 N 列」的人话标签。 */
export function tableColumnLabel(colIndex: number): string {
  return `第 ${Math.max(0, colIndex) + 1} 列`
}

/** 某一列上生效的筛选条件。 */
export function filterConditionOf(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
): TableFilterCondition | undefined {
  return conditions?.find((item) => item.col === colIndex)
}

/** 某一列上生效的筛选运算符；没有条件时回落到「包含」。 */
export function filterOpOf(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
): FilterOp {
  return filterConditionOf(conditions, colIndex)?.op ?? 'contains'
}

/** 某一列上生效的筛选值（区间运算符返回起点与终点）。 */
export function filterValuePairOf(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
): { value: string; value2: string } {
  const hit = filterConditionOf(conditions, colIndex)
  return { value: hit?.value ?? '', value2: hit?.value2 ?? '' }
}

/**
 * 取某一列上生效的筛选文本。
 *
 * 「为空 / 不为空」没有输入框文本；
 * 其余运算符都带值（区间有两端，集合是一段逗号分隔的原文）。
 */
export function filterValueOf(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
): string {
  if (!conditions?.length) return ''
  const hit = filterConditionOf(conditions, colIndex)
  if (!hit) return ''
  if (!filterOpNeedsValue(hit.op)) return ''
  return hit?.value ?? ''
}

/**
 * 输入框回车后写回的条件。
 *
 * - 「为空 / 不为空」不需要输入框文本，只要有运算符就成立；
 * - 其它运算符：空文本 = 清除这一列的筛选（返回空数组）；
 * - 区间运算符还要给结束值，两端都填了才成立；
 * - 生效的条件替换这一列上的旧条件，其它列的条件原样保留（多列筛选是 AND）。
 */
export function conditionFromInput(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
  op: TableFilterOp,
  text: string,
  text2 = '',
): TableFilterCondition[] {
  const rest = (conditions ?? []).filter((item) => item.col !== colIndex)
  if (!filterOpNeedsValue(op)) {
    return [...rest, { col: colIndex, op }]
  }
  const value = text.trim()
  if (!value) return rest
  if (op === 'between') {
    const to = text2.trim()
    if (!to) return rest
    return [...rest, { col: colIndex, op, value, value2: to }]
  }
  return [...rest, { col: colIndex, op, value }]
}

/** 排序按钮的高亮态：当前排序列 + 当前方向。 */
export function sortButtonActive(
  dir: TableSortDir,
  colIndex: number,
  target: { colIndex: number; dir: TableSortDir },
): boolean {
  return !!dir && target.colIndex === colIndex && target.dir === dir
}

/** 工具条一句话说明当前状态，用于 title 提示与无障碍标签。 */
export function describeTableEnhanceState(state: TableEnhanceBarState): string {
  const parts: string[] = []
  if (state.sortDir) parts.push(`${tableColumnLabel(state.colIndex)}按${state.sortDir === 'asc' ? '升序' : '降序'}`)
  if (state.filterActive) parts.push(`已筛选${state.filterValue ? `：${state.filterValue}` : ''}`)
  if (!parts.length) return '表格增强'
  return `表格增强 · ${parts.join(' · ')}`
}
