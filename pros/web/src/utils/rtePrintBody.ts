/** 打印正文：去掉评论锚点外壳，可选只保留选区 HTML。 */

export function stripCommentAnchors(html: string): string {
  return String(html || '').replace(
    /<span\b[^>]*\brte-comment-anchor\b[^>]*>([\s\S]*?)<\/span>/gi,
    '$1',
  )
}

export function composePrintBody(
  fullHtml: string,
  selectionHtml: string,
  opts: { hideComments?: boolean; selectionOnly?: boolean; captionToc?: boolean },
): string {
  let picked = opts.selectionOnly && selectionHtml.trim() ? selectionHtml : fullHtml
  if (opts.hideComments) picked = stripCommentAnchors(picked)
  if (opts.captionToc) {
    const toc = captionTocHtml(collectCaptions(picked))
    if (toc) picked = toc + picked
  }
  return picked
}

export type PrintCaption = { kind: '图' | '表' | '公式'; text: string }

function captionText(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
}

/** 收集图题、表题和公式说明，供打印目录使用。 */
export function collectCaptions(html: string): PrintCaption[] {
  const out: PrintCaption[] = []
  const take = (re: RegExp, kind: PrintCaption['kind']) => {
    for (const match of String(html || '').matchAll(re)) {
      const text = captionText(match[1] || '')
      if (text) out.push({ kind, text })
    }
  }
  take(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi, '图')
  take(/<caption\b[^>]*>([\s\S]*?)<\/caption>/gi, '表')
  take(/<p\b[^>]*class="[^"]*rte-formula[^"]*"[^>]*>([\s\S]*?)<\/p>/gi, '公式')
  return out
}

function escapeCaption(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] || ch)
}

export function captionTocHtml(items: PrintCaption[]): string {
  if (!items.length) return ''
  const lis = items.map((item) => `<li>${item.kind} ${escapeCaption(item.text)}</li>`).join('')
  return `<nav class="rte-print-captions"><p>图表目录</p><ol>${lis}</ol></nav>`
}
