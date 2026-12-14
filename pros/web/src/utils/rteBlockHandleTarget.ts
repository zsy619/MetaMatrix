/**
 * 块手柄的目标判定（清单 017 的第一刀）。
 *
 * 原来只做一件事：从上到下找第一个「Y 落在块矩形内」的顶层块。
 * 两个副作用：
 *   1. 块与块之间有 margin / 空段落时，指针落在缝里 → 手柄整个消失；
 *   2. 浮层或负 margin 让矩形重叠时，拿到的是「文档里靠前」的那个，而不是「离指针最近」的；
 *   3. 一块里嵌套列表时无法区分，只能拿到外层块（真正的嵌套打分需要拖拽支持子节点，
 *      本条先不碰拖拽语义，只把「选谁」这件事做对）。
 *
 * 这里把判定抽成纯函数：先按「包含指针」筛，再看面积更小的优先，
 * 都不包含时按垂直距离取最近的一个（带阈值），避免缝隙里手柄闪断。
 */

export type BlockCandidate = {
  index: number
  top: number
  bottom: number
  left: number
  right: number
}

/** 距离块矩形多少像素以内仍然认为「指向这个块」（覆盖 margin 缝）。 */
export const BLOCK_HANDLE_GAP_TOLERANCE = 8

function verticalDistance(c: BlockCandidate, y: number): number {
  if (y < c.top) return c.top - y
  if (y > c.bottom) return y - c.bottom
  return 0
}

/**
 * 选出指针指向的块。返回 null 表示「离所有块都太远」。
 *
 * 包含优先 → 面积小优先（嵌套/重叠时取更内层的那个）→ 否则最近且不超过容差。
 */
export function pickBlockHandleTarget(
  candidates: BlockCandidate[],
  pointer: { x: number; y: number },
  tolerance = BLOCK_HANDLE_GAP_TOLERANCE,
): BlockCandidate | null {
  if (!candidates.length) return null
  const inside = candidates.filter(
    (c) => pointer.y >= c.top && pointer.y <= c.bottom && pointer.x >= c.left && pointer.x <= c.right,
  )
  if (inside.length) {
    return inside.reduce((best, cur) => {
      const areaBest = (best.bottom - best.top) * (best.right - best.left)
      const areaCur = (cur.bottom - cur.top) * (cur.right - cur.left)
      return areaCur < areaBest ? cur : best
    })
  }
  // 缝隙 / 块外：取垂直最近的，但太远就不显示，避免手柄跟着鼠标乱跑。
  let best: BlockCandidate | null = null
  let bestDist = Number.POSITIVE_INFINITY
  for (const c of candidates) {
    const d = verticalDistance(c, pointer.y)
    if (d < bestDist) {
      bestDist = d
      best = c
    }
  }
  if (!best || bestDist > tolerance) return null
  return best
}
