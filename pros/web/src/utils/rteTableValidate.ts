/**
 * 表格数据校验。
 *
 * 三类规则：必填、取值范围、正则。校验结果只读不算：
 * 「哪些格子不合法」由 validateTable 给出，画不画标记由视图层决定。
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

export type TableValidationKind = 'required' | 'range' | 'pattern'

export interface TableValidationRule {
  col: number
  kind: TableValidationKind
  min?: number
  max?: number
  pattern?: string
  message?: string
}

export interface TableValidationIssue {
  /** 数据行下标（0 基，不含表头行） */
  row: number
  /** 视觉列号（展开合并单元格后的列） */
  col: number
  message: string
}

function defaultMessage(rule: TableValidationRule): string {
  if (rule.message) return rule.message
  if (rule.kind === 'required') return '这一格不能为空'
  if (rule.kind === 'range') {
    const min = rule.min
    const max = rule.max
    if (min != null && max != null) return `取值应在 ${min} ~ ${max} 之间`
    if (min != null) return `取值不能小于 ${min}`
    if (max != null) return `取值不能大于 ${max}`
    return '取值超出允许范围'
  }
  return '格式不符合要求'
}

function numericValue(text: string): number | null {
  const cleaned = text.replace(/[,\s¥￥$]/g, '')
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

/** 单条规则是否报错。 */
export function checkRule(text: string, rule: TableValidationRule): string | null {
  const raw = (text || '').trim()
  if (rule.kind === 'required') {
    return raw === '' ? defaultMessage(rule) : null
  }
  if (rule.kind === 'range') {
    if (raw === '') return null
    const value = numericValue(raw)
    if (value == null) return defaultMessage(rule)
    if (rule.min != null && value < rule.min) return defaultMessage(rule)
    if (rule.max != null && value > rule.max) return defaultMessage(rule)
    return null
  }
  if (!rule.pattern) return null
  if (raw === '') return null
  let regex: RegExp
  try {
    regex = new RegExp(rule.pattern)
  } catch {
    // 规则本身写错时不能把整表判红，只当这条规则不存在。
    return null
  }
  return regex.test(raw) ? null : defaultMessage(rule)
}

/** 对一组行做校验。headerCount 之前的是表头行，不参与校验。 */
export function validateRows(
  rows: PmNode[],
  rules: TableValidationRule[],
  headerCount = 0,
): TableValidationIssue[] {
  const issues: TableValidationIssue[] = []
  rows.forEach((row, index) => {
    if (index < headerCount) return
    rules.forEach((rule) => {
      const cell = cellAtColumn(row, rule.col)
      const message = checkRule(cell ? cellText(cell) : '', rule)
      if (!message) return
      issues.push({ row: index - headerCount, col: rule.col, message })
    })
  })
  return issues
}

/** 校验光标所在（或指定）的表格，返回出错的格子。 */
export function validateTable(editor: Editor, rules: TableValidationRule[]): TableValidationIssue[] {
  const found = findTable(editor)
  if (!found || !rules.length) return []
  const rows = tableRows(found.table)
  return validateRows(rows, rules, headerRowCount(rows))
}

/** 读取当前表格登记的校验规则。 */
export function tableValidationRules(editor: Editor): TableValidationRule[] {
  const found = findTable(editor)
  if (!found) return []
  const state = tableEnhanceKey.getState(editor.state)
  return state?.rules[found.pos] ?? []
}

/** 登记校验规则，视图层据此给错误格子打标记。 */
export function setTableValidationRules(editor: Editor, rules: TableValidationRule[]): boolean {
  const found = findTable(editor)
  if (!found) return false
  const tr = editor.state.tr.setMeta(tableEnhanceKey, {
    type: 'rules',
    pos: found.pos,
    rules: rules.slice(),
  })
  editor.view.dispatch(tr)
  return true
}

/** 清掉当前表格的校验规则。 */
export function clearTableValidation(editor: Editor): boolean {
  return setTableValidationRules(editor, [])
}
