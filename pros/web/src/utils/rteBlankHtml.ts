/**
 * 判断一份编辑器 HTML 是否等同于「空文档」。
 *
 * 为什么单独抽出来：RichTextEditor 在「空 → 有正文」这一次转换后要重置撤销起点，
 * 否则那条 setContent 会留在历史里，用户按 ⌘Z 就把整篇正文撤没（实测发生过）。
 * 这个判断是那个修复的判据，单独测比挂载整个编辑器便宜得多。
 */
export function isBlankHtml(html: string | null | undefined): boolean {
  if (!html) return true
  const stripped = html
    .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '')
    .replace(/[\s\u00a0]/g, '')
  return stripped === ''
}
