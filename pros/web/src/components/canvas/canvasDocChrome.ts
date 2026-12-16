/**
 * 画布文档外壳（标题 / 副标题 / 页脚）的统一取值。
 *
 * 84 个模板各自渲染自己的标题，字段名还不一样：
 * 有的 `title`、有的 `titleText`，副标题有 `subtitle` / `description` / `desc`。
 * 外壳要统一补齐缺失的部分，就得先把这些字段读出来。
 */

export interface CanvasDocChrome {
  title: string
  subtitle: string
  footer: string
}

function pick(doc: Record<string, unknown> | null, keys: string[]): string {
  if (!doc) return ''
  for (const key of keys) {
    const value = doc[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

/** 从画布文档里读出标题 / 副标题 / 页脚。 */
export function readDocChrome(doc: unknown): CanvasDocChrome {
  const record = (doc ?? null) as Record<string, unknown> | null
  return {
    title: pick(record, ['title', 'titleText', 'name', 'heading']),
    subtitle: pick(record, ['subtitle', 'subTitle', 'description', 'desc', 'tagline']),
    footer: pick(record, ['footer', 'footerNote', 'note', 'remark', 'footnote']),
  }
}

/**
 * 模板是不是自己画了标题。
 * 判据：模板里有一个标题元素，文字和文档标题一致 → 算自带标题，外壳不再重复画。
 */
export function detectOwnTitle(root: HTMLElement | null, title: string): boolean {
  if (!root || !title) return false
  const nodes = Array.from(root.querySelectorAll('h1, h2, [data-cv-title]'))
  const target = title.trim()
  return nodes.some((node) => {
    const text = (node.textContent || '').trim()
    // 完全一致，或模板在标题后面加了后缀（如「XX · MVP」）→ 都算自带标题。
    return text === target || text.includes(target)
  })
}

/**
 * 模板是不是自己画了页脚。
 * 判据：模板里有一段文字和页脚内容一致。
 */
export function detectOwnFooter(root: HTMLElement | null, footer: string): boolean {
  if (!root || !footer) return false
  const nodes = Array.from(root.querySelectorAll('[data-cv-footer], footer, .cv-foot, [class*="foot"]'))
  return nodes.some((node) => (node.textContent || '').includes(footer))
}
