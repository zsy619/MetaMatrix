/**
 * 块手柄的嵌套打分（清单 017）。
 *
 * 原来的判定只看「指针 Y 落在哪个顶层块矩形内」，于是：
 *   - 指针落在列表项里 → 抓到外层列表块（「列表项内误抓父块」）；
 *   - 指针落在块间 margin 缝里 → 手柄闪断。
 *
 * 这里改成 tiptap DragHandle nested 那套思路：先收集**所有**候选块
 * （顶层与嵌套都收），再按「深度 + 容器类型 + 指针到块边界的距离」打分，
 * 取分最高的那个。
 *
 * 关键约定：
 *   - 深度越深（越内层）分越高 —— 指针在列表项里就该拿列表项，不是外层列表；
 *   - 容器类型在白名单里（`allowedContainers`）才允许成为嵌套候选，
 *     否则引用块 / 代码块内部不生成手柄，避免误触；
 *   - 指针到块边界的距离越近分越高（`edgeDetection` 的简化版：中心区域降权）。
 */

export type NestedBlockCandidate = {
  /** 在候选列表里的序号。 */
  index: number
  /** 嵌套深度：0 = 顶层块。 */
  depth: number
  /** 所在容器的节点类型名（顶层块本身用自己的类型）。 */
  containerType: string
  /** 块自身的节点类型名。 */
  type: string
  top: number
  bottom: number
  left: number
  right: number
}

export type BlockScoreOptions = {
  /**
   * 允许作为嵌套候选的容器类型白名单。
   * 空数组表示「不启用嵌套候选」——只有顶层块能被选中。
   */
  allowedContainers?: string[]
  /** 边缘检测：指针离块边缘越近分越高。 */
  edgeDetection?: 'left' | 'right' | 'both' | 'none'
}

const BASE_SCORE = 1000

/** 垂直/水平方向上指针落在候选块内吗。 */
function contains(c: NestedBlockCandidate, x: number, y: number): boolean {
  return y >= c.top && y <= c.bottom && x >= c.left && x <= c.right
}

/** 指针到块矩形边缘的最近距离（px）。 */
function edgeDistance(c: NestedBlockCandidate, x: number, y: number): number {
  const dl = Math.abs(x - c.left)
  const dr = Math.abs(c.right - x)
  const dt = Math.abs(y - c.top)
  const db = Math.abs(c.bottom - y)
  const horizontal = Math.min(dl, dr)
  const vertical = Math.min(dt, db)
  return Math.min(horizontal, vertical)
}

/**
 * 给一个候选打分。分数越高越该被选中。
 *
 * 结构：
 *   基础分 1000
 *   + 深度加权（越深越高，但每层只加一点，避免深层候选压过外层）
 *   + 边缘距离加权（指针贴边时更该判给这一块）
 *   - 不在白名单里的容器直接不可选（返回 -1）
 */
export function scoreBlockCandidate(
  c: NestedBlockCandidate,
  pointer: { x: number; y: number },
  options: BlockScoreOptions = {},
): number {
  const allowed = options.allowedContainers ?? []
  // 顶层块永远可选；嵌套块要求其容器类型在白名单里。
  if (c.depth > 0 && allowed.length > 0 && !allowed.includes(c.containerType)) {
    return -1
  }
  if (c.depth > 0 && allowed.length === 0) {
    return -1
  }
  if (!contains(c, pointer.x, pointer.y)) {
    // 不包含指针的候选只在「缝隙兜底」时参与，这里给一个很低的分。
    return -Infinity
  }
  let score = BASE_SCORE
  // 深度加权：内层优先。列表项（depth 1）压过外层列表（depth 0）。
  score += c.depth * 120
  // 边缘加权：指针越贴边，越确信用户指的是这一块。
  const dist = edgeDistance(c, pointer.x, pointer.y)
  score += Math.max(0, 40 - dist)
  // 容器类型微调：容器越窄（越像列表 / 引用）越倾向选内层。
  const width = Math.max(1, c.right - c.left)
  if (c.depth > 0 && width < 320) score += 30
  return score
}

/**
 * 从候选里挑出应该被选中的块。
 *
 * 返回 null 表示没有合适的候选（离所有块都太远）。
 */
export function pickScoredBlock(
  candidates: NestedBlockCandidate[],
  pointer: { x: number; y: number },
  options: BlockScoreOptions = {},
): NestedBlockCandidate | null {
  if (!candidates.length) return null
  let best: NestedBlockCandidate | null = null
  let bestScore = -Infinity
  for (const c of candidates) {
    const s = scoreBlockCandidate(c, pointer, options)
    if (s > bestScore) {
      bestScore = s
      best = c
    }
  }
  if (!best || bestScore === -Infinity) return null
  return best
}

/**
 * 缝隙兜底：指针不在任何块内（块间 margin）时，取垂直距离最近且在容差内的一个。
 * 与打分分开，避免「不包含指针」的候选凭深度优势被误选。
 */
export function pickNearestByDistance(
  candidates: NestedBlockCandidate[],
  pointer: { x: number; y: number },
  tolerance = 8,
): NestedBlockCandidate | null {
  let best: NestedBlockCandidate | null = null
  let bestDist = Number.POSITIVE_INFINITY
  for (const c of candidates) {
    const d = pointer.y < c.top ? c.top - pointer.y : pointer.y > c.bottom ? pointer.y - c.bottom : 0
    if (d < bestDist) {
      bestDist = d
      best = c
    }
  }
  if (!best || bestDist > tolerance) return null
  return best
}
