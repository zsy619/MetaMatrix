/**
 * PDF 表格分页预览（e2e 用）。
 *
 * 目的：在真实浏览器布局下验证「表格行不会被页边界拦腰切开」。
 * 做法：
 1. 造一张带表头与若干数据行的表格；
 2. 用真实几何量出每一行的纵向区间（collectTableRowBlocks）；
 3. 故意把页高设成「落在某一行内部」，再跑真实的分页规划（planPdfSlices）；
 4. 检查每个页边界都不落在任何一行的内部。
 */
import { collectTableRowBlocks, planPdfSlices } from './utils/rteExportPdf'

const surface = document.getElementById('surface')!

const parts: string[] = []
for (let i = 0; i < 6; i += 1) {
  parts.push(`<p>段落 ${i + 1}：用于把表格推到一个可预测的分页位置。</p>`)
}
parts.push(`
  <table>
    <thead><tr><th>列 A</th><th>列 B</th><th>列 C</th></tr></thead>
    <tbody>
      ${Array.from({ length: 12 })
        .map((_, i) => `<tr><td>行 ${i + 1} A</td><td>行 ${i + 1} B</td><td>行 ${i + 1} C</td></tr>`)
        .join('')}
    </tbody>
  </table>
`)
surface.innerHTML = parts.join('')

const scale = 1
const rows = collectTableRowBlocks(surface, scale)
const total = Math.ceil(surface.getBoundingClientRect().height)

/**
 * 选一个「页边界正好落在某一行内部」的页高，
 * 这样才能真正检验避让逻辑（而不是碰巧没落在行上）。
 */
const target = rows[2] ?? rows[0]
const pagePx = target ? Math.round(target.top + (target.bottom - target.top) / 2) : 400

const slices = planPdfSlices({
  canvasHeight: total,
  pagePx,
  keepTogether: rows,
})

/** 每个页边界（不含首尾）是否落在某一行内部。 */
const boundaries: number[] = []
let acc = 0
for (const height of slices) {
  acc += height
  boundaries.push(acc)
}
const splitRows = boundaries.filter((boundary) => {
  if (boundary <= 1 || boundary >= total - 1) return false
  return rows.some((row) => row.top + 1 < boundary && boundary < row.bottom - 1)
})

/** 对照组：不告诉分页器表格行的存在（修复前的行为），用于证明场景确实会切行。 */
const controlSlices = planPdfSlices({
  canvasHeight: total,
  pagePx,
})
const controlBoundaries: number[] = []
let controlAcc = 0
for (const height of controlSlices) {
  controlAcc += height
  controlBoundaries.push(controlAcc)
}
const controlSplitRows = controlBoundaries.filter((boundary) => {
  if (boundary <= 1 || boundary >= total - 1) return false
  return rows.some((row) => row.top + 1 < boundary && boundary < row.bottom - 1)
})

;(window as unknown as Record<string, unknown>).__PDF_TABLE_RESULT__ = {
  rowCount: rows.length,
  total,
  pagePx,
  slices,
  boundaries,
  splitRows,
  controlSplitRows,
  controlSlices,
  rows,
}
;(window as unknown as Record<string, unknown>).__RTE_PREVIEW_READY__ = true
