/** 页眉、页脚、页码。旧文档没有这个字段时视为空，不改变版心。 */
import { cssPageMargin, type PageMarginBox } from './rtePageMargin'

export const PAGE_NUMBER_STYLES = ['none', 'n', 'page-n', 'page-n-of-m', 'dash', 'roman', 'upper-roman', 'alpha', 'upper-alpha', 'cjk', 'pad', 'slash', 'cjk-formal', 'greek', 'of', 'p', 'no', 'pg', 'bracket', 'paren', 'square', 'hash', 'dot', 'angle', 'corner', 'dcorner', 'shell', 'lens', 'book', 'numero', 'section', 'pilcrow', 'wave', 'diamond', 'star', 'ring', 'heart'] as const

export type PageNumberStyle = (typeof PAGE_NUMBER_STYLES)[number]

export type PanelPageChrome = {
  header: string
  headerEven: string
  footer: string
  footerEven: string
  pageNumber: PageNumberStyle
  /** 装订线，单位毫米。屏幕上加在左边，打印时奇数页在左、偶数页在右。 */
  gutter: number
}

export const EMPTY_PAGE_CHROME: PanelPageChrome = {
  header: '',
  headerEven: '',
  footer: '',
  footerEven: '',
  pageNumber: 'none',
  gutter: 0,
}

export const PAGE_NUMBER_OPTIONS: ReadonlyArray<{ id: PageNumberStyle; label: string }> = [
  { id: 'none', label: '无' },
  { id: 'n', label: '1' },
  { id: 'page-n', label: '第 1 页' },
  { id: 'page-n-of-m', label: '第 1 页 共 n 页' },
  { id: 'dash', label: '- 1 -' },
  { id: 'roman', label: 'i, ii, iii' },
  { id: 'upper-roman', label: 'I, II, III' },
  { id: 'alpha', label: 'a, b, c' },
  { id: 'upper-alpha', label: 'A, B, C' },
  { id: 'cjk', label: '一, 二, 三' },
  { id: 'pad', label: '01, 02, 03' },
  { id: 'slash', label: '1/5' },
  { id: 'cjk-formal', label: '壹, 贰, 叁' },
  { id: 'greek', label: 'α, β, γ' },
  { id: 'of', label: '1 of 5' },
  { id: 'p', label: 'p. 1' },
  { id: 'no', label: 'No. 1' },
  { id: 'pg', label: 'Page 1' },
  { id: 'bracket', label: '【1】' },
  { id: 'paren', label: '（1）' },
  { id: 'square', label: '[1]' },
  { id: 'hash', label: '#1' },
  { id: 'dot', label: '1.' },
  { id: 'angle', label: '〈1〉' },
  { id: 'corner', label: '「1」' },
  { id: 'dcorner', label: '『1』' },
  { id: 'shell', label: '〔1〕' },
  { id: 'lens', label: '〖1〗' },
  { id: 'book', label: '《1》' },
  { id: 'numero', label: '№ 1' },
  { id: 'section', label: '§ 1' },
  { id: 'pilcrow', label: '¶ 1' },
  { id: 'wave', label: '～1～' },
  { id: 'diamond', label: '◆ 1' },
  { id: 'star', label: '★ 1' },
  { id: 'ring', label: '○ 1' },
  { id: 'heart', label: '♥ 1' },
]

/** 页眉或页脚占用的最小边带。已有边距更大时不额外加高。 */
export const CHROME_BAND_MM = 10

const TEXT_MAX = 80

export type PresentUnit = 'block' | 'screen'

export type SlideSource = {
  html: string
  text: string
  heading: boolean
}

function chromeText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, TEXT_MAX)
}

export function normalizePageChrome(raw: unknown): PanelPageChrome {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_PAGE_CHROME }
  const row = raw as Record<string, unknown>
  const pageNumber = PAGE_NUMBER_STYLES.includes(row.pageNumber as PageNumberStyle)
    ? (row.pageNumber as PageNumberStyle)
    : 'none'
  const gutterRaw = Number(row.gutter)
  const gutter = Number.isFinite(gutterRaw) ? Math.min(40, Math.max(0, Math.round(gutterRaw * 10) / 10)) : 0
  return {
    header: chromeText(row.header),
    headerEven: chromeText(row.headerEven),
    footer: chromeText(row.footer),
    footerEven: chromeText(row.footerEven),
    pageNumber,
    gutter,
  }
}

export function pageChromeIsEmpty(chrome: PanelPageChrome): boolean {
  return !chrome.header && !chrome.headerEven && !chrome.footer && !chrome.footerEven && chrome.pageNumber === 'none' && !chrome.gutter
}

function pageOrdinal(page: number): number {
  const n = Math.floor(page)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

/** 取这段 HTML 里最后一个一级标题，当作这一页之前的章节名。 */
export function chapterTitleIn(html: string): string {
  let last = ''
  for (const match of String(html || '').matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)) {
    const text = match[1]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (text) last = text
  }
  return last
}

/** 页眉里的 {章节} 换成当前章节名。没有这个记号时原样返回。 */
export function headerWithChapter(header: string, chapter: string): string {
  if (!header.includes('{章节}')) return header
  return header.replaceAll('{章节}', chapter)
}

/** 奇数页用页眉，偶数页有单独页眉时用偶数页眉。页码从 1 起算。 */
export function headerForPage(chrome: PanelPageChrome, page: number): string {
  const even = pageOrdinal(page) % 2 === 0
  if (even && chrome.headerEven.trim()) return chrome.headerEven
  return chrome.header
}

function cssQuote(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/** 页码写成 @page 的 content，才能在隐藏正文页脚后仍印出来。 */
function pageNumberCss(style: PageNumberStyle): string {
  switch (style) {
    case 'n':
      return 'counter(page)'
    case 'page-n':
      return '"第 " counter(page) " 页"'
    case 'page-n-of-m':
      return '"第 " counter(page) " 页 共 " counter(pages) " 页"'
    case 'dash':
      return '"- " counter(page) " -"'
    case 'roman':
      return 'counter(page, lower-roman)'
    case 'upper-roman':
      return 'counter(page, upper-roman)'
    case 'alpha':
      return 'counter(page, lower-alpha)'
    case 'upper-alpha':
      return 'counter(page, upper-alpha)'
    case 'cjk':
      return 'counter(page, cjk-ideographic)'
    case 'pad':
      return 'counter(page, decimal-leading-zero)'
    case 'slash':
      return 'counter(page) "/" counter(pages)'
    case 'cjk-formal':
      return 'counter(page, simp-chinese-formal)'
    case 'greek':
      return 'counter(page, lower-greek)'
    case 'of':
      return 'counter(page) " of " counter(pages)'
    case 'p':
      return '"p. " counter(page)'
    case 'no':
      return '"No. " counter(page)'
    case 'pg':
      return '"Page " counter(page)'
    case 'bracket':
      return '"【" counter(page) "】"'
    case 'paren':
      return '"（" counter(page) "）"'
    case 'square':
      return '"[" counter(page) "]"'
    case 'hash':
      return '"#" counter(page)'
    case 'dot':
      return 'counter(page) "."'
    case 'angle':
      return '"〈" counter(page) "〉"'
    case 'corner':
      return '"「" counter(page) "」"'
    case 'dcorner':
      return '"『" counter(page) "』"'
    case 'shell':
      return '"〔" counter(page) "〕"'
    case 'lens':
      return '"〖" counter(page) "〗"'
    case 'book':
      return '"《" counter(page) "》"'
    case 'numero':
      return '"№ " counter(page)'
    case 'section':
      return '"§ " counter(page)'
    case 'pilcrow':
      return '"¶ " counter(page)'
    case 'wave':
      return '"～" counter(page) "～"'
    case 'diamond':
      return '"◆ " counter(page)'
    case 'star':
      return '"★ " counter(page)'
    case 'ring':
      return '"○ " counter(page)'
    case 'heart':
      return '"♥ " counter(page)'
    default:
      return ''
  }
}

function pageSideRule(selector: string, header: string, footer: string, pageNumber: PageNumberStyle): string {
  const text = 'font-size: 10pt; color: #4e5969;'
  const lines = [`@top-center { content: "${cssQuote(header)}"; ${text} }`]
  const number = pageNumberCss(pageNumber)
  if (footer && number) {
    lines.push(`@bottom-left { content: "${cssQuote(footer)}"; ${text} }`)
    lines.push(`@bottom-right { content: ${number}; ${text} }`)
  } else if (footer) {
    lines.push(`@bottom-center { content: "${cssQuote(footer)}"; ${text} }`)
  } else if (number) {
    lines.push(`@bottom-center { content: ${number}; ${text} }`)
  } else {
    lines.push(`@bottom-center { content: ""; ${text} }`)
  }
  return `@page ${selector} {\n${lines.join('\n')}\n}`
}

/** 打印用的纸张和页边距。有装订线时，奇数页加在左边，偶数页加在右边。 */
export function printSheetCss(size: string, box: PageMarginBox, gutter = 0): string {
  const safeSize = String(size || 'A4').replace(/[^a-z0-9.\s-]/gi, '') || 'A4'
  const g = Number.isFinite(gutter) ? Math.min(40, Math.max(0, Math.round(gutter * 10) / 10)) : 0
  if (!g) return `@media print { @page { size: ${safeSize}; margin: ${cssPageMargin(box)}; } }`
  const odd = cssPageMargin({ ...box, left: box.left + g })
  const even = cssPageMargin({ ...box, right: box.right + g })
  return `@media print { @page { size: ${safeSize}; margin: ${odd}; } @page :left { margin: ${even}; } }`
}

function printHeaderText(chrome: PanelPageChrome, page: number): string {
  const raw = headerForPage(chrome, page)
  // {章节} 要按每一页的标题替换，浏览器的 @page 填不了，留给屏幕页眉。
  if (raw.includes('{章节}')) return ''
  return raw
}

/** 浏览器打印时，奇数页和偶数页各用自己的页眉页脚，页码留在页边。 */
export function printPageSideCss(chrome: PanelPageChrome): string {
  const hasHeader = Boolean(chrome.header.trim() || chrome.headerEven.trim())
  const hasFooter = Boolean(chrome.footer.trim() || chrome.footerEven.trim())
  if (!hasHeader && !hasFooter && chrome.pageNumber === 'none') return ''
  const odd = pageSideRule(':right', printHeaderText(chrome, 1), footerForPage(chrome, 1), chrome.pageNumber)
  const even = pageSideRule(':left', printHeaderText(chrome, 2), footerForPage(chrome, 2), chrome.pageNumber)
  const chapter = chrome.header.includes('{章节}') || chrome.headerEven.includes('{章节}')
  const hideRunning = chapter
    ? ''
    : `.rte-root.rte-printing .rte-running-header,
    .rte-root.rte-printing .rte-running-footer { visibility: hidden !important; }`
  return `@media print {
    ${odd}
    ${even}
    ${hideRunning}
  }`
}

export function footerForPage(chrome: PanelPageChrome, page: number): string {
  const even = pageOrdinal(page) % 2 === 0
  if (even && chrome.footerEven.trim()) return chrome.footerEven
  return chrome.footer
}

export function readPageChrome(
  map: Record<string, unknown> | null | undefined,
  panelId: string | null | undefined,
): PanelPageChrome {
  if (!map || !panelId) return { ...EMPTY_PAGE_CHROME }
  return normalizePageChrome(map[panelId])
}

/** 落库时的页眉页脚：空字符串、无页码、装订线 0 都不写进 JSON。 */
export type StoredPageChrome = {
  header?: string
  headerEven?: string
  footer?: string
  footerEven?: string
  pageNumber?: string
  gutter?: number
}

export function compactPageChrome(chrome: PanelPageChrome): StoredPageChrome {
  const out: StoredPageChrome = {}
  if (chrome.header) out.header = chrome.header
  if (chrome.headerEven) out.headerEven = chrome.headerEven
  if (chrome.footer) out.footer = chrome.footer
  if (chrome.footerEven) out.footerEven = chrome.footerEven
  if (chrome.pageNumber !== 'none') out.pageNumber = chrome.pageNumber
  if (chrome.gutter) out.gutter = chrome.gutter
  return out
}

export function writePageChrome(
  map: Record<string, StoredPageChrome> | null | undefined,
  panelId: string,
  chrome: PanelPageChrome,
): Record<string, StoredPageChrome> | undefined {
  const next: Record<string, StoredPageChrome> = {}
  if (map) {
    for (const [id, value] of Object.entries(map)) {
      const packed = compactPageChrome(normalizePageChrome(value))
      if (Object.keys(packed).length) next[id] = packed
    }
  }
  if (!panelId) return Object.keys(next).length ? next : undefined
  const normalized = normalizePageChrome(chrome)
  if (pageChromeIsEmpty(normalized)) delete next[panelId]
  else next[panelId] = compactPageChrome(normalized)
  return Object.keys(next).length ? next : undefined
}

export function chromeBand(chrome: PanelPageChrome): { top: number; bottom: number } {
  return {
    top: chrome.header.trim() || chrome.headerEven.trim() ? CHROME_BAND_MM : 0,
    bottom: chrome.footer.trim() || chrome.footerEven.trim() || chrome.pageNumber !== 'none' ? CHROME_BAND_MM : 0,
  }
}

/** 屏幕边距把装订线加在左边。偶数页预览时改加到右边。 */
export function shiftGutterSide<T extends { top: number; right: number; bottom: number; left: number }>(
  box: T,
  gutter: number,
  page: number,
): T {
  const g = Number.isFinite(gutter) ? Math.min(40, Math.max(0, gutter)) : 0
  if (g <= 0 || pageOrdinal(page) % 2 === 1) return box
  return { ...box, left: Math.max(0, box.left - g), right: box.right + g }
}

export function applyChromeReserve<T extends { top: number; bottom: number }>(box: T, chrome: PanelPageChrome): T {
  const band = chromeBand(chrome)
  return {
    ...box,
    top: Math.max(box.top, band.top),
    bottom: Math.max(box.bottom, band.bottom),
  }
}

function toLowerGreek(page: number): string {
  const letters = 'αβγδεζηθικλμνξοπρστυφχψω'
  let n = Math.max(1, Math.min(letters.length * letters.length, Math.floor(page)))
  let out = ''
  while (n > 0) {
    n -= 1
    out = letters[n % letters.length]! + out
    n = Math.floor(n / letters.length)
  }
  return out
}

function toCjkFormal(page: number): string {
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
  const n = Math.max(1, Math.min(9999, Math.floor(page)))
  if (n < 10) return digits[n]!
  if (n < 20) return n === 10 ? '拾' : `拾${digits[n - 10]}`
  const chars = String(n).split('').map((item) => Number(item))
  const units = ['', '拾', '佰', '仟']
  const parts: string[] = []
  chars.forEach((digit, index) => {
    const place = chars.length - 1 - index
    if (digit === 0) {
      if (parts.length && parts[parts.length - 1] !== '零' && index !== chars.length - 1) parts.push('零')
      return
    }
    const head = place === 1 && digit === 1 && index === 0 ? '' : digits[digit]
    parts.push(`${head}${units[place]}`)
  })
  return parts.join('').replace(/零+$/g, '')
}

function toCjk(page: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  const n = Math.max(1, Math.min(9999, Math.floor(page)))
  if (n < 10) return digits[n]!
  if (n < 20) return n === 10 ? '十' : `十${digits[n - 10]}`
  const chars = String(n).split('').map((item) => Number(item))
  const units = ['', '十', '百', '千']
  const parts: string[] = []
  chars.forEach((digit, index) => {
    const place = chars.length - 1 - index
    if (digit === 0) {
      if (parts.length && parts[parts.length - 1] !== '零' && index !== chars.length - 1) parts.push('零')
      return
    }
    const head = place === 1 && digit === 1 && index === 0 ? '' : digits[digit]
    parts.push(`${head}${units[place]}`)
  })
  return parts.join('').replace(/零+$/g, '')
}

function toLowerAlpha(page: number): string {
  let n = Math.max(1, Math.min(702, Math.floor(page)))
  let out = ''
  while (n > 0) {
    n -= 1
    out = String.fromCharCode(97 + (n % 26)) + out
    n = Math.floor(n / 26)
  }
  return out
}

function toLowerRoman(page: number): string {
  const parts: Array<[number, string]> = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ]
  let left = Math.max(1, Math.min(3999, Math.floor(page)))
  let out = ''
  for (const [value, glyph] of parts) {
    while (left >= value) {
      out += glyph
      left -= value
    }
  }
  return out
}

export function formatPageNumber(style: PageNumberStyle, page: number, total: number): string {
  const n = Math.max(1, Math.floor(page) || 1)
  const m = Math.max(n, Math.floor(total) || 1)
  switch (style) {
    case 'n':
      return String(n)
    case 'page-n':
      return `第 ${n} 页`
    case 'page-n-of-m':
      return `第 ${n} 页 共 ${m} 页`
    case 'dash':
      return `- ${n} -`
    case 'roman':
      return toLowerRoman(n)
    case 'upper-roman':
      return toLowerRoman(n).toUpperCase()
    case 'alpha':
      return toLowerAlpha(n)
    case 'upper-alpha':
      return toLowerAlpha(n).toUpperCase()
    case 'cjk':
      return toCjk(n)
    case 'pad':
      return String(n).padStart(2, '0')
    case 'slash':
      return `${n}/${m}`
    case 'cjk-formal':
      return toCjkFormal(n)
    case 'greek':
      return toLowerGreek(n)
    case 'of':
      return `${n} of ${m}`
    case 'p':
      return `p. ${n}`
    case 'no':
      return `No. ${n}`
    case 'pg':
      return `Page ${n}`
    case 'bracket':
      return `【${n}】`
    case 'paren':
      return `（${n}）`
    case 'square':
      return `[${n}]`
    case 'hash':
      return `#${n}`
    case 'dot':
      return `${n}.`
    case 'angle':
      return `〈${n}〉`
    case 'corner':
      return `「${n}」`
    case 'dcorner':
      return `『${n}』`
    case 'shell':
      return `〔${n}〕`
    case 'lens':
      return `〖${n}〗`
    case 'book':
      return `《${n}》`
    case 'numero':
      return `№ ${n}`
    case 'section':
      return `§ ${n}`
    case 'pilcrow':
      return `¶ ${n}`
    case 'wave':
      return `～${n}～`
    case 'diamond':
      return `◆ ${n}`
    case 'star':
      return `★ ${n}`
    case 'ring':
      return `○ ${n}`
    case 'heart':
      return `♥ ${n}`
    default:
      return ''
  }
}

export function estimatePageCount(contentPx: number, pageInnerPx: number): number {
  if (!Number.isFinite(contentPx) || contentPx <= 0) return 1
  if (!Number.isFinite(pageInnerPx) || pageInnerPx <= 0) return 1
  if (contentPx <= pageInnerPx + 0.5) return 1
  return Math.max(1, Math.ceil((contentPx - 0.5) / pageInnerPx))
}

/** 分页符把正文切成几段。落在开头或结尾的符不单独占一段。 */
export function segmentHeights(breakOffsets: readonly number[], contentHeight: number): number[] {
  const end = Number.isFinite(contentHeight) ? Math.max(0, contentHeight) : 0
  const seen = new Set<number>()
  const marks = breakOffsets
    .filter((offset) => Number.isFinite(offset) && offset > 0 && offset < end)
    .filter((offset) => {
      if (seen.has(offset)) return false
      seen.add(offset)
      return true
    })
    .sort((a, b) => a - b)
  const points = [0, ...marks, end]
  const heights: number[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    heights.push(Math.max(0, points[index + 1]! - points[index]!))
  }
  return heights.length ? heights : [end]
}

/**
 * 分页符后面的内容接到下一页开头。
 * 贴顶的分页符不留空白页。标记本身已经跨过页边时不再多空一页。
 */
export function pageBreakGap(offsetPx: number, blockPx: number, pageInnerPx: number): number {
  if (!Number.isFinite(pageInnerPx) || pageInnerPx <= 0) return 0
  if (!Number.isFinite(offsetPx) || offsetPx <= 1) return 0
  const size = Number.isFinite(blockPx) ? Math.max(0, blockPx) : 0
  const pageEnd = Math.ceil(offsetPx / pageInnerPx) * pageInnerPx
  const gap = pageEnd - offsetPx - size
  return gap > 0 ? Math.round(gap) : 0
}

/** 量高度时去掉已经加上的页间空白，避免空白被再算成一页。 */
export function unwrapPageBreaks(
  tops: readonly number[],
  heights: readonly number[],
  gaps: readonly number[],
  content: number,
): { offsets: number[]; heights: number[]; content: number } {
  let removed = 0
  const offsets: number[] = []
  const rawHeights: number[] = []
  for (let index = 0; index < tops.length; index += 1) {
    const gap = Math.max(0, Number(gaps[index]) || 0)
    offsets.push((tops[index] ?? 0) - removed)
    rawHeights.push(Math.max(0, (heights[index] ?? 0) - gap))
    removed += gap
  }
  return {
    offsets,
    heights: rawHeights,
    content: Math.max(0, (Number.isFinite(content) ? content : 0) - removed),
  }
}

const PREVIEW_PAGE_BREAK =
  /<(?:div\b[^>]*\bdata-page-break=(?:"true"|'true')[^>]*>[\s\S]*?<\/div>|hr\b[^>]*\bdata-page-break=(?:"true"|'true')[^>]*\/?>)/gi

/** 打印预览按分页符拆成多张纸。贴顶的分页符不单占一张空白页。 */
export function splitPreviewPages(html: string): string[] {
  const source = String(html ?? '')
  const parts = source.split(PREVIEW_PAGE_BREAK).map((part) => part.trim())
  if (parts.length <= 1) return [source]
  if (!parts[0]) parts.shift()
  const kept = parts.filter((part) => part.length > 0)
  return kept.length ? kept : ['']
}

/** 每段至少一页。开头的空段是贴顶的分页符，不额外加空白页。 */
export function pagesWithBreaks(segmentHeightsPx: readonly number[], pageInnerPx: number): number {
  const parts = segmentHeightsPx.length ? segmentHeightsPx : [0]
  let total = 0
  parts.forEach((height, index) => {
    if (index === 0 && height <= 0 && parts.length > 1) return
    total += estimatePageCount(height, pageInnerPx)
  })
  return Math.max(1, total)
}

/** 滚动位置落在哪一页。分段规则与 pagesWithBreaks 相同。 */
export function pageIndexAt(segmentHeightsPx: readonly number[], pageInnerPx: number, offsetPx: number): number {
  const parts = segmentHeightsPx.length ? segmentHeightsPx : [0]
  const inner = Number.isFinite(pageInnerPx) && pageInnerPx > 0 ? pageInnerPx : 1
  const offset = Number.isFinite(offsetPx) ? Math.max(0, offsetPx) : 0
  let cursor = 0
  let page = 1
  for (let index = 0; index < parts.length; index += 1) {
    const height = Math.max(0, parts[index] ?? 0)
    if (index === 0 && height <= 0 && parts.length > 1) continue
    const pages = estimatePageCount(height, inner)
    const last = index === parts.length - 1
    if (!last && offset >= cursor + height) {
      cursor += height
      page += pages
      continue
    }
    const into = Math.max(0, offset - cursor)
    const local = Math.min(pages, Math.floor(into / inner) + 1)
    return page + local - 1
  }
  return page
}

/** 按块：每个可见块一屏。按屏：标题另起一屏，过长时再按字数切开。 */
export function groupSlides(blocks: readonly SlideSource[], unit: PresentUnit, screenChars = 480): string[] {
  const usable = blocks.filter((block) => block.html.trim())
  if (!usable.length) return ['<p class="rte-present-empty">空白文档</p>']
  if (unit === 'block') return usable.map((block) => block.html)
  const slides: string[][] = []
  let bucket: string[] = []
  let chars = 0
  const flush = () => {
    if (!bucket.length) return
    slides.push(bucket)
    bucket = []
    chars = 0
  }
  for (const block of usable) {
    const weight = block.text.trim().length || 160
    const headingBreak = block.heading && bucket.length > 0
    const overflow = chars > 0 && chars + weight > screenChars
    if (headingBreak || overflow) flush()
    bucket.push(block.html)
    chars += weight
  }
  flush()
  return slides.map((parts) => parts.join(''))
}
