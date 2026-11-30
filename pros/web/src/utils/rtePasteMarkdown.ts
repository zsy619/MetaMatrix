/**
 * 粘贴时「要不要按 Markdown 解析」的判定。
 *
 * 背景：从网页、飞书、Notion、Word 等带富文本的地方复制，剪贴板里同时有
 * text/plain 和 text/html。只要判定里简单写「有 HTML 就走富文本」，
 * Markdown 源码就会被原样贴成一段行文本 —— 这正是「粘贴还是没解析」的根因。
 *
 * 这里的策略：
 * - 纯文本没有 Markdown 特征 → 一律按原样（普通富文本粘贴不受影响）；
 * - 纯文本有 Markdown 特征 → 优先按 Markdown 解析，除非 HTML 里带着
 *   图片 / 表格 / 媒体这类「Markdown 文本表达不了」的结构。
 */

/** 归一化换行。 */
function normalize(text: string): string {
  return (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

/**
 * Markdown 特征打分。
 * 命中越多越像 Markdown：标题 / 引用 / 表格分隔行权重高，列表项权重低。
 */
export function markdownHits(text: string): number {
  const t = normalize(text)
  if (!t.trim()) return 0
  const lines = t.split('\n').filter((l) => l.trim())
  let hits = 0
  for (const line of lines.slice(0, 80)) {
    if (/^#{1,6}\s+\S/.test(line)) hits += 2
    else if (/^\s*[-*+]\s+\[[ xX]\]\s/.test(line)) hits += 2
    else if (/^[-*+]\s+\S/.test(line)) hits += 1
    else if (/^\d+\.\s+\S/.test(line)) hits += 1
    else if (/^>\s+\S/.test(line)) hits += 1
    else if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line)) hits += 3
    else if (/^\s*\|.*\|\s*$/.test(line)) hits += 1
    else if (/^```/.test(line)) hits += 2
    else if (/\*\*[^*]+\*\*/.test(line) || /__[^_]+__/.test(line)) hits += 1
    else if (/\[[^\]]+\]\(https?:[^)]+\)/.test(line)) hits += 1
  }
  return hits
}

/** 粗判纯文本是否为 Markdown（标题 / 列表 / 引用 / 代码 / 链接）。 */
export function looksLikeMarkdown(text: string): boolean {
  return markdownHits(text) >= 2
}

/** HTML 里是否有 Markdown 文本表达不了的结构（图片 / 表格 / 媒体）。 */
function htmlHasRichOnlyStructures(html: string): boolean {
  return /<(img|table|tbody|thead|video|audio|iframe|svg|canvas)\b/i.test(html)
}

/** 比较两段文本，忽略空白与全角标点的差异。 */
function sameText(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, '').replace(/[>＞]/g, '').trim()
  if (!norm(a) || !norm(b)) return false
  return norm(a) === norm(b)
}

/** HTML 渲染出来的纯文本。 */
function htmlText(html: string): string {
  if (typeof document === 'undefined') return ''
  const tmp = document.createElement('div')
  tmp.innerHTML = html
  return tmp.textContent || tmp.innerText || ''
}

export interface PasteDecision {
  /** 是否按 Markdown 解析后插入。 */
  asMarkdown: boolean
  /** 命中的 Markdown 特征分。 */
  hits: number
  /** 判定理由，便于提示与调试。 */
  reason: 'empty' | 'not-markdown' | 'plain-only' | 'html-wrapper' | 'rich-only-structures' | 'strong-markdown'
}

/**
 * 粘贴判定。
 *
 * - `plain` 剪贴板纯文本，`html` 剪贴板富文本（可空）。
 */
export function decidePasteFormat(plain: string, html: string): PasteDecision {
  const text = normalize(plain)
  if (!text.trim()) return { asMarkdown: false, hits: 0, reason: 'empty' }
  const hits = markdownHits(text)
  if (hits < 2) return { asMarkdown: false, hits, reason: 'not-markdown' }
  const richHtml = (html || '').trim()
  if (!richHtml) return { asMarkdown: true, hits, reason: 'plain-only' }
  /*
   * 强 Markdown 特征（标题 / 表格 / 代码围栏 / 任务项）→ 即使剪贴板带 HTML 也按 Markdown 解析。
   * 这是"粘一段 Markdown 清单"的主场景：多数复制来源会附带一层 HTML 包装，
   * 以前正是在这里被当成富文本，Markdown 源码原样落成行文本。
   */
  if (hits >= 3) return { asMarkdown: true, hits, reason: 'strong-markdown' }
  // HTML 只是纯文本的包装（渲染文本与纯文本一致）→ 按 Markdown 解析。
  if (sameText(htmlText(richHtml), text)) {
    return { asMarkdown: true, hits, reason: 'html-wrapper' }
  }
  // 图片 / 表格 / 媒体：Markdown 文本里没有这些信息，特征又不够强 → 保留富文本更安全。
  if (htmlHasRichOnlyStructures(richHtml)) {
    return { asMarkdown: false, hits, reason: 'rich-only-structures' }
  }
  return { asMarkdown: false, hits, reason: 'not-markdown' }
}

/** 判定结果的提示文案。 */
export function describePasteDecision(decision: PasteDecision): string {
  if (!decision.asMarkdown) return ''
  const parts: string[] = []
  if (decision.hits) parts.push(`Markdown 特征 ${decision.hits}`)
  return parts.length ? `已按 Markdown 解析（${parts.join(' · ')}）` : '已按 Markdown 解析'
}
