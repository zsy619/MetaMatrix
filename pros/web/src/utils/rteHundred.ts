/** 富文本补齐：选区改写、表格模型、目录、导入和块数据。纯函数，编辑器再决定怎么写回。 */

export type Cell = { value: string; formula?: string; name?: string }

export type MiniSheet = {
  name: string
  rows: Cell[][]
  frozenCol: boolean
  filter: string
  sortCol: number | null
}

export function shortenText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= 24) return clean
  return `${clean.slice(0, 24)}…`
}

export function expandText(text: string): string {
  const clean = text.trim()
  if (!clean) return clean
  return `${clean}\n补充：说明背景、责任人和完成时间。`
}

const GLOSSARY: Record<string, string> = {
  文档: 'document',
  标题: 'heading',
  表格: 'table',
  评论: 'comment',
  分享: 'share',
}

export function glossaryTranslate(text: string): string {
  return text.replace(/文档|标题|表格|评论|分享/g, (word) => `${word}（${GLOSSARY[word]}）`)
}

export function splitWindows(html: string, size = 4000): string[] {
  const source = html || ''
  if (!source) return ['']
  const chunks: string[] = []
  for (let i = 0; i < source.length; i += size) chunks.push(source.slice(i, i + size))
  return chunks
}

export function evalFormula(sheet: MiniSheet, other: MiniSheet | null, formula: string): string {
  const ref = formula.match(/^=([A-Z]+)!([A-Z]+)(\d+)$/i)
  if (!sheet.name || !ref || !other || other.name.toLowerCase() !== ref[1].toLowerCase()) return formula
  const col = ref[2].toUpperCase().charCodeAt(0) - 65
  const row = Number(ref[3]) - 1
  return other.rows[row]?.[col]?.value ?? '#REF!'
}

export function applyNames(sheet: MiniSheet): Record<string, string> {
  const names: Record<string, string> = {}
  sheet.rows.forEach((row) => {
    row.forEach((cell) => {
      if (cell.name) names[cell.name] = cell.value
    })
  })
  return names
}

export function citedCells(formula: string): string[] {
  return formula.match(/[A-Z]+\d+/gi) || []
}

export function conditionMarks(values: number[], min: number): boolean[] {
  return values.map((value) => value > min)
}

export function validateCell(value: string, options: string[]): { ok: boolean; reason: string } {
  if (!options.length) return { ok: true, reason: '' }
  return options.includes(value) ? { ok: true, reason: '' } : { ok: false, reason: `只能填 ${options.join('、')}` }
}

export function persistFilter(sheet: MiniSheet, keyword: string): MiniSheet {
  return { ...sheet, filter: keyword }
}

export function persistSort(sheet: MiniSheet, col: number): MiniSheet {
  const rows = [...sheet.rows].sort((a, b) => (a[col]?.value || '').localeCompare(b[col]?.value || '', 'zh'))
  return { ...sheet, rows, sortCol: col }
}

export function tablePrintHtml(headers: string[], rows: string[][]): string {
  const head = headers.map((cell) => `<th>${cell}</th>`).join('')
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')
  return `<table data-repeat-header="1"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

export function bindChart(tableName: string, series: number[]): { table: string; data: number[] } {
  return { table: tableName, data: [...series] }
}

export function headingsOf(html: string): { level: number; text: string }[] {
  const found: { level: number; text: string }[] = []
  const re = /<h([1-6])[^>]*>(.*?)<\/h\1>/gi
  let match = re.exec(html)
  while (match) {
    found.push({ level: Number(match[1]), text: match[2].replace(/<[^>]+>/g, '') })
    match = re.exec(html)
  }
  return found
}

export function tocHtml(html: string): string {
  const items = headingsOf(html).map((item) => `<li data-level="${item.level}">${item.text}</li>`)
  return `<nav data-toc="1"><ol>${items.join('')}</ol></nav>`
}

export function figureList(html: string): string[] {
  return [...html.matchAll(/<figcaption[^>]*>(.*?)<\/figcaption>/gi)].map((item) => item[1].replace(/<[^>]+>/g, ''))
}

export function pageRef(page: number): string {
  return `见第 ${page} 页`
}

export function renumberCaptions(captions: string[]): string[] {
  return captions.map((caption, index) => caption.replace(/^图\s*\d+/, `图 ${index + 1}`))
}

export function equationNumbers(formulas: string[]): { n: number; tex: string; ref: string }[] {
  return formulas.map((tex, index) => ({ n: index + 1, tex, ref: `式（${index + 1}）` }))
}

export function ooxmlHeading(text: string, level: number): string {
  const safe = text.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch] || ch)
  return `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/><w:numPr><w:ilvl w:val="${level - 1}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${safe}</w:t></w:r></w:p>`
}

export function ooxmlFootnote(id: number, text: string): string {
  const safe = text.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch] || ch)
  return `<w:footnote w:id="${id}"><w:p><w:r><w:t>${safe}</w:t></w:r></w:p></w:footnote>`
}

export function parseDocxComments(xml: string): string[] {
  return [...xml.matchAll(/<w:t[^>]*>(.*?)<\/w:t>/g)].map((item) => item[1])
}

export function pdfLiteralStrings(raw: string): string[] {
  return [...raw.matchAll(/\((?:\\\)|[^)]){1,200}\)/g)].map((item) => item[0].slice(1, -1).replace(/\\\)/g, ')'))
}

export function mapFeishuBlocks(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (line.startsWith('# ')) return `<h1>${line.slice(2)}</h1>`
      if (line.startsWith('> ')) return `<blockquote><p>${line.slice(2)}</p></blockquote>`
      if (line.startsWith('- ')) return `<ul><li>${line.slice(2)}</li></ul>`
      return `<p>${line}</p>`
    })
    .join('')
}

export function keepExcelFormula(value: string): { display: string; formula: string | null } {
  if (value.startsWith('=')) return { display: value, formula: value }
  return { display: value, formula: null }
}

export function localizeImages(html: string, idOf: (src: string) => string): string {
  return html.replace(/src="(https?:\/\/[^"]+)"/g, (_, src) => `src="/media/${idOf(src)}"`)
}

export function replaceFormatted(html: string, tag: 'strong' | 'em', from: string, to: string): string {
  const re = new RegExp(`(<${tag}[^>]*>)([\\s\\S]*?)(</${tag}>)`, 'g')
  return html.replace(re, (whole, open, inner, close) => {
    if (!inner.includes(from)) return whole
    return `${open}${inner.split(from).join(to)}${close}`
  })
}

export function replaceAllOnce(text: string, from: string, to: string): { text: string; steps: number } {
  if (!from) return { text, steps: 1 }
  return { text: text.split(from).join(to), steps: 1 }
}

const TYPOS: Record<string, string> = {
  做做: '做作',
  既使: '即使',
  帐号: '账号',
  按装: '安装',
}

export function fixTypos(text: string): { text: string; hits: string[] } {
  let next = text
  const hits: string[] = []
  for (const [wrong, right] of Object.entries(TYPOS)) {
    if (next.includes(wrong)) {
      hits.push(wrong)
      next = next.split(wrong).join(right)
    }
  }
  return { text: next, hits }
}

export function blockSensitive(text: string, words: string[]): { ok: boolean; word: string } {
  const hit = words.find((word) => word && text.includes(word))
  return hit ? { ok: false, word: hit } : { ok: true, word: '' }
}

export function fixHeadingLevels(levels: number[]): number[] {
  let prev = 0
  return levels.map((level) => {
    const next = prev === 0 ? 1 : Math.min(level, prev + 1)
    prev = next
    return next
  })
}

export function repairLinks(hrefs: string[], dead: string[]): string[] {
  const gone = new Set(dead)
  return hrefs.filter((href) => !gone.has(href))
}

export function filterSuggestions(items: { author: string; text: string }[], author: string) {
  return items.filter((item) => item.author === author)
}

export function highlightSentence(text: string, index: number): { before: string; current: string; after: string } {
  const parts = text.split(/(?<=[。！？])/).filter(Boolean)
  return {
    before: parts.slice(0, index).join(''),
    current: parts[index] || '',
    after: parts.slice(index + 1).join(''),
  }
}

export function oddEvenHeader(odd: string, even: string, page: number): string {
  return page % 2 === 0 ? even : odd
}

export type SectionSetup = { id: string; paper: string; start: number; header: string }

export function sectionHeader(sections: SectionSetup[], page: number): string {
  let cursor = 1
  let current = sections[0]
  for (const section of sections) {
    current = section
    if (page < cursor + 100) break
    cursor += 100
  }
  return current?.header || ''
}

export function verticalStyle(): string {
  return 'writing-mode: vertical-rl; text-orientation: mixed;'
}

export function tabStops(stops: number[]): string {
  return stops.map((stop) => `${stop}px`).join(' ')
}

export function paragraphBox(border: string, fill: string): string {
  return `border: 1px solid ${border}; background: ${fill};`
}

export function lineNumbers(text: string): string[] {
  return text.split('\n').map((line, index) => `${index + 1} ${line}`)
}

export function applyStyleDef(html: string, tag: string, style: string): string {
  return html.replace(new RegExp(`<${tag}([^>]*)>`, 'g'), `<${tag}$1 style="${style}">`)
}

export function bindListToHeading(level: number): string {
  return `ol[data-bound-heading="${level}"]`
}

export function voteBlock(question: string, options: string[], multiple: boolean) {
  return { kind: 'vote', label: question, payload: JSON.stringify({ options, multiple, votes: {} }) }
}

export function mindmapBlock(title: string, children: string[]) {
  return { kind: 'mindmap', label: title, payload: JSON.stringify({ children }) }
}

export function boardBlock(strokes: { x: number; y: number }[][]) {
  return { kind: 'board', label: '白板', payload: JSON.stringify({ strokes }) }
}

export function gridBlock(fields: { name: string; type: string }[]) {
  return { kind: 'grid', label: '多维表格', payload: JSON.stringify({ fields, rows: [] }) }
}

export function previewHtml(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '')
}

export function evalArithmetic(code: string): string {
  const expr = code.trim()
  if (!/^[\d+\-*/().\s]+$/.test(expr)) return '只计算加减乘除'
  try {
    const value = Function(`"use strict"; return (${expr})`)()
    return Number.isFinite(value) ? String(value) : '算不出'
  } catch {
    return '算不出'
  }
}

export function videoCue(seconds: number, text: string): string {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return `${mm}:${ss} ${text}`
}

export function epubParts(title: string, html: string) {
  const chapter = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${html}</body></html>`
  return {
    mimetype: 'application/epub+zip',
    container: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    opf: `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></metadata><manifest><item id="c1" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
    chapter,
  }
}
