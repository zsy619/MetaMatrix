import { scrollWithinContainer } from './rteScrollWithin'
// 条 062：引用高亮精确到字符区间。
//
// ── 问题 ──────────────────────────────────────────────────────────
//
// AI 回答里的引用带 `citation.start/end`（原句在**正文纯文本**里的字符偏移），
// `AiPanel.openSource` 也把它拼进了 URL（`?from=&to=`）。
// 但文档页只消费 `?block=` 和 `?quote=`，做法是「找到那个块 → 整块闪一下」。
//
// 长段落里整块高亮等于没定位：用户看不出到底引的是哪一句。
//
// ── 做法 ──────────────────────────────────────────────────────────
//
// 把 DOM 里的文本节点按顺序串起来，用「纯文本字符偏移」定位到具体的 Range，
// 再用 **CSS Custom Highlight API** 画高亮 —— 它不修改 DOM，
// 因此不会和 ProseMirror 的渲染打架（包裹 <mark> 会被 PM 重绘掉）。
//
// 浏览器不支持 Highlight API 时退回「滚动到起点所在元素」，
// 至少把视线带到正确位置（与旧行为一致，不低于现状）。

/** 正文容器里参与计数、且可被高亮的文本节点。 */
export function collectTextNodes(root: Node | null): Text[] {
  if (!root) return []
  const out: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const text = node as Text
    const parent = text.parentElement
    // 跳过脚本样式等不可见内容，它们的文字不该占用偏移量。
    const tag = parent?.tagName
    if (tag !== 'SCRIPT' && tag !== 'STYLE' && tag !== 'NOSCRIPT' && (text.data ?? '') !== '') {
      out.push(text)
    }
    node = walker.nextNode()
  }
  return out
}

/**
 * 按纯文本字符偏移，在容器内定位一个 Range。
 *
 * @param root  正文容器
 * @param start 起始偏移（含）
 * @param end   结束偏移（不含）
 * @returns 定位不到的区间返回 null（调用方退回块级定位）
 */
export function locateRangeByOffset(
  root: Node | null,
  start: number,
  end: number,
): Range | null {
  if (!root) return null
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const from = Math.max(0, Math.trunc(start))
  const to = Math.max(from, Math.trunc(end))
  if (to <= from) return null

  const nodes = collectTextNodes(root)
  if (!nodes.length) return null

  const startPoint = pointAtOffset(nodes, from)
  if (!startPoint) return null
  const endPoint = pointAtOffset(nodes, to)
  // 末尾偏移可能正好落在最后一个节点之后：用「末尾节点末端」兜底。
  const endNode = endPoint ?? endOfLastUsableNode(nodes, from)
  if (!endNode) return null

  try {
    const range = document.createRange()
    range.setStart(startPoint.node, startPoint.offset)
    // 结束点必须不早于起点，否则 setEnd 会抛错。
    if (endNode.node === startPoint.node) {
      range.setEnd(endNode.node, Math.max(endNode.offset, startPoint.offset))
    } else {
      range.setEnd(endNode.node, endNode.offset)
    }
    return range
  } catch {
    return null
  }
}

/** 在节点串里找到全局偏移 offset 对应的 (文本节点, 节点内偏移)。 */
function pointAtOffset(
  nodes: Text[],
  offset: number,
): { node: Text; offset: number } | null {
  let acc = 0
  for (const node of nodes) {
    const len = node.data.length
    if (offset < acc + len) {
      return { node, offset: offset - acc }
    }
    // 偏移正好落在节点末尾：归到「下一个节点开头」更符合直觉；
    // 若已是最后一个节点，则归到它自己的末尾。
    if (offset === acc + len) {
      return { node, offset: len }
    }
    acc += len
  }
  return null
}

/** 取最后一个「起点之后」的节点的末尾，用于结束偏移越界的兜底。 */
function endOfLastUsableNode(
  nodes: Text[],
  from: number,
): { node: Text; offset: number } | null {
  let acc = 0
  for (const node of nodes) {
    const len = node.data.length
    if (acc + len > from) {
      return { node, offset: len }
    }
    acc += len
  }
  return null
}

/** CSS Custom Highlight 的注册名。 */
export const CITATION_HIGHLIGHT_NAME = 'kb-citation'

/** 判断当前环境是否支持 CSS Custom Highlight API。 */
export function supportsHighlightApi(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'
}

/**
 * 画出引用高亮并滚动到它。
 *
 * @returns 是否完成了「字符级」高亮（false 表示只做了滚动兜底）
 */
export function highlightCitationRange(range: Range | null): boolean {
  if (!range) return false
  const el = range.startContainer.parentElement
  if (supportsHighlightApi()) {
    try {
      const highlight = new Highlight(range)
      CSS.highlights.set(CITATION_HIGHLIGHT_NAME, highlight)
    } catch {
      // 构造失败就走下面的滚动兜底
    }
  }
  // 无论是否画上高亮，都要把视线带到目标位置。
  try {
    const rect = range.getBoundingClientRect()
    const visible = rect && (rect.width > 0 || rect.height > 0)
    if (visible) {
      const scroller = el?.closest('.doc-body, .ProseMirror, .editor-content') ?? null
      void scroller
      scrollWithinContainer(el, 'center', 'smooth')
    } else {
      scrollWithinContainer(el, 'center', 'smooth')
    }
  } catch {
    /* 忽略滚动失败 */
  }
  return supportsHighlightApi()
}

/** 清掉引用高亮（切换文档 / 卸载时调用，避免高亮残留到别的文档）。 */
export function clearCitationHighlight(): void {
  if (!supportsHighlightApi()) return
  try {
    CSS.highlights.delete(CITATION_HIGHLIGHT_NAME)
  } catch {
    /* 忽略 */
  }
}

/** 从路由 query 里解析字符区间；非法值返回 null。 */
export function parseCitationRange(
  rawFrom: unknown,
  rawTo: unknown,
): { start: number; end: number } | null {
  const start = Number(Array.isArray(rawFrom) ? rawFrom[0] : rawFrom)
  const end = Number(Array.isArray(rawTo) ? rawTo[0] : rawTo)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const from = Math.max(0, Math.trunc(start))
  const to = Math.max(0, Math.trunc(end))
  if (to <= from) return null
  return { start: from, end: to }
}