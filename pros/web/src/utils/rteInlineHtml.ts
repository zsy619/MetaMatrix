/**
 * 行内 HTML 白名单（Markdown 预览 1:1 保真的基础）。
 *
 * 编辑器里的字号 / 字体 / 颜色 / 高亮都是行内 span 样式，
 * 标准 Markdown 表达不了，导出成 Markdown 会丢 —— 预览自然就和正文对不上。
 * 这里允许 **一小撮** 行内标签与样式属性原样穿过 Markdown 管线，
 * 让「正文 → Markdown 源码 → 预览」这一圈跑完仍然长得一样。
 *
 * 安全边界（很重要，不能放宽）：
 * - 只放行固定的行内标签：span / u / mark / sub / sup / br；
 * - 只放行固定的 style 属性：字号、字体、颜色、高亮底色、对齐、字重、字间距；
 *   （background-color 不放行：TipTap 的 Color 扩展按 `style*="color"` 匹配，
 *    带 background-color 的 span 会被误当成文字颜色）；
 * - 属性值禁止 url() / expression() / javascript: / 注释 / 实体编码；
 * - 不放行任何 href / src / on* 事件。
 */

/** 允许穿过 Markdown 管线的行内标签。 */
export const SAFE_INLINE_TAGS = ['span', 'u', 'mark', 'sub', 'sup'] as const

/** 允许出现在 style 里的属性。 */
export const SAFE_INLINE_STYLE_PROPS = [
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'color',
  'text-align',
  'text-decoration',
  'letter-spacing',
  'line-height',
] as const

const SAFE_VALUE = /^[a-zA-Z0-9#%.,()'"\-_/\s]+$/
const DANGEROUS = /(url\s*\(|expression\s*\(|javascript\s*:|@import|\/\*|&#)/i

/** 单条 style 声明是否安全。 */
function safeStyleValue(value: string): boolean {
  const v = value.trim()
  if (!v || v.length > 120) return false
  if (DANGEROUS.test(v)) return false
  return SAFE_VALUE.test(v)
}

/**
 * 过滤 style 字符串，只保留白名单属性。
 * 返回空串表示没有可保留的样式。
 */
export function sanitizeInlineStyle(css: string): string {
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of String(css || '').split(';')) {
    const idx = part.indexOf(':')
    if (idx <= 0) continue
    const prop = part.slice(0, idx).trim().toLowerCase()
    const value = part.slice(idx + 1)
    if (!(SAFE_INLINE_STYLE_PROPS as readonly string[]).includes(prop)) continue
    if (seen.has(prop)) continue
    if (!safeStyleValue(value)) continue
    seen.add(prop)
    out.push(`${prop}: ${value.trim()}`)
  }
  return out.join('; ')
}

/**
 * 解析并消毒一个行内标签。
 * 返回可安全插入的 HTML 片段，不安全返回 null。
 */
export function sanitizeInlineTag(tag: string, attrText: string): string | null {
  const name = String(tag || '').trim().toLowerCase()
  if (name === 'br') return '<br />'
  if (!(SAFE_INLINE_TAGS as readonly string[]).includes(name)) return null

  // 只认 style，其余属性（href / src / on* / class）一律丢弃
  const styleMatch = /style\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrText || '')
  const rawStyle = styleMatch ? styleMatch[2] ?? styleMatch[3] ?? '' : ''
  const style = sanitizeInlineStyle(rawStyle)
  const attrs = style ? ` style="${style.replace(/"/g, '&quot;')}"` : ''
  return `<${name}${attrs}>`
}

/** 关闭标签是否安全。 */
export function isSafeInlineCloseTag(tag: string): boolean {
  const name = String(tag || '').trim().toLowerCase()
  return (SAFE_INLINE_TAGS as readonly string[]).includes(name)
}

export type InlineHtmlMatch = {
  /** 可安全插入的 HTML 片段 */
  html: string
  /** 消费到的字符位置（不含） */
  end: number
}

/**
 * 在 text[start] 处尝试匹配一个安全的行内标签。
 * 命中返回片段与结束位置，未命中返回 null。
 */
export function matchInlineHtml(text: string, start: number): InlineHtmlMatch | null {
  if (text[start] !== '<') return null
  const open = /^<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/.exec(text.slice(start))
  if (open) {
    const tag = open[1] || ''
    if (tag.toLowerCase() === 'br') {
      const html = sanitizeInlineTag('br', '')
      return html ? { html, end: start + open[0].length } : null
    }
    const html = sanitizeInlineTag(tag, open[2] || '')
    return html ? { html, end: start + open[0].length } : null
  }
  const close = /^<\/([a-zA-Z][a-zA-Z0-9]*)\s*>/.exec(text.slice(start))
  if (close && isSafeInlineCloseTag(close[1] || '')) {
    return { html: `</${(close[1] || '').toLowerCase()}>`, end: start + close[0].length }
  }
  return null
}
