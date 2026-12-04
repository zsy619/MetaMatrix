/**
 * 表格筛选运算符（纯逻辑，不依赖 DOM）。
 *
 * 之前筛选只有「包含」：能挡关键字，但挡不住「大于 50」「属于 A、B」「日期区间」。
 * 这一层把三件事定死——运算符语义、取值解析、匹配判定；
 * 面板（组件）只负责收集输入，匹配内核（rteTableFilter）只负责跑规则。
 *
 * 匹配口径：
 * - 两边都能解析成数字 → 按数值比（忽略千分位、货币符号、全角数字）；
 * - 两边都能解析成日期 → 按日期比（闭区间）；
 * - 其余 → 按字符串比（localeCompare 'zh'）。
 *
 * 解析不出来时不抛错也不静默放行：退化成字符串比较；
 * 值缺失（未填写）时判定为不命中，面板据此提示「未填写」。
 */

/** 筛选运算符。 */
export type FilterOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'notContains'
  | 'in'
  | 'notIn'
  | 'empty'
  | 'notEmpty'
  | 'between'

/** 面板上的运算符顺序。 */
export const FILTER_OP_LIST: FilterOp[] = [
  'eq',
  'neq',
  'contains',
  'notContains',
  'in',
  'notIn',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'empty',
  'notEmpty',
]

/** 运算符的中文名。 */
export const FILTER_OP_LABELS: Record<FilterOp, string> = {
  eq: '等于',
  neq: '不等于',
  gt: '大于',
  gte: '大于等于',
  lt: '小于',
  lte: '小于等于',
  contains: '包含',
  notContains: '不包含',
  in: '属于',
  notIn: '不属于',
  empty: '为空',
  notEmpty: '不为空',
  between: '区间',
}

/** 运算符的符号（用于描述与提示）。 */
export const FILTER_OP_SYMBOLS: Record<FilterOp, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  contains: '包含',
  notContains: '不包含',
  in: '∈',
  notIn: '∉',
  empty: '空',
  notEmpty: '非空',
  between: '↔',
}

/** 列的数据类型（决定面板用哪种输入框，也决定描述文案）。 */
export type FilterColumnType = 'number' | 'date' | 'text'

const COLUMN_TYPE_WORDS: Record<FilterColumnType, string> = {
  number: '数值',
  date: '日期',
  text: '文本',
}

/** 解析后的筛选值。 */
export type FilterValue =
  | { kind: 'none' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number }
  | { kind: 'set'; values: string[] }
  | { kind: 'range'; from: string; to: string }

/** 筛选视角下的一行：只有「这一列上的文本」这一件事是必须的。 */
export interface FilterRow {
  text: string
}

/** 不需要输入值的运算符。 */
export function filterOpNeedsValue(op: FilterOp): boolean {
  return op !== 'empty' && op !== 'notEmpty'
}

/** 运算符的输入框类型提示。 */
export function filterOpValueKind(op: FilterOp): 'single' | 'set' | 'range' | 'none' {
  if (op === 'empty' || op === 'notEmpty') return 'none'
  if (op === 'in' || op === 'notIn') return 'set'
  if (op === 'between') return 'range'
  return 'single'
}

/** 全角数字 / 标点转半角。 */
function toHalfWidth(text: string): string {
  return text
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/，/g, ',')
    .replace(/[－—–]/g, '-')
}

/** 去掉货币符号、千分位与空白，得到可比较的数字文本。 */
export function normalizeNumberText(text: string): string {
  return toHalfWidth(String(text ?? '').trim())
    .replace(/[¥￥$€£]/g, '')
    .replace(/[,，\s]/g, '')
    .replace(/%$/, '')
}

/** 解析数值；不是数字返回 null（百分比按显示值取整，不做除法）。 */
export function parseFilterNumber(text: string): number | null {
  const body = normalizeNumberText(text)
  if (!body) return null
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(body)) return null
  const value = Number(body)
  return Number.isFinite(value) ? value : null
}

/**
 * 解析日期，返回 UTC 时间戳；不是日期返回 null。
 *
 * 支持 2026-12-04 / 2026/12/4 / 2026.12.04 / 2026年12月4日，
 * 以及带时分秒的 2026-12-04 09:30。
 */
export function parseFilterDate(text: string): number | null {
  const raw = toHalfWidth(String(text ?? '').trim())
  if (!raw) return null
  const numeric = raw.match(
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  )
  if (numeric) {
    return buildTimestamp(
      Number(numeric[1]),
      Number(numeric[2]),
      Number(numeric[3]),
      Number(numeric[4] ?? 0),
      Number(numeric[5] ?? 0),
      Number(numeric[6] ?? 0),
    )
  }
  const chinese = raw.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/)
  if (chinese) {
    return buildTimestamp(
      Number(chinese[1]),
      Number(chinese[2]),
      Number(chinese[3]),
      0,
      0,
      0,
    )
  }
  return null
}

function buildTimestamp(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const stamp = Date.UTC(year, month - 1, day, hour, minute, second)
  if (!Number.isFinite(stamp)) return null
  const date = new Date(stamp)
  // 月份越界（2 月 31 日）会被 Date 自动进位，这里判回来。
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null
  return stamp
}

/** 集合运算符的值分隔符：中英文逗号、顿号、分号。 */
function splitSet(raw: string): string[] {
  return String(raw ?? '')
    .split(/[,，、;；]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/**
 * 解析运算符的取值。
 *
 * @param op 运算符
 * @param raw 主值文本
 * @param raw2 区间的结束值（只有 between 用）
 */
export function parseFilterValue(op: FilterOp, raw: string, raw2?: string): FilterValue {
  if (op === 'empty' || op === 'notEmpty') return { kind: 'none' }
  if (op === 'in' || op === 'notIn') return { kind: 'set', values: splitSet(raw) }
  if (op === 'between') {
    return { kind: 'range', from: String(raw ?? '').trim(), to: String(raw2 ?? '').trim() }
  }
  const text = String(raw ?? '').trim()
  if (!text) return { kind: 'text', text: '' }
  // 包含 / 不包含本质是文本匹配，不按数字解释（否则「50」会变成精确数值）。
  if (op === 'contains' || op === 'notContains') return { kind: 'text', text }
  const number = parseFilterNumber(text)
  if (number !== null) return { kind: 'number', value: number }
  return { kind: 'text', text }
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  if (Number.isInteger(value)) return String(value)
  return String(Math.round(value * 10000) / 10000)
}

function valueText(value: FilterValue): string {
  if (value.kind === 'text') return value.text
  if (value.kind === 'number') return formatNumber(value.value)
  if (value.kind === 'set') return value.values.join('、')
  if (value.kind === 'range') return `${value.from} ~ ${value.to}`
  return ''
}

function compareEqual(cell: string, value: FilterValue): boolean {
  if (value.kind === 'none') return false
  if (value.kind === 'number') {
    const left = parseFilterNumber(cell)
    return left !== null && left === value.value
  }
  if (value.kind === 'text') {
    if (!value.text) return false
    return cell.toLowerCase() === value.text.toLowerCase()
  }
  if (value.kind === 'set') {
    return value.values.some((item) => item.toLowerCase() === cell.toLowerCase())
  }
  return false
}

function compareOrdered(
  op: 'gt' | 'gte' | 'lt' | 'lte',
  cell: string,
  value: FilterValue,
): boolean {
  if (value.kind === 'none') return false
  // 值没填 = 条件不成立（面板会提示「未填写」），不能让整列都命中。
  if (value.kind === 'text' && !value.text) return false
  if (value.kind === 'number') {
    const left = parseFilterNumber(cell)
    if (left !== null) {
      if (op === 'gt') return left > value.value
      if (op === 'gte') return left >= value.value
      if (op === 'lt') return left < value.value
      return left <= value.value
    }
  }
  // 解析不出数字（或值本来就不是数字）→ 退化成字符串比较，结果可解释。
  const left = cell.toLowerCase()
  const right = valueText(value).toLowerCase()
  const order = left.localeCompare(right, 'zh')
  if (op === 'gt') return order > 0
  if (op === 'gte') return order >= 0
  if (op === 'lt') return order < 0
  return order <= 0
}

function compareContains(cell: string, value: FilterValue): boolean {
  if (value.kind === 'none') return false
  if (value.kind === 'set') {
    return value.values.some((item) => cell.toLowerCase().includes(item.toLowerCase()))
  }
  const needle = valueText(value)
  if (!needle) return false
  return cell.toLowerCase().includes(needle.toLowerCase())
}

function compareIn(cell: string, value: FilterValue): boolean {
  if (value.kind !== 'set' || !value.values.length) return false
  const left = cell.trim()
  const leftNumber = parseFilterNumber(left)
  return value.values.some((item) => {
    if (item.toLowerCase() === left.toLowerCase()) return true
    if (leftNumber === null) return false
    const right = parseFilterNumber(item)
    return right !== null && right === leftNumber
  })
}

function compareBetween(cell: string, value: FilterValue): boolean {
  if (value.kind !== 'range') return false
  const from = value.from
  const to = value.to
  if (!from && !to) return false

  // 数值区间。
  const fromNumber = parseFilterNumber(from)
  const toNumber = parseFilterNumber(to)
  const cellNumber = parseFilterNumber(cell)
  if (cellNumber !== null && (fromNumber !== null || toNumber !== null)) {
    if (fromNumber !== null && cellNumber < fromNumber) return false
    if (toNumber !== null && cellNumber > toNumber) return false
    return true
  }

  // 日期区间（闭区间）。
  const fromDate = parseFilterDate(from)
  const toDate = parseFilterDate(to)
  const cellDate = parseFilterDate(cell)
  if (cellDate !== null && (fromDate !== null || toDate !== null)) {
    if (fromDate !== null && cellDate < fromDate) return false
    if (toDate !== null && cellDate > toDate) return false
    return true
  }

  // 兜底：字符串闭区间比较。
  const left = cell.toLowerCase()
  if (from && left.localeCompare(from.toLowerCase(), 'zh') < 0) return false
  if (to && left.localeCompare(to.toLowerCase(), 'zh') > 0) return false
  return true
}

/**
 * 单个单元格是否命中筛选条件。
 *
 * @param op 运算符
 * @param cellText 单元格文本
 * @param value 解析后的取值
 */
export function matchCell(op: FilterOp, cellText: string, value: FilterValue): boolean {
  const cell = String(cellText ?? '').trim()
  switch (op) {
    case 'empty':
      return cell === ''
    case 'notEmpty':
      return cell !== ''
    case 'eq':
      return compareEqual(cell, value)
    case 'neq':
      return !compareEqual(cell, value)
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return compareOrdered(op, cell, value)
    case 'contains':
      return compareContains(cell, value)
    case 'notContains':
      return !compareContains(cell, value)
    case 'in':
      return compareIn(cell, value)
    case 'notIn':
      return !compareIn(cell, value)
    case 'between':
      return compareBetween(cell, value)
    default:
      return false
  }
}

/**
 * 按条件过滤行（保持原顺序）。
 *
 * 行只要提供筛选列上的文本即可：{ text: '...' }。
 */
export function filterRows<T extends FilterRow>(
  rows: readonly T[],
  op: FilterOp,
  value: FilterValue,
): T[] {
  return rows.filter((row) => matchCell(op, row.text, value))
}

/**
 * 面板上展示的中文描述。
 *
 * @param op 运算符
 * @param value 解析后的取值
 * @param columnType 列类型；给了就把类型词带上（如「数值 > 50」）
 */
export function describeFilter(
  op: FilterOp,
  value: FilterValue,
  columnType?: FilterColumnType,
): string {
  const prefix = columnType ? `${COLUMN_TYPE_WORDS[columnType]} ` : ''
  const label = FILTER_OP_LABELS[op]
  if (op === 'empty') return '为空'
  if (op === 'notEmpty') return '不为空'
  if (value.kind === 'none') return `${label}（未填写）`
  if (value.kind === 'text' && !value.text) return `${label}（未填写）`

  switch (op) {
    case 'eq':
    case 'neq':
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return `${prefix}${FILTER_OP_SYMBOLS[op]} ${valueText(value)}`
    case 'contains':
      return `${prefix}包含「${valueText(value)}」`
    case 'notContains':
      return `${prefix}不包含「${valueText(value)}」`
    case 'in':
      return value.kind === 'set' && value.values.length
        ? `${prefix}属于 ${value.values.join('、')}`
        : `${label}（未填写）`
    case 'notIn':
      return value.kind === 'set' && value.values.length
        ? `${prefix}不属于 ${value.values.join('、')}`
        : `${label}（未填写）`
    case 'between':
      if (value.kind !== 'range' || (!value.from && !value.to)) return `${label}（未填写）`
      return `${prefix}在 ${value.from || '不限'} ~ ${value.to || '不限'} 之间`
    default:
      return label
  }
}

/**
 * 推断列的数据类型：全部非空样本都能解析成数字 → 数值；
 * 都能解析成日期 → 日期；否则是文本。
 */
export function inferColumnType(samples: readonly string[]): FilterColumnType {
  const values = (samples || [])
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0)
  if (!values.length) return 'text'
  if (values.every((item) => parseFilterNumber(item) !== null)) return 'number'
  if (values.every((item) => parseFilterDate(item) !== null)) return 'date'
  return 'text'
}
