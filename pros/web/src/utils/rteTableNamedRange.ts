/**
 * 表格命名区域。
 *
 * 给「列」或「一块区域」起个名字（A1 区域叫「销售额」），
 * 公式里就能写 =SUM(销售额) 而不是 =SUM(B12:B99)。
 * 这里只做名字与区域的解析，公式求值仍走既有的公式引擎。
 */

export interface TableNamedRange {
  name: string
  /** 文档内第几张表（0 基）。命名区域挂在表节点上时固定为 0。 */
  table?: number
  /** 起始格，如 'B2' */
  from: string
  /** 结束格，如 'B9' */
  to: string
}

const NAME_PATTERN = /^[A-Za-z一-龥][A-Za-z0-9一-龥_]*$/
/** 形如 A1 / AB12 的写法会让公式里的名字和单元格地址分不清，直接禁掉。 */
const ADDRESS_LIKE_PATTERN = /^[A-Za-z]{1,3}[1-9][0-9]*$/

export function isValidRangeName(name: string): boolean {
  const value = (name || '').trim()
  if (!NAME_PATTERN.test(value)) return false
  if (ADDRESS_LIKE_PATTERN.test(value)) return false
  return true
}

export function normalizeRangeName(name: string): string {
  return (name || '').trim()
}

/** 列字母转列号：A → 0，AA → 26。 */
export function columnNameToIndex(name: string): number {
  const letters = (name || '').toUpperCase()
  let index = 0
  for (const char of letters) {
    const code = char.charCodeAt(0)
    if (code < 65 || code > 90) return -1
    index = index * 26 + (code - 64)
  }
  return index - 1
}

/** 列号转列字母：0 → A，26 → AA。 */
export function indexToColumnName(index: number): string {
  if (index < 0) return ''
  let rest = index + 1
  let name = ''
  while (rest > 0) {
    const rem = (rest - 1) % 26
    name = String.fromCharCode(65 + rem) + name
    rest = Math.floor((rest - 1) / 26)
  }
  return name
}

/** 解析 'B2' 这类格号。 */
export function parseCellRef(ref: string): { col: number; row: number } | null {
  const matched = /^([A-Za-z]+)(\d+)$/.exec((ref || '').trim())
  if (!matched) return null
  const col = columnNameToIndex(matched[1]!)
  const row = Number(matched[2])
  if (col < 0 || !Number.isFinite(row) || row < 1) return null
  return { col, row: row - 1 }
}

export function formatCellRef(col: number, row: number): string {
  return `${indexToColumnName(col)}${row + 1}`
}

/** 登记一个命名区域；同名覆盖。 */
export function defineNamedRange(ranges: TableNamedRange[], range: TableNamedRange): TableNamedRange[] {
  const name = normalizeRangeName(range.name)
  if (!isValidRangeName(name)) return ranges
  const next = ranges.filter((item) => item.name !== name)
  next.push({ ...range, name })
  return next
}

export function removeNamedRange(ranges: TableNamedRange[], name: string): TableNamedRange[] {
  const key = normalizeRangeName(name)
  return ranges.filter((item) => item.name !== key)
}

export function resolveNamedRange(ranges: TableNamedRange[], name: string): TableNamedRange | null {
  const key = normalizeRangeName(name)
  return ranges.find((item) => item.name === key) ?? null
}

/** 命名区域覆盖的格子集合（展开成坐标列表）。 */
export function namedRangeCells(range: TableNamedRange): Array<{ col: number; row: number }> {
  const from = parseCellRef(range.from)
  const to = parseCellRef(range.to)
  if (!from || !to) return []
  const cells: Array<{ col: number; row: number }> = []
  const minCol = Math.min(from.col, to.col)
  const maxCol = Math.max(from.col, to.col)
  const minRow = Math.min(from.row, to.row)
  const maxRow = Math.max(from.row, to.row)
  for (let row = minRow; row <= maxRow; row += 1) {
    for (let col = minCol; col <= maxCol; col += 1) cells.push({ col, row })
  }
  return cells
}

/**
 * 命名区域 → 公式引擎要的区域（1 基，含首尾）。
 *
 * 公式引擎的地址是 1 基的，而 `parseCellRef` 出来的是 0 基行号，
 * 这里统一转一次，避免两套坐标混着写。
 */
export function namedRangeToAddress(
  range: TableNamedRange,
): { from: { col: number; row: number }; to: { col: number; row: number } } | null {
  const from = parseCellRef(range.from)
  const to = parseCellRef(range.to)
  if (!from || !to) return null
  return {
    from: { col: from.col + 1, row: from.row + 1 },
    to: { col: to.col + 1, row: to.row + 1 },
  }
}

/** 命名区域列表 → 公式引擎的名字表。区域写坏的名字直接跳过。 */
export function buildNameMap(
  ranges: TableNamedRange[] | undefined,
): Map<
  string,
  { from: { col: number; row: number }; to: { col: number; row: number }; table?: number }
> {
  const map = new Map<
    string,
    { from: { col: number; row: number }; to: { col: number; row: number }; table?: number }
  >()
  ;(ranges ?? []).forEach((range) => {
    const name = normalizeRangeName(range.name)
    if (!name || !isValidRangeName(name)) return
    const addr = namedRangeToAddress(range)
    if (!addr) return
    // 显式指定所属表的命名区域要带上 table，求值时才知道该按哪张表的网格解释地址。
    map.set(name, range.table != null ? { ...addr, table: range.table } : addr)
  })
  return map
}

/**
 * 规范化命名区域列表。
 *
 * - 名字写错 / 区域写坏的条目直接丢掉（不半吊子保存）；
 * - 同名只保留最后一条；
 * - 区域的两端自动按大小排序（`B9:B2` 归一成 `B2:B9`）。
 */
export function normalizeNamedRanges(ranges: TableNamedRange[] | undefined): TableNamedRange[] {
  const out: TableNamedRange[] = []
  const seen = new Set<string>()
  ;(ranges ?? []).forEach((range) => {
    const name = normalizeRangeName(range.name)
    if (!isValidRangeName(name)) return
    const from = parseCellRef(range.from)
    const to = parseCellRef(range.to)
    if (!from || !to) return
    const minCol = Math.min(from.col, to.col)
    const maxCol = Math.max(from.col, to.col)
    const minRow = Math.min(from.row, to.row)
    const maxRow = Math.max(from.row, to.row)
    const normalized: TableNamedRange = {
      name,
      from: formatCellRef(minCol, minRow),
      to: formatCellRef(maxCol, maxRow),
    }
    if (range.table != null) normalized.table = range.table
    if (seen.has(name)) {
      // 同名覆盖：把旧的那条换掉。
      const index = out.findIndex((item) => item.name === name)
      if (index >= 0) out[index] = normalized
      return
    }
    seen.add(name)
    out.push(normalized)
  })
  return out
}

/** 命名区域存进表节点属性时的序列化。 */
export function stringifyNamedRanges(ranges: TableNamedRange[] | undefined): string {
  return JSON.stringify(normalizeNamedRanges(ranges))
}

/** 从表节点属性解析命名区域；解析失败返回空数组。 */
export function parseNamedRanges(raw: string | null | undefined): TableNamedRange[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return normalizeNamedRanges(parsed as TableNamedRange[])
  } catch {
    return []
  }
}

/** 表节点上承载命名区域的属性名。 */
export const NAMED_RANGES_ATTR = 'namedRanges'

/** 读表节点上的命名区域。 */
export function tableNamedRanges(table: unknown): TableNamedRange[] {
  const attrs = (table as { attrs?: Record<string, unknown> } | null)?.attrs
  if (!attrs) return []
  return normalizeNamedRanges(attrs[NAMED_RANGES_ATTR] as TableNamedRange[] | undefined)
}

/** 规范化后写回属性的值（空列表写 null，属性不落 HTML）。 */
export function withNamedRanges(ranges: TableNamedRange[] | undefined): TableNamedRange[] | null {
  const list = normalizeNamedRanges(ranges)
  return list.length ? list : null
}

/** 命名区域 → 公式引擎的名字表。 */
export function tableNameMap(table: unknown) {
  return buildNameMap(tableNamedRanges(table))
}

/** 命名区域的表单草稿。 */
export interface NamedRangeDraft {
  name: string
  /** 起始格，如 'B2' */
  from: string
  /** 结束格，如 'B9' */
  to: string
}

/** 命名区域表单 → 内核对象；不合法时返回 null。 */
export function draftToRange(draft: NamedRangeDraft): TableNamedRange | null {
  const name = normalizeRangeName(draft.name)
  if (!isValidRangeName(name)) return null
  const from = parseCellRef(draft.from)
  const to = parseCellRef(draft.to)
  if (!from || !to) return null
  return {
    name,
    from: formatCellRef(Math.min(from.col, to.col), Math.min(from.row, to.row)),
    to: formatCellRef(Math.max(from.col, to.col), Math.max(from.row, to.row)),
  }
}

/** 命名区域表单的校验提示；null 表示没问题。 */
export function draftError(draft: NamedRangeDraft): string | null {
  const name = normalizeRangeName(draft.name)
  if (!name) return '给区域起个名字'
  if (ADDRESS_LIKE_PATTERN.test(name)) return '名字不能长得像单元格地址（A1 / AB12）'
  if (!NAME_PATTERN.test(name)) return '名字只能用文字、数字、下划线，且以文字或下划线开头'
  const from = parseCellRef(draft.from)
  const to = parseCellRef(draft.to)
  if (!from) return '起始格格式不对（例：B2）'
  if (!to) return '结束格格式不对（例：B9）'
  return null
}

/** 单个格子 → 区域草稿（起止都是这一格）。 */
export function draftForCell(colIndex: number, rowIndex: number): NamedRangeDraft {
  const ref = formatCellRef(colIndex, rowIndex)
  return { name: '', from: ref, to: ref }
}

/** 命名区域的一句话描述。 */
export function describeNamedRange(range: TableNamedRange): string {
  return `${range.name} · ${range.from}:${range.to}`
}
