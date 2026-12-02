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
  opts: { hideComments?: boolean; selectionOnly?: boolean },
): string {
  const picked = opts.selectionOnly && selectionHtml.trim() ? selectionHtml : fullHtml
  return opts.hideComments ? stripCommentAnchors(picked) : picked
}
