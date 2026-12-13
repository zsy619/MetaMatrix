/**
 * 侧栏页签轨道（单行横向滚动）的可用性修正。
 *
 * 11 个页签在 1280–1680px 视口下一行放不下：原先只能靠触控板横向手势滚动，
 * 鼠标用户滚轮只会滚动页面，「评论」「相关」这些末尾页签实际点不到。
 * 这里把纵向滚轮转成横向滚动，并根据两端是否还有内容给出渐隐提示。
 */

export type RailEdges = { left: boolean; right: boolean }

/** 仅依赖 scrollLeft/clientWidth/scrollWidth，便于单测。 */
export function railEdgesOf(
  metrics: { scrollLeft: number; clientWidth: number; scrollWidth: number },
  tolerance = 1,
): RailEdges {
  const max = Math.max(0, metrics.scrollWidth - metrics.clientWidth)
  if (max <= tolerance) return { left: false, right: false }
  return {
    left: metrics.scrollLeft > tolerance,
    right: metrics.scrollLeft < max - tolerance,
  }
}

/** 把纵向滚轮增量换算成新的 scrollLeft（限制在 [0, max]）。 */
export function wheelToScrollLeft(current: number, deltaY: number, max: number): number {
  const limit = Math.max(0, max)
  const next = current + deltaY
  if (next < 0) return 0
  if (next > limit) return limit
  return next
}

/**
 * 让 useWheel=true 时接管纵向滚轮：轨道还有余量才拦截，
 * 否则把滚动交还页面（避免「页签滚动到底后整页滚不动」）。
 * 返回是否已拦截。
 */
export function handleRailWheel(
  el: { scrollLeft: number; clientWidth: number; scrollWidth: number },
  deltaX: number,
  deltaY: number,
): { handled: boolean; scrollLeft: number } {
  const max = Math.max(0, el.scrollWidth - el.clientWidth)
  if (max <= 1) return { handled: false, scrollLeft: el.scrollLeft }
  // 横向手势已经由浏览器处理，别抢。
  if (Math.abs(deltaX) >= Math.abs(deltaY)) return { handled: false, scrollLeft: el.scrollLeft }
  const next = wheelToScrollLeft(el.scrollLeft, deltaY, max)
  if (next === el.scrollLeft) return { handled: false, scrollLeft: el.scrollLeft }
  return { handled: true, scrollLeft: next }
}

/**
 * 计算把某个页签完整露出来需要的 scrollLeft（居中优先，两端夹紧）。
 * itemLeft/itemWidth 相对滚动容器内容坐标系（即 offsetLeft/offsetWidth）。
 */
export function revealScrollLeft(
  itemLeft: number,
  itemWidth: number,
  scrollLeft: number,
  clientWidth: number,
  max: number,
): number {
  const limit = Math.max(0, max)
  const leftEdge = scrollLeft
  const rightEdge = scrollLeft + clientWidth
  // 已经在可视区内（留 4px 余量）就不动，避免轻微抖动。
  if (itemLeft >= leftEdge + 4 && itemLeft + itemWidth <= rightEdge - 4) return scrollLeft
  const centered = itemLeft - (clientWidth - itemWidth) / 2
  if (centered < 0) return 0
  if (centered > limit) return limit
  return centered
}
