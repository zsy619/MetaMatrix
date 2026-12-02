/**
 * 表格校验规则的「编辑态」纯逻辑。
 *
 * 校验内核在 `rteTableValidate.ts`（必填 / 范围 / 正则），
 * 视图层已经会给不合法的格子打红边（`extensions/rteTableEnhance.ts`）。
 * 缺的是「规则怎么配」这一层——本文件把 UI 表单与内核规则互相翻译，
 * 组件层只负责画表单，不碰规则语义。
 *
 * 约定：
 *  - 一列最多一条同类规则（必填 / 范围 / 正则各一条），重复的以新的一条为准；
 *  - 规则是**视图态**（存在插件 state 里），不写文档；
 *  - 规则的 key = `列号:类型`，删除时按 key 精确删，不用数组下标。
 */

import type { Node as PmNode } from '@tiptap/pm/model'
import { cellText, columnCount, headerRowCount, rowCells, tableRows } from './rteTableCore'
import type { TableValidationKind, TableValidationRule } from './rteTableValidate'

export interface TableRuleDraft {
  /** 规则 key：`列号:类型`。 */
  key: string
  /** 视觉列号（0 基）。 */
  col: number
  kind: TableValidationKind
  min: string
  max: string
  pattern: string
  message: string
}

export const VALIDATION_KIND_LABEL: Record<TableValidationKind, string> = {
  required: '必填',
  range: '取值范围',
  pattern: '格式',
}

export const VALIDATION_KIND_ORDER: TableValidationKind[] = ['required', 'range', 'pattern']

/** 规则唯一 key。 */
export function validationRuleKey(col: number, kind: TableValidationKind): string {
  return `${col}:${kind}`
}

/** 取表格的列标题；有表头就用表头文字，没有就退回「第 N 列」。 */
export function tableColumnHeaders(table: PmNode): string[] {
  const rows = tableRows(table)
  const headerCount = headerRowCount(rows)
  const count = columnCount(rows)
  const labels: string[] = []
  for (let col = 0; col < count; col += 1) labels.push(`第 ${col + 1} 列`)
  if (!headerCount) return labels
  const head = rows[0]!
  const cells = rowCells(head)
  let col = 0
  cells.forEach((cell) => {
    const text = cellText(cell).trim()
    if (text && col < labels.length) labels[col] = text
    col += 1
  })
  return labels
}

/** 列标签（带列号兜底，列标题重复时也不会认不出是哪一列）。 */
export function columnLabel(headers: string[], col: number): string {
  const name = headers[col]
  if (!name) return `第 ${col + 1} 列`
  if (/^第 \d+ 列$/.test(name)) return name
  return `${name}（第 ${col + 1} 列）`
}

/** 内核规则 → 表单草稿。 */
export function draftFromRule(rule: TableValidationRule): TableRuleDraft {
  return {
    key: validationRuleKey(rule.col, rule.kind),
    col: rule.col,
    kind: rule.kind,
    min: rule.min == null ? '' : String(rule.min),
    max: rule.max == null ? '' : String(rule.max),
    pattern: rule.pattern ?? '',
    message: rule.message ?? '',
  }
}

/** 新建一条空白草稿（默认必填）。 */
export function emptyDraft(col: number): TableRuleDraft {
  return {
    key: validationRuleKey(col, 'required'),
    col,
    kind: 'required',
    min: '',
    max: '',
    pattern: '',
    message: '',
  }
}

/** 草稿是否填完整（范围要有上下界之一，正则要能编译）。 */
export function draftError(draft: TableRuleDraft): string | null {
  if (draft.kind === 'range') {
    if (draft.min.trim() === '' && draft.max.trim() === '') return '范围规则要填下限或上限'
    const min = Number(draft.min)
    const max = Number(draft.max)
    if (draft.min.trim() !== '' && !Number.isFinite(min)) return '下限不是数字'
    if (draft.max.trim() !== '' && !Number.isFinite(max)) return '上限不是数字'
    if (draft.min.trim() !== '' && draft.max.trim() !== '' && min > max) return '下限不能大于上限'
    return null
  }
  if (draft.kind === 'pattern') {
    const pattern = draft.pattern.trim()
    if (!pattern) return '格式规则要填正则'
    try {
      // eslint-disable-next-line no-new
      new RegExp(pattern)
    } catch {
      return '正则表达式不合法'
    }
    return null
  }
  return null
}

/** 表单草稿 → 内核规则；草稿不合法时返回 null。 */
export function ruleFromDraft(draft: TableRuleDraft): TableValidationRule | null {
  if (draftError(draft)) return null
  const rule: TableValidationRule = { col: draft.col, kind: draft.kind }
  if (draft.kind === 'range') {
    if (draft.min.trim() !== '') rule.min = Number(draft.min)
    if (draft.max.trim() !== '') rule.max = Number(draft.max)
  }
  if (draft.kind === 'pattern') rule.pattern = draft.pattern.trim()
  const message = draft.message.trim()
  if (message) rule.message = message
  return rule
}

/** 批量草稿 → 内核规则（跳过填错的）。 */
export function rulesFromDrafts(drafts: TableRuleDraft[]): TableValidationRule[] {
  const out: TableValidationRule[] = []
  drafts.forEach((draft) => {
    const rule = ruleFromDraft(draft)
    if (rule) out.push(rule)
  })
  return out
}

/** 内核规则 → 草稿列表（按列号、类型排序，界面顺序稳定）。 */
export function draftsFromRules(rules: TableValidationRule[]): TableRuleDraft[] {
  return rules
    .slice()
    .sort(
      (a, b) =>
        a.col - b.col ||
        VALIDATION_KIND_ORDER.indexOf(a.kind) - VALIDATION_KIND_ORDER.indexOf(b.kind),
    )
    .map(draftFromRule)
}

/** 规则的一句话描述。 */
export function describeValidationRule(rule: TableValidationRule, headers: string[]): string {
  const where = columnLabel(headers, rule.col)
  if (rule.kind === 'required') return `${where} · 必填`
  if (rule.kind === 'range') {
    const min = rule.min ?? '不限'
    const max = rule.max ?? '不限'
    return `${where} · 取值 ${min} ~ ${max}`
  }
  return `${where} · 匹配 ${rule.pattern ?? ''}`
}

/** 同一列同一类型只保留一条：新的覆盖旧的。 */
export function upsertRule(
  rules: TableValidationRule[],
  rule: TableValidationRule,
): TableValidationRule[] {
  const rest = rules.filter((item) => !(item.col === rule.col && item.kind === rule.kind))
  return [...rest, rule]
}

/** 按 key 删除一条规则。 */
export function removeRuleByKey(rules: TableValidationRule[], key: string): TableValidationRule[] {
  const [colText, kind] = key.split(':')
  const col = Number(colText)
  if (!Number.isFinite(col) || !kind) return rules
  return rules.filter((item) => !(item.col === col && item.kind === kind))
}
