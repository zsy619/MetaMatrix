/**
 * 未知节点的保留与降级。
 *
 * 背景：文档里可能带当前编辑器不认识的组件（更高版本创建的块、被裁掉的插件、
 * 第三方导入的块）。ProseMirror 解析时会把不认识的标签压平成普通段落，
 * 于是「打开 → 改一个字 → 保存」这一轮下来，原块的类型与属性就没了：
 * 锚点（data-block-id）失效、引用指向空白、结构被静默改写。
 *
 * 做法：解析 HTML 前扫一遍 `data-type`，把当前 schema 不认识的类型整体换成
 * 一个已知节点 `rteUnknownBlock`，原始 HTML 存进 `data-rte-raw`：
 *   - 打开时显示占位卡片，作者知道「这里有个当前版本不认识的组件」；
 *   - 保存时原样写回，结构与原文不丢；
 *   - 再次打开时 `rteUnknownBlock` 本身是已知类型，不会被二次改写，往返幂等。
 */

export const RTE_UNKNOWN_BLOCK_TYPE = 'rteUnknownBlock'
export const RTE_UNKNOWN_ORIGIN_ATTR = 'data-origin-type'
export const RTE_UNKNOWN_RAW_ATTR = 'data-rte-raw'

/** ProseMirror schema 的最小结构（只要节点名与 parseDOM 规则）。 */
export type RteSchemaLike = {
  nodes?: Record<string, { spec?: { parseDOM?: readonly ({ tag?: unknown } | undefined)[] } }>
}

export type UnknownBlockRewrite = {
  html: string
  unknownTypes: string[]
}

/** HTML 属性值转义。 */
export function escapeAttrValue(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** 默认解析器：浏览器里用 DOMParser；没有 DOM 时返回 null（不做改写）。 */
export function defaultHtmlParser(): ((html: string) => Document | null) | null {
  if (typeof DOMParser === 'undefined') return null
  return (html: string) => new DOMParser().parseFromString(html, 'text/html')
}

function knownTypeSet(knownTypes: Iterable<string> | null | undefined): Set<string> {
  const out = new Set<string>()
  if (!knownTypes) return out
  for (const name of knownTypes) {
    const value = String(name || '').trim()
    if (value) out.add(value)
  }
  return out
}

/** 归一化类型名：`echarts-block` 与 `echartsBlock` 视为同一个组件。 */
function normalizeTypeName(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[-_\s]/g, '')
}

/** 类型是否已知：精确匹配，或归一化后匹配。 */
function isKnownType(known: Set<string>, type: string): boolean {
  if (!type) return true
  if (known.has(type)) return true
  return known.has(normalizeTypeName(type))
}

/**
 * 从 schema 里收集「文档里可能出现的 data-type 值」。
 *
 * 只比节点名是不够的：有些节点在 DOM 里用的是 kebab-case 的 data-type
 * （例如节点名 `echartsBlock`，DOM 里是 `data-type="echarts-block"`），
 * 所以还要把 parseDOM 规则里出现过的 data-type 一并收进来，
 * 并按「去掉连字符后忽略大小写」做归一化比较。
 */
export function knownDataTypesFromSchema(
  schema: RteSchemaLike | null | undefined,
): Set<string> {
  const out = new Set<string>()
  for (const [name, node] of Object.entries(schema?.nodes ?? {})) {
    out.add(name)
    out.add(normalizeTypeName(name))
    const rules = node?.spec?.parseDOM ?? []
    for (const rule of rules) {
      const tag = typeof rule?.tag === 'string' ? rule.tag : ''
      const matcher = /data-type\s*=\s*["']([^"']+)["']/g
      let matched = matcher.exec(tag)
      while (matched) {
        out.add(matched[1]!)
        out.add(normalizeTypeName(matched[1]!))
        matched = matcher.exec(tag)
      }
    }
  }
  return out
}

/**
 * 找出 HTML 里所有「当前 schema 不认识」的 data-type。
 */
export function collectUnknownTypes(
  html: string,
  knownTypes: Iterable<string> | null | undefined,
  parseHtml?: (html: string) => Document | null,
): string[] {
  const known = knownTypeSet(knownTypes)
  const parse = parseHtml ?? defaultHtmlParser()
  if (!known.size || !html || !parse) return []
  const doc = parse(html)
  if (!doc) return []
  const found: string[] = []
  const seen = new Set<string>()
  doc.body.querySelectorAll('[data-type]').forEach((el) => {
    const type = el.getAttribute('data-type') || ''
    if (!type || type === RTE_UNKNOWN_BLOCK_TYPE) return
    if (isKnownType(known, type)) return
    if (seen.has(type)) return
    seen.add(type)
    found.push(type)
  })
  return found
}

/**
 * 把未知类型的块换成 `rteUnknownBlock` 占位节点，原始 HTML 存进属性。
 *
 * 解析器不可用（无 DOM）时原样返回，行为退化为「不改写」。
 */
export function rewriteUnknownBlocks(
  html: string,
  knownTypes: Iterable<string> | null | undefined,
  parseHtml?: (html: string) => Document | null,
): UnknownBlockRewrite {
  const known = knownTypeSet(knownTypes)
  const parse = parseHtml ?? defaultHtmlParser()
  if (!known.size || !html || !parse) return { html, unknownTypes: [] }
  const doc = parse(html)
  if (!doc) return { html, unknownTypes: [] }
  const unknownTypes: string[] = []
  const seen = new Set<string>()
  const targets = Array.from(doc.body.querySelectorAll('[data-type]'))
  for (const el of targets) {
    const type = el.getAttribute('data-type') || ''
    if (!type || type === RTE_UNKNOWN_BLOCK_TYPE) continue
    if (isKnownType(known, type)) continue
    const outer = el.outerHTML
    const holder = doc.createElement('div')
    holder.setAttribute('data-type', RTE_UNKNOWN_BLOCK_TYPE)
    holder.setAttribute(RTE_UNKNOWN_ORIGIN_ATTR, type)
    holder.setAttribute(RTE_UNKNOWN_RAW_ATTR, outer)
    holder.className = 'rte-unknown-block'
    el.replaceWith(holder)
    if (!seen.has(type)) {
      seen.add(type)
      unknownTypes.push(type)
    }
  }
  if (!unknownTypes.length) return { html, unknownTypes: [] }
  return { html: doc.body.innerHTML, unknownTypes }
}

/** 从已保存的占位节点里取回原始 HTML（导出、排查时用）。 */
export function unknownBlockRaw(html: string, parseHtml?: (html: string) => Document | null): string[] {
  const parse = parseHtml ?? defaultHtmlParser()
  if (!html || !parse) return []
  const doc = parse(html)
  if (!doc) return []
  return Array.from(doc.body.querySelectorAll(`[data-type="${RTE_UNKNOWN_BLOCK_TYPE}"]`))
    .map((el) => el.getAttribute(RTE_UNKNOWN_RAW_ATTR) || '')
    .filter(Boolean)
}

/**
 * 按 ProseMirror schema 改写：schema 里的节点名就是「当前版本认识的组件」。
 */
export function rewriteUnknownBlocksForSchema(
  html: string,
  schema: RteSchemaLike | null | undefined,
  parseHtml?: (html: string) => Document | null,
): UnknownBlockRewrite {
  return rewriteUnknownBlocks(html, knownDataTypesFromSchema(schema), parseHtml)
}
