/** 没有稳定块 ID 时，按顶层块对照两边，只列出不一样的段落。 */

export type ParagraphPair = { mine: string; theirs: string }

function plain(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function blocks(html: string): string[] {
  if (typeof document === 'undefined') return [plain(html)].filter(Boolean)
  const root = document.createElement('div')
  root.innerHTML = html || ''
  const kids = [...root.children]
  if (!kids.length) return [plain(html)].filter(Boolean)
  return kids.map((el) => plain(el.innerHTML)).filter(Boolean)
}

export function differingParagraphs(mineHtml: string, theirsHtml: string): ParagraphPair[] {
  const mine = blocks(mineHtml)
  const theirs = blocks(theirsHtml)
  const count = Math.max(mine.length, theirs.length)
  const out: ParagraphPair[] = []
  for (let i = 0; i < count; i += 1) {
    const left = mine[i] || ''
    const right = theirs[i] || ''
    if (left === right) continue
    out.push({ mine: left, theirs: right })
  }
  return out
}
