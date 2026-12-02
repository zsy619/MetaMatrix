/** 层级视图：用指向本表的关联字段把记录收成树。 */

export type HierarchyNode<T> = {
  row: T
  id: string
  children: HierarchyNode<T>[]
}

export function buildHierarchy<T extends { id: string }>(
  rows: T[],
  parentOf: (row: T) => string,
): HierarchyNode<T>[] {
  const nodes = new Map<string, HierarchyNode<T>>()
  for (const row of rows) {
    nodes.set(row.id, { row, id: row.id, children: [] })
  }
  const roots: HierarchyNode<T>[] = []
  for (const row of rows) {
    const node = nodes.get(row.id)!
    const parentId = parentOf(row)
    const parent = parentId && parentId !== row.id ? nodes.get(parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}
