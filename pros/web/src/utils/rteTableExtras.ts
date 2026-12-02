import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { parseCellNumber } from './rteTableFormula'
import { cellDisplayText, tableTextGrid, TABLE_STRUCTURE } from './rteTableFormulaOps'

/** 整表替换后把光标留在表内，后面的排序和合计还能找到这张表。 */
function stayInTable(tr: Transaction, tablePos: number): Transaction {
  const node = tr.doc.nodeAt(tablePos)
  if (!node || node.type.name !== 'table') return tr
  const target = Math.min(tablePos + 3, tablePos + node.nodeSize - 1)
  try {
    return tr.setSelection(TextSelection.near(tr.doc.resolve(target)))
  } catch {
    return tr
  }
}

/** 行被挪走以后，公式里的行号跟着新位置走。 */
export function remapFormulaRows(formula: string, rowMap: Map<number, number>): string {
  if (!formula.startsWith('=')) return formula
  return formula.replace(/(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)\b/g, (all, colLock: string, col: string, rowLock: string, row: string) => {
    const next = rowMap.get(Number(row))
    return next ? `${colLock}${col}${rowLock}${next}` : all
  })
}

function remapNode(node: PmNode, rowMap: Map<number, number>, schema: Editor['schema']): PmNode {
  if (node.isText && node.text?.startsWith('=')) {
    const next = remapFormulaRows(node.text, rowMap)
    return next === node.text ? node : schema.text(next, node.marks)
  }
  if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
    const formula = typeof node.attrs.formula === 'string' ? node.attrs.formula : ''
    const nextFormula = formula.startsWith('=') ? remapFormulaRows(formula, rowMap) : formula
    let changed = nextFormula !== formula
    const kids: PmNode[] = []
    node.forEach((child) => {
      const mapped = remapNode(child, rowMap, schema)
      if (mapped !== child) changed = true
      kids.push(mapped)
    })
    if (!changed) return node
    const attrs = nextFormula !== formula ? { ...node.attrs, formula: nextFormula } : node.attrs
    return node.type.create(attrs, Fragment.from(kids))
  }
  if (!node.childCount) return node
  let changed = false
  const kids: PmNode[] = []
  node.forEach((child) => {
    const mapped = remapNode(child, rowMap, schema)
    if (mapped !== child) changed = true
    kids.push(mapped)
  })
  return changed ? node.copy(Fragment.from(kids)) : node
}

function cellText(cell: PmNode): string {
  return cell.textContent.trim()
}

/** 整行都是表头时才算表头行。只有首列是表头的行仍参与排序和合计。 */
function rowIsHeader(row: PmNode): boolean {
  if (!row.childCount) return false
  let headers = 0
  row.forEach((cell) => {
    if (cell.type.name === 'tableHeader') headers += 1
  })
  return headers === row.childCount
}

function rowIsMerged(row: PmNode): boolean {
  let merged = false
  row.forEach((cell) => {
    if (Number(cell.attrs.colspan) > 1 || Number(cell.attrs.rowspan) > 1) merged = true
  })
  return merged
}

function splitTableRows(rows: PmNode[]): { header: PmNode[]; body: PmNode[] } {
  let index = 0
  while (index < rows.length && rowIsHeader(rows[index]!)) index += 1
  return { header: rows.slice(0, index), body: rows.slice(index) }
}

/** 不能排序时说明原因。能排时返回空。 */
export function tableSortBlock(editor: Editor): 'merged' | 'short' | null {
  const found = findTable(editor)
  if (!found) return 'short'
  const rows: PmNode[] = []
  found.table.forEach((row) => {
    if (row.type.name === 'tableRow') rows.push(row)
  })
  if (rows.some(rowIsMerged)) return 'merged'
  const { body } = splitTableRows(rows)
  const data = body.filter((row) => !isSumRow(row))
  return data.length < 2 ? 'short' : null
}

function findTable(editor: Editor): { table: PmNode; pos: number } | null {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d)
    if (node.type.name === 'table') {
      return { table: node, pos: $from.before(d) }
    }
  }
  return null
}

function isSumRow(row: PmNode): boolean {
  const first = row.childCount ? cellText(row.child(0)) : ''
  return first === '合计' || first === 'SUM'
}

type SortKey = { kind: 'num' | 'date'; value: number } | { kind: 'text'; value: string }

function dateStamp(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const stamp = Date.UTC(year, month - 1, day)
  const check = new Date(stamp)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  return stamp
}

/** 日期、百分数和带千分位的数字按值排，其余按文字排。 */
export function tableSortKey(text: string): SortKey {
  const raw = text.trim()
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw)
  const cn = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(raw)
  const parts = iso || cn
  if (parts) {
    const stamp = dateStamp(Number(parts[1]), Number(parts[2]), Number(parts[3]))
    if (stamp != null) return { kind: 'date', value: stamp }
  }
  const num = parseCellNumber(raw)
  if (num != null) return { kind: 'num', value: num }
  return { kind: 'text', value: raw }
}

/** 同一种值按大小排。数字在日期前面，文字在最后，倒序不把文字翻到数字前面。 */
export function compareTableCellText(a: string, b: string, asc = true): number {
  const ka = tableSortKey(a)
  const kb = tableSortKey(b)
  const rank = { num: 0, date: 1, text: 2 } as const
  if (ka.kind !== kb.kind) {
    // 倒序只翻转同一种值。文字和空单元格始终排在数字、日期后面。
    return rank[ka.kind] - rank[kb.kind]
  }
  if (ka.kind === 'text' && kb.kind === 'text') {
    const diff = ka.value.localeCompare(kb.value, 'zh')
    return asc ? diff : -diff
  }
  // 同为数字或日期：按数值比较（两种 kind 的 value 都是 number）。
  const diff = (ka.value as number) - (kb.value as number)
  return asc ? diff : -diff
}

/** 按列排序。表头行留在上面，合计行留在下面。没有表头时每一行都参与。 */
export function sortTableByColumn(editor: Editor, colIndex: number, asc = true): boolean {
  const found = findTable(editor)
  if (!found || tableSortBlock(editor)) return false
  const { table, pos } = found
  const rows: PmNode[] = []
  table.forEach((row) => {
    if (row.type.name === 'tableRow') rows.push(row)
  })
  const { header, body } = splitTableRows(rows)
  const sumRows = body.filter(isSumRow)
  const dataRows = body.filter((row) => !isSumRow(row))
  const sorted = [...dataRows].sort((a, b) => {
    const ca = a.childCount > colIndex ? cellText(a.child(colIndex)) : ''
    const cb = b.childCount > colIndex ? cellText(b.child(colIndex)) : ''
    return compareTableCellText(ca, cb, asc)
  })
  const newRows = [...header, ...sorted, ...sumRows]
  const oldSheet = new Map<PmNode, number>()
  rows.forEach((row, index) => oldSheet.set(row, index + 1))
  const rowMap = new Map<number, number>()
  newRows.forEach((row, index) => rowMap.set(oldSheet.get(row) || index + 1, index + 1))
  const remapped = newRows.map((row) => remapNode(row, rowMap, editor.schema))
  const tableType = table.type
  const next = tableType.create(table.attrs, remapped)
  let tr = editor.state.tr.replaceWith(pos, pos + table.nodeSize, next)
  tr.setMeta(TABLE_STRUCTURE, true)
  tr = stayInTable(tr, pos)
  editor.view.dispatch(tr)
  return true
}

/** 简易合计行：对数值列求和，首列写「合计」 */
export function upsertTableSumRow(editor: Editor): boolean {
  const found = findTable(editor)
  if (!found) return false
  const { table, pos } = found
  const rows: PmNode[] = []
  table.forEach((row) => {
    if (row.type.name === 'tableRow') rows.push(row)
  })
  if (rows.length < 2) return false
  const { header, body: rawBody } = splitTableRows(rows)
  const body = rawBody.filter((row) => !isSumRow(row))
  if (!body.length) return false
  const grid = tableTextGrid(table, (cell) => cellDisplayText(cell))
  const bodySet = new Set(body)
  const bodyIndexes: number[] = []
  let seen = 0
  table.forEach((row) => {
    if (row.type.name !== 'tableRow') return
    if (bodySet.has(row)) bodyIndexes.push(seen)
    seen += 1
  })
  const colCount = Math.max(1, ...grid.map((line) => line.length))
  const sample = (body[0] || header[0])!.child(0)!
  const sums: (string | null)[] = Array.from({ length: colCount }, () => null)
  for (let c = 1; c < colCount; c++) {
    let total = 0
    let n = 0
    for (const rowIndex of bodyIndexes) {
      const v = parseCellNumber(grid[rowIndex]?.[c] ?? '')
      if (v != null) {
        total += v
        n += 1
      }
    }
    if (n) sums[c] = String(Math.round(total * 1000) / 1000)
  }
  const cellType = sample.type
  const para = editor.schema.nodes.paragraph!
  const makeCell = (text: string) =>
    cellType.create(
      null,
      text ? para.create(null, editor.schema.text(text)) : para.create(),
    )
  const sumCells = Array.from({ length: colCount }, (_, i) =>
    makeCell(i === 0 ? '合计' : sums[i] || ''),
  )
  const rowType = rows[0]!.type
  const sumRow = rowType.create(null, sumCells)
  const nextRows = [...header, ...body, sumRow]
  const next = table.type.create(table.attrs, nextRows)
  let tr = editor.state.tr.replaceWith(pos, pos + table.nodeSize, next)
  tr.setMeta(TABLE_STRUCTURE, true)
  tr = stayInTable(tr, pos)
  editor.view.dispatch(tr)
  return true
}

export function currentTableColIndex(editor: Editor): number {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'tableCell' || $from.node(d).type.name === 'tableHeader') {
      return $from.index(d - 1)
    }
  }
  return 0
}


export { copyTableAs, applyTableRowFilter, clearTableRowFilter } from './rteWave21'
