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

/**
 * 取某一列上生效的筛选文本。
 *
 * 只有「包含 / 等于」是带文本的条件，
 * 「为空 / 不为空 / 大于 / 小于」没有输入框文本。
 */
export function filterValueOf(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
): string {
  if (!conditions?.length) return ''
  const hit = conditions.find(
    (item) => item.col === colIndex && (item.op === 'contains' || item.op === 'eq'),
  )
  return hit?.value ?? ''
}

/**
 * 输入框回车后写回的条件。
 *
 * 空文本 = 清除这一列的筛选（返回空数组）；
 * 非空 = 用当前运算符替换这一列上的旧条件，
 * 其它列的条件原样保留（多列筛选是 AND）。
 */
export function conditionFromInput(
  conditions: TableFilterCondition[] | undefined,
  colIndex: number,
  op: TableFilterOp,
  text: string,
): TableFilterCondition[] {
  const rest = (conditions ?? []).filter((item) => item.col !== colIndex)
  const value = text.trim()
  if (!value) return rest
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
