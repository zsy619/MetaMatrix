/** 条 2：目录树/检索结果窗口化辅助。阈值触发懒加载；窗口函数限制 DOM 行数。 */

/** 节点数超过阈值时建议切换高性能懒加载树模式。 */
export const KB_TREE_VIRTUAL_THRESHOLD = 400

/** 检索命中行估算高度（px），用于滚动窗口。 */
export const KB_SEARCH_HIT_ROW_HEIGHT = 56

/** 检索窗口上下多渲几行，减少快速滚动白屏。 */
export const KB_SEARCH_HIT_OVERSCAN = 6

/** 未测量滚动时的默认窗口大小（兼容「显示更多」）。 */
export const KB_SEARCH_HIT_PAGE = 40

export function shouldUseVirtualTree(nodeCount: number): boolean {
  return nodeCount >= KB_TREE_VIRTUAL_THRESHOLD
}

export type VirtualWindow = {
  /** 含 overscan 的起始下标（含）。 */
  start: number
  /** 含 overscan 的结束下标（不含）。 */
  end: number
  /** 顶部占位高度。 */
  offsetY: number
  /** 列表总高度。 */
  totalHeight: number
}

/**
 * 按滚动位置计算可视窗口（条 2）。
 * total=0 时返回空窗；rowHeight/viewport 非法时退回整表。
 */
export function computeVirtualWindow(
  total: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan = KB_SEARCH_HIT_OVERSCAN,
): VirtualWindow {
  const n = Math.max(0, Math.floor(total) || 0)
  const rh = rowHeight > 0 ? rowHeight : KB_SEARCH_HIT_ROW_HEIGHT
  const totalHeight = n * rh
  if (n === 0) {
    return { start: 0, end: 0, offsetY: 0, totalHeight: 0 }
  }
  const vh = viewportHeight > 0 ? viewportHeight : rh * KB_SEARCH_HIT_PAGE
  const st = Math.max(0, scrollTop || 0)
  let start = Math.floor(st / rh) - overscan
  if (start < 0) start = 0
  let end = Math.ceil((st + vh) / rh) + overscan
  if (end > n) end = n
  if (start > end) start = end
  return {
    start,
    end,
    offsetY: start * rh,
    totalHeight,
  }
}

export function sliceVirtualWindow<T>(items: readonly T[], win: VirtualWindow): T[] {
  if (!items.length) return []
  const start = Math.max(0, win.start)
  const end = Math.min(items.length, win.end)
  if (start >= end) return []
  return items.slice(start, end)
}

/** 无滚动容器时：按页窗口（与旧「显示更多」语义一致）。 */
export function pageWindow(total: number, pageSize: number, pages: number): VirtualWindow {
  const size = pageSize > 0 ? pageSize : KB_SEARCH_HIT_PAGE
  const p = pages > 0 ? pages : 1
  const end = Math.min(total, size * p)
  return {
    start: 0,
    end,
    offsetY: 0,
    totalHeight: Math.max(0, total) * KB_SEARCH_HIT_ROW_HEIGHT,
  }
}
