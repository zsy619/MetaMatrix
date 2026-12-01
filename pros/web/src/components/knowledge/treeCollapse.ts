/**
 * 目录树折叠状态的持久化（按项目维度存在 localStorage）。
 * 只存「被折叠的节点 id」，展开状态是它的补集：这样新增节点默认展开，
 * 也不会因为多存一份展开集合而把旧节点误判成折叠。
 */

export const collapsedStorageKey = (projectId: string) => `mm-kb-collapsed-${projectId}`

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
