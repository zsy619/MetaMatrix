/**
 * PDF 文字层的字体分流。
 *
 * 随包发布的 `public/fonts/DroidSansFallback.ttf` 是**只含中日韩字形**的子集：
 * 它的 cmap 里没有 ASCII 码位（数字、拉丁字母全部缺字）。
 * jsPDF 用 Identity-H 编码写文本时，遇到字体里没有的码位会**直接截断整串**，
 * 于是：
 *
 - 目录里「1. 覆盖范围」这类标题整条消失（标题以数字开头，第一字符就断）；
 - 目录页码（纯数字）完全不显示；
 - 正文可选中文字层里的数字整段丢失（`第 30 章` 只剩 `第`）。
 *
 * 这里的做法：按字符把文本切成「按字体分段」的片段，
 * ASCII / WinAnsi 走 jsPDF 内置的 Helvetica，中日韩走随包字体，
 * 字体里没有的字符单独丢弃而不是把整串带崩。
 */

import type { jsPDF } from 'jspdf'

export type PdfFontKind = 'cjk' | 'latin'

export interface PdfTextRun {
  text: string
  font: PdfFontKind
}

export const PDF_CJK_FONT = 'DroidSansFallback'
export const PDF_LATIN_FONT = 'helvetica'

/**
 * WinAnsi 编码里存在、但码位落在 Latin-1 之外的字符。
 * Helvetica 用 WinAnsi 编码，这些字符可以直接交给它渲染。
 */
const WINANSI_EXTRA = new Set([
  0x0152, 0x0153, 0x0160, 0x0161, 0x0178, 0x017d, 0x017e, 0x0192, 0x02c6, 0x02dc,
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021,
  0x2022, 0x2026, 0x2030, 0x2033, 0x2039, 0x203a, 0x20ac, 0x2122,
])

/** 这个码位是否交给内置的 Helvetica 渲染。 */
export function isLatinPdfChar(code: number): boolean {
  if (code >= 0x20 && code <= 0x7e) return true
  if (code >= 0xa0 && code <= 0x24f) return true
  return WINANSI_EXTRA.has(code)
}

/**
 * 解析 TTF/OTF 的 cmap，得到该字体真正支持的码位集合。
 * 只关心「有没有这个字」，不关心字形 id。
 */
export function parseTtfCoverage(bytes: ArrayBuffer): Set<number> {
  const coverage = new Set<number>()
  try {
    const view = new DataView(bytes)
    const numTables = view.getUint16(4)
    let cmapOffset = -1
    for (let index = 0; index < numTables; index += 1) {
      const record = 12 + index * 16
      const tag = String.fromCharCode(
        view.getUint8(record),
        view.getUint8(record + 1),
        view.getUint8(record + 2),
        view.getUint8(record + 3),
      )
      if (tag === 'cmap') {
        cmapOffset = view.getUint32(record + 8)
        break
      }
    }
    if (cmapOffset < 0) return coverage
    const subtableCount = view.getUint16(cmapOffset + 2)
    let bestOffset = -1
    let bestScore = 0
    for (let index = 0; index < subtableCount; index += 1) {
      const record = cmapOffset + 4 + index * 8
      const platformId = view.getUint16(record)
      const encodingId = view.getUint16(record + 2)
      const subOffset = cmapOffset + view.getUint32(record + 4)
      const format = view.getUint16(subOffset)
      let score = 0
      if (format === 12) score = platformId === 3 && encodingId === 10 ? 4 : 2
      else if (format === 4) score = platformId === 3 && encodingId === 1 ? 3 : 1
      if (score > bestScore) {
        bestScore = score
        bestOffset = subOffset
      }
    }
    if (bestOffset < 0) return coverage
    const format = view.getUint16(bestOffset)
    if (format === 4) parseCmapFormat4(view, bestOffset, coverage)
    else if (format === 12) parseCmapFormat12(view, bestOffset, coverage)
  } catch {
    /* 字体损坏时按「没有覆盖任何码位」处理，调用方会退化成不写文字层 */
  }
  return coverage
}

function parseCmapFormat4(view: DataView, offset: number, coverage: Set<number>): void {
  const segCountX2 = view.getUint16(offset + 6)
  const segCount = segCountX2 / 2
  const endBase = offset + 14
  const startBase = endBase + segCountX2 + 2
  const deltaBase = startBase + segCountX2
  const rangeBase = deltaBase + segCountX2
  for (let seg = 0; seg < segCount; seg += 1) {
    const end = view.getUint16(endBase + seg * 2)
    const start = view.getUint16(startBase + seg * 2)
    if (start > end || start === 0xffff) continue
    const delta = view.getInt16(deltaBase + seg * 2)
    const rangeOffset = view.getUint16(rangeBase + seg * 2)
    if (delta === 0 && rangeOffset === 0) continue
    for (let code = start; code <= end; code += 1) coverage.add(code)
  }
}

function parseCmapFormat12(view: DataView, offset: number, coverage: Set<number>): void {
  const groupCount = view.getUint32(offset + 12)
  for (let group = 0; group < groupCount; group += 1) {
    const record = offset + 16 + group * 12
    const start = view.getUint32(record)
    const end = view.getUint32(record + 4)
    if (end < start || end - start > 0x20000) continue
    for (let code = start; code <= end; code += 1) coverage.add(code)
  }
}

/**
 * 把文本切成按字体分段的片段。
 *
 * `coverage` 是随包字体的码位集合：不在集合里的字符直接丢弃，
 * 但**不会**吞掉后面的字符（这是 jsPDF 原始行为的最大问题）。
 */
export function splitPdfTextRuns(text: string, coverage?: Set<number>): PdfTextRun[] {
  const runs: PdfTextRun[] = []
  let current: PdfTextRun | null = null
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    let font: PdfFontKind | null = null
    if (isLatinPdfChar(code)) font = 'latin'
    else if (!coverage || coverage.has(code)) font = 'cjk'
    if (!font) {
      current = null
      continue
    }
    if (current && current.font === font) current.text += char
    else {
      current = { text: char, font }
      runs.push(current)
    }
  }
  return runs
}

/** 宽度测量器：按「字体 + 字号 + 文本」缓存，避免长文档反复测量同一个字符。 */
export interface PdfTextMeasurer {
  width(text: string, font: PdfFontKind, fontSizePt: number): number
}

export function createPdfTextMeasurer(pdf: jsPDF): PdfTextMeasurer {
  const cache = new Map<string, number>()
  return {
    width(text: string, font: PdfFontKind, fontSizePt: number): number {
      if (!text) return 0
      const key = `${font}|${fontSizePt}|${text}`
      const cached = cache.get(key)
      if (cached !== undefined) return cached
      pdf.setFont(font === 'latin' ? PDF_LATIN_FONT : PDF_CJK_FONT, 'normal')
      pdf.setFontSize(fontSizePt)
      const width = pdf.getTextWidth(text)
      cache.set(key, width)
      return width
    },
  }
}

export function measurePdfRuns(
  measurer: PdfTextMeasurer,
  runs: PdfTextRun[],
  fontSizePt: number,
): number {
  let total = 0
  for (const run of runs) total += measurer.width(run.text, run.font, fontSizePt)
  return total
}

export interface PdfRunDrawOptions {
  align?: 'left' | 'right' | 'center'
  fontSizePt?: number
  renderingMode?: 'fill' | 'invisible'
}

/** 画一段按字体分好的文本，返回实际占用宽度。 */
export function drawPdfRuns(
  pdf: jsPDF,
  measurer: PdfTextMeasurer,
  runs: PdfTextRun[],
  x: number,
  y: number,
  options: PdfRunDrawOptions = {},
): number {
  if (!runs.length) return 0
  const fontSizePt = options.fontSizePt ?? 11
  const total = measurePdfRuns(measurer, runs, fontSizePt)
  let cursor = x
  if (options.align === 'right') cursor = x - total
  else if (options.align === 'center') cursor = x - total / 2
  for (const run of runs) {
    if (!run.text) continue
    pdf.setFont(run.font === 'latin' ? PDF_LATIN_FONT : PDF_CJK_FONT, 'normal')
    pdf.setFontSize(fontSizePt)
    const textOptions: Record<string, unknown> = {}
    if (options.renderingMode) textOptions.renderingMode = options.renderingMode
    pdf.text(run.text, cursor, y, textOptions)
    cursor += measurer.width(run.text, run.font, fontSizePt)
  }
  return total
}

/**
 * 断行用的最小单位：中文逐字、拉丁按词。
 * 断行结果与编辑器的换行不一定逐字一致，但可选中文字层的行数与位置足够接近。
 */
function splitAtoms(text: string, coverage?: Set<number>): PdfTextRun[] {
  const atoms: PdfTextRun[] = []
  let buffer = ''
  let bufferFont: PdfFontKind | null = null
  const flush = () => {
    if (buffer && bufferFont) atoms.push({ text: buffer, font: bufferFont })
    buffer = ''
    bufferFont = null
  }
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    let font: PdfFontKind | null = null
    if (isLatinPdfChar(code)) font = 'latin'
    else if (!coverage || coverage.has(code)) font = 'cjk'
    if (!font) {
      flush()
      continue
    }
    if (bufferFont && bufferFont !== font) flush()
    if (!bufferFont) bufferFont = font
    buffer += char
    if (font === 'cjk' || char === ' ') flush()
  }
  flush()
  return atoms
}

/** 按可用宽度折行，返回每行的片段序列。 */
export function wrapPdfTextRuns(
  measurer: PdfTextMeasurer,
  text: string,
  maxWidth: number,
  coverage?: Set<number>,
  fontSizePt = 11,
): PdfTextRun[][] {
  const atoms = splitAtoms(text, coverage)
  if (!atoms.length) return []
  const lines: PdfTextRun[][] = []
  let line: PdfTextRun[] = []
  let lineWidth = 0
  for (const atom of atoms) {
    const width = measurer.width(atom.text, atom.font, fontSizePt)
    if (line.length && lineWidth + width > maxWidth) {
      lines.push(line)
      line = []
      lineWidth = 0
    }
    line.push(atom)
    lineWidth += width
  }
  if (line.length) lines.push(line)
  return lines
}

/** 截断文本到指定宽度，超出部分用省略号收尾。 */
export function truncatePdfText(
  measurer: PdfTextMeasurer,
  text: string,
  maxWidth: number,
  fontSizePt: number,
  coverage?: Set<number>,
): string {
  if (maxWidth <= 0) return ''
  const runs = splitPdfTextRuns(text, coverage)
  if (measurePdfRuns(measurer, runs, fontSizePt) <= maxWidth) return text
  const ellipsis = '…'
  let width = 0
  let result = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const font = isLatinPdfChar(code) ? 'latin' : 'cjk'
    const charWidth = measurer.width(char, font, fontSizePt)
    if (width + charWidth > maxWidth) break
    width += charWidth
    result += char
  }
  return result.trimEnd() + ellipsis
}
