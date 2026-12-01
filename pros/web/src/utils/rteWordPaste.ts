/**
 * Word / WPS 粘贴的结构还原：
 * Word 把列表写成带 `mso-list:lN levelM` 的普通段落，项目符号藏在 `mso-list:Ignore` 的 span 里，
 * 不还原的话粘进来就是一串带「·」「1.」文字的段落。这里在清洗前把它们还原成嵌套的 ul/ol，
 * 并把 MsoTitle / MsoSubtitle 段落映射为标题。纯字符串实现，不依赖 DOM。
 */

type Marker = { text: string; rest: string }

const LIST_ATTR = /mso-list:\s*l(\d+)\s+level(\d+)/i

function removeIgnoreSpan(inner: string): Marker {
  const open = /<span\b[^>]*mso-list:\s*Ignore[^>]*>/i.exec(inner)
  if (!open) return { text: '', rest: inner }
  let depth = 1
  const tag = /<\/?span\b[^>]*>/gi
  tag.lastIndex = open.index + open[0].length
  let end = inner.length
  let m: RegExpExecArray | null
  while ((m = tag.exec(inner))) {
    depth += m[0].startsWith('</') ? -1 : 1
    if (depth === 0) {
      end = m.index + m[0].length
      break
    }
  }
  const markerHtml = inner.slice(open.index, end)
  const text = markerHtml
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|\u00a0/g, '')
    .trim()
  return { text, rest: inner.slice(0, open.index) + inner.slice(end) }
}

const ORDERED_MARKER = /^\(?([0-9]+|[a-zA-Z]|[一二三四五六七八九十]+)[.)、）．]$/

export function isOrderedMarker(text: string): boolean {
  return ORDERED_MARKER.test(text.trim())
}

function orderedStart(text: string): number {
  const n = Number(/^\(?(\d+)/.exec(text)?.[1])
  return Number.isFinite(n) && n > 0 ? n : 1
}

type Item = { level: number; ordered: boolean; start: number; html: string }

function renderItems(items: Item[]): string {
  let out = ''
  const stack: { ordered: boolean }[] = []
  let liOpen = false
  const closeTo = (depth: number) => {
    while (stack.length > depth) {
      out += `${liOpen ? '</li>' : ''}</${stack.pop()!.ordered ? 'ol' : 'ul'}>`
      liOpen = stack.length > 0
    }
  }
  for (const item of items) {
    const level = Math.max(1, item.level)
    closeTo(Math.min(stack.length, level))
    while (stack.length < level) {
      const first = stack.length === level - 1
      const tag = first && item.ordered ? 'ol' : first ? 'ul' : 'ul'
      const startAttr = tag === 'ol' && item.start > 1 ? ` start="${item.start}"` : ''
      out += `<${tag}${startAttr}>`
      stack.push({ ordered: tag === 'ol' })
      if (stack.length < level) {
        out += '<li>'
        liOpen = true
      } else liOpen = false
    }
    if (liOpen) out += '</li>'
    out += `<li>${item.html}`
    liOpen = true
  }
  closeTo(0)
  return out
}

const TITLE_CLASS: Record<string, string> = { msotitle: 'h1', msosubtitle: 'h2' }

export function convertWordPaste(html: string): string {
  if (!/mso-list:|Mso(Title|Subtitle)/i.test(html)) return html
  const para = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi
  let out = ''
  let cursor = 0
  let run: Item[] = []
  let runEnd = 0
  const flush = () => {
    if (run.length) out += renderItems(run)
    run = []
  }
  let m: RegExpExecArray | null
  while ((m = para.exec(html))) {
    const attrs = m[1] || ''
    const list = LIST_ATTR.exec(attrs)
    if (list) {
      const between = html.slice(runEnd || cursor, m.index)
      if (run.length && between.trim()) flush()
      if (!run.length) out += html.slice(cursor, m.index)
      const { text, rest } = removeIgnoreSpan(m[2] || '')
      run.push({
        level: Number(list[2]),
        ordered: isOrderedMarker(text),
        start: orderedStart(text),
        html: rest.replace(/<!\[[^\]]*\]>/g, '').trim(),
      })
      cursor = runEnd = m.index + m[0].length
      continue
    }
    flush()
    out += html.slice(cursor, m.index)
    const cls = /class\s*=\s*["']?(Mso\w+)/i.exec(attrs)?.[1]?.toLowerCase()
    const heading = cls ? TITLE_CLASS[cls] : undefined
    out += heading ? `<${heading}>${m[2]}</${heading}>` : m[0]
    cursor = runEnd = m.index + m[0].length
  }
  flush()
  return out + html.slice(cursor)
}
