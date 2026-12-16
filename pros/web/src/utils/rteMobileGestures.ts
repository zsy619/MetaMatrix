/**
 * 移动端手势：长按、双指缩放。
 *
 * 飞书在窄屏上靠「长按选中块」和「双指缩放」操作，桌面端没有这两件事，
 * 窄屏就只能用底部浮动条兜底，体验差一截。这里把判定逻辑抽成纯函数，
 * 便于单测；真正的事件绑定在 `components/rte/composables/useMobileGestures.ts`。
 */

/** 长按判定时长（毫秒）。 */
export const LONG_PRESS_MS = 480
/** 长按期间允许的抖动（像素）。超过就当成滚动/拖动，取消长按。 */
export const MOVE_TOLERANCE_PX = 12

export type TouchPoint = { x: number; y: number }

/** 两点距离。 */
export function touchDistance(a: TouchPoint, b: TouchPoint): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.sqrt(dx * dx + dy * dy)
}

/** 是否移动超出了长按允许的抖动范围。 */
export function movedBeyond(
  start: TouchPoint,
  current: TouchPoint,
  tolerance: number = MOVE_TOLERANCE_PX,
): boolean {
  return touchDistance(start, current) > tolerance
}

/**
 * 双指缩放后的目标倍率。
 *
 * @param startZoom  开始时的缩放倍率
 * @param startGap   开始时两指距离
 * @param currentGap 当前两指距离
 * @param presets    可选的缩放档位（取最接近的一档）
 */
export function pinchZoom(
  startZoom: number,
  startGap: number,
  currentGap: number,
  presets: readonly number[],
): number {
  if (!presets.length) return startZoom
  if (!Number.isFinite(startGap) || startGap <= 0) return startZoom
  const ratio = currentGap / startGap
  if (!Number.isFinite(ratio) || ratio <= 0) return startZoom
  const target = startZoom * ratio
  let best = presets[0]!
  let bestDiff = Math.abs(best - target)
  for (const preset of presets) {
    const diff = Math.abs(preset - target)
    if (diff < bestDiff) {
      best = preset
      bestDiff = diff
    }
  }
  return best
}

/**
 * 命中哪个顶层块。
 *
 * @param blocks 顶层块元素（按文档顺序）
 * @param x      触点横坐标（视口坐标）
 * @param y      触点纵坐标（视口坐标）
 * @returns 命中的块下标；没命中返回 -1
 */
export function blockIndexAtPoint(blocks: readonly HTMLElement[], x: number, y: number): number {
  for (let i = 0; i < blocks.length; i += 1) {
    const el = blocks[i]!
    const rect = el.getBoundingClientRect()
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return i
  }
  return -1
}
