// 条 011：节点权限继承状态可视化。
//
// 背景：权限排查有一半成本来自「看不出为什么他能看」。
// 现状是树上完全不显示权限状态，用户只能点进「访问权限」弹窗才知道
// 这个节点是独立设的、还是继承来的。
//
// 权限语义（与后端 knowledge_v5b.go 的 nodeVisible 对齐）：
//
//   - 节点自身 visibility='private' → 仅 allowedUsers + 创建者可见；
//   - 节点自身 visibility='space'   → 空间内可见；
//   - 但**祖先链上任何一级是 private**，这个节点就跟着继承为 private
//     （后端 nodeVisible 会沿 parentId 一路上溯）。
//
// 所以「节点自己写着 space」并不等于「它对空间内所有人可见」——
// 它可能只是因为父级 private 才被收紧。这种"看不出为什么"的case
// 正是本条要解决的。
//
// 状态定义：
//
//   'own'      独立设置（节点自己是 private，且祖先没有 private）
//   'inherit'  继承收紧（节点自己是 space，但祖先链上有 private）
//   'public'   空间内可见（节点自己是 space，祖先链上没有 private）

export type AccessState = 'own' | 'inherit' | 'public'

export type AccessInfo = {
  /** 权限状态。 */
  state: AccessState
  /** 是否处于「收紧」状态（own 或 inherit），即不是空间内全员可见。 */
  restricted: boolean
  /** 造成收紧的祖先节点标题（state='inherit' 时有值）。 */
  inheritedFrom?: string
  /** 自身白名单人数（state='own' 时有意义）。 */
  allowCount?: number
  /** 悬浮提示文案。 */
  hint: string
}

/** 参与权限判定的节点最小形状。 */
export type AccessNode = {
  id: string
  title: string
  parentId?: string | null
  visibility?: 'space' | 'private' | string
  allowedUsers?: string
}

/**
 * 祖先链上溯的最大深度。
 *
 * 与后端 knowledge.go 的 maxTreeDepth = 8 保持一致 ——
 * 后端 nodeVisible 只上溯 8 层，前端算得更深会出现
 * 「前端说继承自某个私有祖先、后端却按空间内可见处理」的不一致。
 */
export const MAX_ACCESS_DEPTH = 8

/**
 * 算一个节点的权限状态。
 *
 * @param node       目标节点
 * @param byId       id → 节点 的映射（用于上溯祖先链）
 * @param maxDepth   上溯最大深度，防止数据成环时死循环
 */
export function computeAccessInfo(
  node: AccessNode,
  byId: Map<string, AccessNode>,
  maxDepth = MAX_ACCESS_DEPTH,
): AccessInfo {
  const selfPrivate = node.visibility === 'private'
  const allowCount = (node.allowedUsers ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean).length

  if (selfPrivate) {
    return {
      state: 'own',
      restricted: true,
      allowCount,
      hint: allowCount
        ? `独立设置：仅 ${allowCount} 位指定成员可见`
        : '独立设置：仅创建者可见',
    }
  }

  // 上溯祖先链，找第一个 private 的祖先。
  let parentId = node.parentId ?? null
  const seen = new Set<string>([node.id])
  for (let depth = 0; parentId && depth < maxDepth; depth++) {
    if (seen.has(parentId)) break
    seen.add(parentId)
    const parent = byId.get(parentId)
    if (!parent) break
    if (parent.visibility === 'private') {
      return {
        state: 'inherit',
        restricted: true,
        inheritedFrom: parent.title,
        hint: `继承自《${parent.title}》：该目录为私有，子节点一并受限`,
      }
    }
    parentId = parent.parentId ?? null
  }

  return {
    state: 'public',
    restricted: false,
    hint: '空间内可见',
  }
}

/**
 * 批量算一批节点的权限状态。
 *
 * 只对「自身是 private」或「祖先里有 private」的节点算，
 * 其余（空间内全员可见）直接跳过 —— 树上没必要给它们加图标。
 */
export function computeAccessMap(
  nodes: AccessNode[],
  maxDepth = MAX_ACCESS_DEPTH,
): Map<string, AccessInfo> {
  const byId = new Map<string, AccessNode>()
  for (const n of nodes) byId.set(n.id, n)
  const out = new Map<string, AccessInfo>()
  for (const n of nodes) {
    const info = computeAccessInfo(n, byId, maxDepth)
    if (info.restricted) out.set(n.id, info)
  }
  return out
}
