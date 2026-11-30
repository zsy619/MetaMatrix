/**
 * 分享页正文净化。
 *
 * 分享页用 `v-html` 直出正文 HTML，而正文来自用户输入（含粘贴、导入、协同编辑），
 * 一旦正文里带 `<script>` / `on*` 事件 / `javascript:` 协议，
 * 任何拿到分享链接的人都能在分享页执行脚本。
 *
 * 这里是**纯字符串**实现（不依赖 DOM），原因有二：
 *   1. 分享页在浏览器里跑，但同一份净化逻辑要能在 node 环境里被单测覆盖；
 *   2. 编辑器产出的 HTML 是我们自己生成的，结构可控，不需要通用 HTML 解析器。
 *
 * 已知限制：标签扫描按 `<...>` 切分，属性值里带 `>` 的畸形 HTML 会被截断
 * （截断只会让内容更少，不会放过危险内容）。
 */

/** 直接丢弃的标签（带内容或不带内容都丢）。 */
const DANGEROUS_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'svg',
  'math',
  'noscript',
  'template',
])

/** 危险 URL 协议（大小写、空格、控制字符都算）。 */
const DANGEROUS_URL = /^\s*(javascript|vbscript|data)\s*:/i
/** data: 只拦 text/html 这种能执行脚本的类型。 */
const DANGEROUS_DATA_URL = /^\s*data\s*:\s*text\/html/i

/** 这些属性无论取值如何都丢（能引入新文档 / 新行为）。 */
const DROPPED_ATTRS = new Set(['srcdoc', 'formaction', 'xlink:href', 'ping'])

type AttrToken = { name: string; value: string | null }

/** 解析一段属性串（`name="v" name2='v2' name3`）。 */
function parseAttrs(raw: string): AttrToken[] {
  const out: AttrToken[] = []
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw))) {
    const name = match[1]!
    const value = match[3] ?? match[4] ?? match[5] ?? null
    out.push({ name, value })
  }
  return out
}

/** 属性是否危险。 */
function isDangerousAttr(attr: AttrToken): boolean {
  const name = attr.name.toLowerCase()
  // 任何 on* 事件属性（onclick / onerror / onload …）。
  if (name.startsWith('on')) return true
  if (DROPPED_ATTRS.has(name)) return true
  if (attr.value == null) return false
  // 去掉控制字符后再判协议，避免 `java\0script:` 这类绕过。
  const value = attr.value.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (DANGEROUS_DATA_URL.test(value)) return true
  if (DANGEROUS_URL.test(value)) return true
  // 老 IE 的 CSS expression。
  if (name === 'style' && /expression\s*\(/i.test(value)) return true
  return false
}

/** 重建属性串。 */
function renderAttrs(attrs: AttrToken[]): string {
  let out = ''
  for (const attr of attrs) {
    if (isDangerousAttr(attr)) continue
    if (attr.value == null) {
      out += ` ${attr.name}`
      continue
    }
    const escaped = attr.value.replace(/"/g, '&quot;')
    out += ` ${attr.name}="${escaped}"`
  }
  return out
}

/** 去掉注释（条件注释里也可能藏脚本）。 */
function stripComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '')
}

/** 丢掉带内容的危险标签（`<script>…</script>` 这类）。 */
function stripDangerousBlocks(html: string): string {
  let out = html
  for (const tag of DANGEROUS_TAGS) {
    // 成对标签（含内容）。
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '')
    // 自闭合 / 落单的标签。
    out = out.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi'), '')
  }
  return out
}

/**
 * 净化分享页正文。
 *
 * @param html 原始正文 HTML
 * @returns 可安全 `v-html` 的 HTML
 */
export function sanitizeShareHtml(html: string | null | undefined): string {
  if (!html) return ''
  let out = stripComments(String(html))
  out = stripDangerousBlocks(out)
  out = out.replace(/<[^>]*>/g, (raw) => {
    const match = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)(\/?)>$/.exec(raw)
    if (!match) return ''
    const closing = match[1] === '/'
    const tag = match[2]!
    if (DANGEROUS_TAGS.has(tag.toLowerCase())) return ''
    if (closing) return `</${tag}>`
    const attrs = renderAttrs(parseAttrs(match[3] || ''))
    const selfClose = match[4] === '/'
    return `<${tag}${attrs}${selfClose ? ' />' : ''}>`
  })
  return out
}
