/**
 * PDF 文字层的字体分流测试。
 *
 * 随包中文字体（`public/fonts/DroidSansFallback.ttf`）只有中日韩字形，
 * 没有 ASCII 码位；jsPDF 用 Identity-H 写文本时遇到缺字会**整串截断**，
 * 于是「1. 覆盖范围」这类标题会整条消失、页码完全不显示。
 * 这里的用例把这条不变量钉死：ASCII 走内置 Helvetica，中日韩走随包字体。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  PDF_LATIN_FONT,
  isLatinPdfChar,
  measurePdfRuns,
  parseTtfCoverage,
  splitPdfTextRuns,
  truncatePdfText,
  wrapPdfTextRuns,
  type PdfTextMeasurer,
} from './rtePdfFont'

function fontPath(): string {
  return fileURLToPath(new URL('../../public/fonts/DroidSansFallback.ttf', import.meta.url))
}

/** 一个可预测的度量器：中文按字号算宽度，ASCII 按一半算。 */
function measurer(): PdfTextMeasurer {
  return {
    width(text: string, font: 'cjk' | 'latin', fontSizePt: number) {
      if (!text) return 0
      const unit = font === 'cjk' ? fontSizePt : fontSizePt / 2
      return unit * Array.from(text).length
    },
  }
}

describe('PDF 字体的码位分流', () => {
  it('ASCII 与常见拉丁标点走内置字体', () => {
    expect(isLatinPdfChar(0x41)).toBe(true)
    expect(isLatinPdfChar(0x30)).toBe(true)
    expect(isLatinPdfChar(0x2e)).toBe(true)
    expect(isLatinPdfChar(0x2014)).toBe(true)
    expect(isLatinPdfChar(0x4f8b)).toBe(false)
  })

  it('中英混排切成多段，不会把整串交给同一个字体', () => {
    const runs = splitPdfTextRuns('第 30 章')
    expect(runs.map(run => run.font)).toEqual(['cjk', 'latin', 'cjk'])
    expect(runs.map(run => run.text).join('')).toBe('第 30 章')
  })

  it('随包字体没有的码位被丢弃，但不会吞掉后面的字符', () => {
    const coverage = new Set([0x4f8b]) // 只有「例」
    const runs = splitPdfTextRuns('例😀例', coverage)
    expect(runs.map(run => run.text).join('')).toBe('例例')
  })

  it('内置拉丁字体名固定为 helvetica', () => {
    expect(PDF_LATIN_FONT).toBe('helvetica')
  })
})

describe('随包中文字体的码位覆盖', () => {
  it('覆盖常用汉字，不覆盖 ASCII', () => {
    const bytes = readFileSync(fontPath())
    const coverage = parseTtfCoverage(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    )
    expect(coverage.size).toBeGreaterThan(1000)
    for (const code of [0x4f8b, 0x7d20, 0x6848]) {
      expect(coverage.has(code)).toBe(true)
    }
    // ASCII 不在字体里，必须走内置 Helvetica
    expect(coverage.has(0x41)).toBe(false)
    expect(coverage.has(0x30)).toBe(false)
  })

  it('损坏的字体返回空覆盖而不是抛错', () => {
    const broken = new Uint8Array([0, 1, 2, 3]).buffer
    expect(parseTtfCoverage(broken).size).toBe(0)
  })
})

describe('PDF 文字的测量、折行与截断', () => {
  it('分段宽度等于各段之和', () => {
    const runs = splitPdfTextRuns('第 30 章')
    expect(measurePdfRuns(measurer(), runs, 10)).toBe(40)
  })

  it('超出宽度时折行，末尾不足一整行也保留', () => {
    const lines = wrapPdfTextRuns(measurer(), '一二三四五六七八', 30, undefined, 10)
    expect(lines.length).toBe(3)
    expect(lines.map(line => line.map(run => run.text).join('')).join('')).toBe('一二三四五六七八')
  })

  it('截断后带省略号，且不超宽', () => {
    const text = truncatePdfText(measurer(), '一二三四五六', 35, 10)
    expect(text.endsWith('…')).toBe(true)
    expect(measurePdfRuns(measurer(), splitPdfTextRuns(text), 10)).toBeLessThanOrEqual(35)
  })

  it('宽度足够时原样返回', () => {
    expect(truncatePdfText(measurer(), '一二三', 100, 10)).toBe('一二三')
  })

  it('宽度为零时返回空串', () => {
    expect(truncatePdfText(measurer(), '一二三', 0, 10)).toBe('')
  })
})
