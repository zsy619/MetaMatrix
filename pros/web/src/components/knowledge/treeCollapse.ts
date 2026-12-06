/**
 * 目录树折叠状态的持久化（按项目维度存在 localStorage）。
 * 只存「被折叠的节点 id」，展开状态是它的补集：这样新增节点默认展开，
 * 也不会因为多存一份展开集合而把旧节点误判成折叠。
 */

/**
 * 存储 key：按「项目 + 知识库空间」隔离。
 *
 * 为什么必须带 spaceId：
 *   一个项目现在有多个知识库，节点 id 互不相同。折叠记录若只按项目存，
 *   切到另一个知识库时，裁剪「已不存在的节点」会把上一个知识库的记录全部删掉
 *   并写回——回到原知识库时折叠状态就没了。分桶后互不干扰。
 */
export const collapsedStorageKey = (projectId: string, spaceId?: string | null) =>
  spaceId ? `mm-kb-collapsed-${projectId}-${spaceId}` : `mm-kb-collapsed-${projectId}`

/**
 * 旧版 key（只有项目维度）。
 *
 * 升级后仍然读一次：老用户已有的折叠记录不应该因为改 key 就丢掉。
 * 读取方会用当前知识库的节点集合裁剪它，避免把别的知识库的节点带进来。
 */
export const legacyCollapsedStorageKey = (projectId: string) => `mm-kb-collapsed-${projectId}`

/**
 * 从「项目级」旧记录里挑出属于当前知识库的节点。
 *
 * 旧记录没有空间维度，混着多个知识库的节点 id；这里按当前节点集合裁剪，
 * 命中不到的直接丢弃，避免把别的知识库的折叠状态带进来。
 */
export function adoptLegacyCollapsed(
  legacyIds: string[],
  validIds: Iterable<string>,
): string[] {
  const valid = new Set(validIds)
  return legacyIds.filter((id) => valid.has(id))
}

/** 解析存储内容：非法 JSON 一律当作没有折叠记录。 */
export function parseCollapsed(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === 'string' && v.length > 0)
  } catch {
    return []
  }
}

export function serializeCollapsed(ids: string[]): string {
  return JSON.stringify([...new Set(ids)])
}

/** 丢掉已经不存在的节点 id（被删 / 被拖到别的空间）。 */
export function pruneCollapsed(ids: string[], validIds: Iterable<string>): string[] {
  const valid = new Set(validIds)
  return ids.filter((id) => valid.has(id))
}

/** 目录树节点（只用到 id 与 children）。 */
export interface CollapseTreeNode {
  id: string
  children?: CollapseTreeNode[]
}

/**
 * 需要展开的节点 id = 有子节点且未被折叠。
 * 被折叠节点的子孙不再展开，避免父节点收起后子节点仍处于展开态。
 */
export function computeExpandedKeys(
  tree: CollapseTreeNode[],
  collapsedIds: Iterable<string>,
): string[] {
  const collapsed = new Set(collapsedIds)
  const keys: string[] = []
  const walk = (list: CollapseTreeNode[], ancestorCollapsed: boolean) => {
    for (const item of list) {
      const isCollapsed = collapsed.has(item.id)
      if (!isCollapsed && !ancestorCollapsed && item.children?.length) keys.push(item.id)
      walk(item.children || [], ancestorCollapsed || isCollapsed)
    }
  }
  walk(tree, false)
  return keys
}
