/**
 * 条 12：目录树的增量合并纯逻辑。
 *
 * 前端拿到服务端返回的变更集（added / updated / removed）后，
 * 在本地节点数组上做增量合并，而不是整树重拉。
 *
 * 为什么单独抽成纯函数：
 * 合并规则（新增、覆盖、删除、以及「被删节点的子节点怎么办」）
 * 很容易写错，而且没法靠浏览器点几下验证 —— 抽出来就能用单测锁死。
 */

/** 合并需要的最小节点形状（只要 id 和父级关系）。 */
export type MergeableNode = {
  id: string
  parentId?: string | null
}

export type TreeChangeSet<T> = {
  added: T[]
  updated: T[]
  removed: T[]
}

export type MergeResult<T> = {
  /** 合并后的节点数组（保持原有顺序，新节点追加在末尾）。 */
  nodes: T[]
  /** 实际生效的变更条数（added + updated + removed）。 */
  applied: number
}

/**
 * 把变更集合并进现有节点数组。
 *
 * 规则：
 * 1. added：id 不存在时追加；已存在时按 updated 处理（覆盖）。
 * 2. updated：按 id 覆盖整条节点（服务端是全量返回该节点的最新状态）。
 * 3. removed：按 id 删掉该节点。
 * 4. **删父节点时连带删子节点**：目录树里子节点必须挂在存在的父节点下，
 *    父节点没了子节点就成了孤儿，前端 buildTree 会把它放到根上（显示错位）。
 *    所以删一个节点要连带删掉它的所有后代。
 */
export function mergeTreeChanges<T extends MergeableNode>(
  current: readonly T[],
  changes: TreeChangeSet<T>,
): MergeResult<T> {
  const byId = new Map<string, T>()
  for (const node of current) {
    byId.set(node.id, node)
  }

  let applied = 0

  // 1) 先处理 removed（含连带删子孙）。
  const removedIds = new Set<string>()
  for (const node of changes.removed) {
    removedIds.add(node.id)
  }
  if (removedIds.size) {
    // 反复扫描直到没有新的子孙被卷进来（父节点在子孙之后被删的情况）。
    let changed = true
    while (changed) {
      changed = false
      for (const node of [...byId.values()]) {
        if (removedIds.has(node.id)) continue
        const parentId = node.parentId
        if (parentId && removedIds.has(parentId)) {
          removedIds.add(node.id)
          changed = true
        }
      }
    }
    for (const id of removedIds) {
      if (byId.delete(id)) applied += 1
    }
  }

  // 2) 再处理 updated（覆盖）。
  for (const node of changes.updated) {
    if (removedIds.has(node.id)) continue
    const prev = byId.get(node.id)
    byId.set(node.id, node)
    if (prev !== node) applied += 1
  }

  // 3) 最后处理 added（不存在则追加）。
  for (const node of changes.added) {
    if (removedIds.has(node.id)) continue
    if (byId.has(node.id)) {
      byId.set(node.id, node)
      applied += 1
      continue
    }
    byId.set(node.id, node)
    applied += 1
  }

  // 保持原有顺序：先原顺序里还在的，再是新增的。
  const order = new Map<string, number>()
  current.forEach((node, index) => order.set(node.id, index))
  let nextIndex = current.length
  for (const node of byId.values()) {
    if (!order.has(node.id)) {
      order.set(node.id, nextIndex)
      nextIndex += 1
    }
  }
  const nodes = [...byId.values()].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))

  return { nodes, applied }
}

/**
 * 拉完所有分页后的合并结果。
 * 游标分页返回的节点可能与本地有重叠（增量期间服务端有新写入），
 * 所以要先按 id 去重，再合并。
 */
export function mergeTreePages<T extends MergeableNode>(
  current: readonly T[],
  pages: readonly T[][],
): T[] {
  const byId = new Map<string, T>()
  for (const node of current) {
    byId.set(node.id, node)
  }
  for (const page of pages) {
    for (const node of page) {
      byId.set(node.id, node)
    }
  }
  return [...byId.values()]
}
