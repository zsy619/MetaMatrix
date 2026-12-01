/**
 * 项目列表的排序与分组逻辑。
 *
 * 单独抽出来是为了能脱离组件做单测：视图层只负责交互，
 * 「怎么排、怎么分组」这类纯逻辑放在这里，改坏了能立刻被测出来。
 */

/** 带排序语义的项目最小形状。 */
export type OrderableItem = {
  id: string
  pinned: boolean
}

/** 把 sourceId 移到 targetId 之前 / 之后，返回新的顺序。 */
export function reorderIds(
  ids: string[],
  sourceId: string,
  targetId: string,
  before: boolean,
): string[] {
  if (sourceId === targetId) return ids
  const next = ids.filter((id) => id !== sourceId)
  const index = next.indexOf(targetId)
  if (index < 0) return ids
  next.splice(before ? index : index + 1, 0, sourceId)
  return next
}

/** 按固定状态拆成两段：固定的在前，其余在后。 */
export function splitByPinned<T extends OrderableItem>(items: T[]): { pinned: T[]; other: T[] } {
  return {
    pinned: items.filter((item) => item.pinned),
    other: items.filter((item) => !item.pinned),
  }
}

/**
 * 按「固定段 + 普通段」的顺序重建整张列表。
 * 传入的 id 顺序即最终顺序；找不到的 id 直接跳过。
 */
export function buildOrderedList<T extends { id: string }>(
  byId: Map<string, T>,
  pinnedIds: string[],
  otherIds: string[],
): T[] {
  const out: T[] = []
  for (const id of [...pinnedIds, ...otherIds]) {
    const item = byId.get(id)
    if (item) out.push(item)
  }
  return out
}

/**
 * 落点判断：同一行看左右，跨行看上下。
 * 返回 true 表示落在目标之前。
 */
export function dropBefore(
  rect: { left: number; top: number; width: number; height: number },
  pointer: { x: number; y: number },
): boolean {
  const centerX = rect.left + rect.width / 2
  const centerY = rect.top + rect.height / 2
  const sameRow = Math.abs(pointer.y - centerY) < rect.height / 2
  return sameRow ? pointer.x < centerX : pointer.y < centerY
}
