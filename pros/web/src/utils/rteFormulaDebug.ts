/**
 * 公式调试：把「这个格子为什么算成这样」摊开给人看。
 *
 * 现状：公式出错只给一个错误码（已补人话），但看不出
 * 「引用了哪些格子」「这些格子里现在是什么值」「是不是循环引用」。
 * 这里做一份只读调试报告：依赖列表 + 每个依赖的当前值 + 循环路径。
 */
import {
  evaluateFormula,
  formatCellAddress,
  isFormulaCell,
  parseCellAddress,
  type FormulaEvalScope,
  type FormulaNamedRanges,
} from './rteTableFormula'
import { explainFormulaError } from './rteFormulaErrorText'

export interface FormulaDebugCell {
  /** 单元格地址，如 B3。 */
  address: string
  /** 单元格原始内容（公式原文或文本）。 */
  raw: string
  /** 求值结果文本；不是公式时就是原值。 */
  value: string
  /** 该格自身是否报错。 */
  error: string | null
}

export interface FormulaDebugRef {
  /** 引用写法，如 B3 / B3:C5 / ABOVE。 */
  ref: string
  /** 引用到的单元格。 */
  cells: FormulaDebugCell[]
}

export interface FormulaDebugReport {
  /** 公式整体是否算得出来。 */
  ok: boolean
  /** 结果文本。 */
  result: string | null
  /** 错误码。 */
  error: string | null
  /** 错误的人话说明。 */
  errorText: string | null
  /** 依赖列表。 */
  refs: FormulaDebugRef[]
  /** 循环引用路径（单元格地址链）；没有循环时为 null。 */
  cycle: string[] | null
}

const MAX_CELLS_PER_REF = 12

function cellRaw(grid: readonly (readonly string[])[], row: number, col: number): string {
  const rowData = grid[row]
  if (!rowData) return ''
  return rowData[col] ?? ''
}

function expandRef(
  ref: string,
  row: number,
  col: number,
): Array<{ address: string; row: number; col: number }> {
  const upper = ref.toUpperCase()
  if (upper === 'ABOVE' || upper === 'LEFT') {
    const out: Array<{ address: string; row: number; col: number }> = []
    if (upper === 'ABOVE') {
      for (let r = 0; r < row; r += 1) out.push({ address: formatCellAddress({ col: col + 1, row: r + 1 }), row: r, col })
    } else {
      for (let c = 0; c < col; c += 1) out.push({ address: formatCellAddress({ col: c + 1, row: row + 1 }), row, col: c })
    }
    return out
  }
  if (upper.includes(':')) {
    const [fromText, toText] = upper.split(':')
    const from = parseCellAddress(fromText)
    const to = parseCellAddress(toText)
    if (!from || !to) return []
    const out: Array<{ address: string; row: number; col: number }> = []
    for (let r = Math.min(from.row, to.row) - 1; r <= Math.max(from.row, to.row) - 1; r += 1) {
      for (let c = Math.min(from.col, to.col) - 1; c <= Math.max(from.col, to.col) - 1; c += 1) {
        out.push({ address: formatCellAddress({ col: c + 1, row: r + 1 }), row: r, col: c })
      }
    }
    return out
  }
  const addr = parseCellAddress(upper)
  if (!addr) return []
  return [{ address: formatCellAddress(addr), row: addr.row - 1, col: addr.col - 1 }]
}

/** 引用列表（单元格 / 区域 / ABOVE / LEFT）。 */
export function formulaDebugRefs(formula: string): string[] {
  const body = String(formula ?? '').trim().replace(/^=/, '')
  const found = body.match(/\$?[A-Za-z]{1,3}\$?[1-9][0-9]*(?::\$?[A-Za-z]{1,3}\$?[1-9][0-9]*)?/g) || []
  const out: string[] = []
  const seen = new Set<string>()
  for (const token of found) {
    const key = token.replace(/\$/g, '').toUpperCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  for (const kind of ['ABOVE', 'LEFT']) {
    if (new RegExp(`\\b${kind}\\b`, 'i').test(body) && !seen.has(kind)) {
      seen.add(kind)
      out.push(kind)
    }
  }
  return out
}

/** 找循环引用路径：从当前格出发跟着引用走，回到自己就是循环。 */
export function findFormulaCycle(
  grid: readonly (readonly string[])[],
  row: number,
  col: number,
  maxDepth = 12,
): string[] | null {
  const startKey = `${row}:${col}`
  const path: Array<{ key: string; address: string }> = []
  const onPath = new Set<string>()

  const walk = (r: number, c: number, depth: number): string[] | null => {
    if (depth > maxDepth) return null
    const key = `${r}:${c}`
    if (onPath.has(key)) {
      const index = path.findIndex((item) => item.key === key)
      return [...path.slice(index).map((item) => item.address), formatCellAddress({ col: c + 1, row: r + 1 })]
    }
    const raw = cellRaw(grid, r, c)
    if (!isFormulaCell(raw)) return null
    onPath.add(key)
    path.push({ key, address: formatCellAddress({ col: c + 1, row: r + 1 }) })
    for (const ref of formulaDebugRefs(raw)) {
      for (const cell of expandRef(ref, r, c)) {
        if (cell.row === row && cell.col === col) {
          // 直接自引用
          return [...path.map((item) => item.address), cell.address]
        }
        const found = walk(cell.row, cell.col, depth + 1)
        if (found) return found
      }
    }
    path.pop()
    onPath.delete(key)
    return null
  }

  if (startKey === `${row}:${col}` && !isFormulaCell(cellRaw(grid, row, col))) return null
  return walk(row, col, 0)
}

/**
 * 生成公式调试报告。
 * 只读：不改文档、不触发重算。
 */
export function debugFormula(
  formula: string,
  grid: readonly (readonly string[])[],
  row = 0,
  col = 0,
  names?: FormulaNamedRanges,
  scope?: FormulaEvalScope,
): FormulaDebugReport {
  const evaluated = evaluateFormula(formula, grid, row, col, names, scope)
  const refs: FormulaDebugRef[] = formulaDebugRefs(formula).map((ref) => ({
    ref,
    cells: expandRef(ref, row, col)
      .slice(0, MAX_CELLS_PER_REF)
      .map((cell) => {
        const raw = cellRaw(grid, cell.row, cell.col)
        const nested = isFormulaCell(raw)
          ? evaluateFormula(raw, grid, cell.row, cell.col, names, scope)
          : null
        return {
          address: cell.address,
          raw,
          value: nested ? (nested.ok ? nested.value ?? '' : nested.error ?? '') : raw,
          error: nested ? nested.error : null,
        }
      }),
  }))
  const cycle = findFormulaCycle(grid, row, col)
  const error = evaluated.error ?? null
  return {
    ok: evaluated.ok,
    result: evaluated.ok ? evaluated.value : null,
    error,
    errorText: error ? explainFormulaError(error)?.title ?? null : null,
    refs,
    cycle,
  }
}
