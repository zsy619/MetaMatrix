/**
 * 条 75：知识图谱筛选 / 导出 / 与检索跳转闭环的可测内核。
 * UI 仍在 KnowledgeGraph.vue；这里只放纯函数，避免只能靠页面手测。
 */

export type KbGraphNode = {
  id: string
  title: string
  nodeType: string
  documentId?: string | null
}

export type KbGraphEdge = {
  source: string
  target: string
}

/** 按类型 + 标题关键字判断节点是否应淡出（被筛选排除）。 */
export function graphNodeDimmed(
  node: KbGraphNode,
  opts: {
    typeFilter?: string
    query?: string
    matchedIds?: Set<string> | null
    neighborIds?: Set<string> | null
  },
): boolean {
  const typeFilter = (opts.typeFilter || '').trim()
  if (typeFilter && node.nodeType !== typeFilter) return true
  if (opts.matchedIds && !opts.matchedIds.has(node.id)) return true
  if (opts.neighborIds && !opts.neighborIds.has(node.id)) return true
  return false
}

/** 搜索命中的节点 id 集合；空关键字返回 null（表示不过滤）。 */
export function matchGraphNodeIdsByQuery(nodes: KbGraphNode[], query: string): Set<string> | null {
  const key = query.trim().toLowerCase()
  if (!key) return null
  return new Set(nodes.filter((n) => n.title.toLowerCase().includes(key)).map((n) => n.id))
}

/** 按文档 id 定位图谱节点（搜索 → 图谱闭环）。 */
export function findGraphNodeByDocumentId(
  nodes: KbGraphNode[],
  documentId: string,
): KbGraphNode | undefined {
  const id = String(documentId || '').trim()
  if (!id) return undefined
  return nodes.find((n) => n.documentId === id)
}

/** 导出当前可见节点 + 两端都可见的边。 */
export function buildGraphExportPayload(
  nodes: KbGraphNode[],
  edges: KbGraphEdge[],
  isDimmed: (node: KbGraphNode) => boolean,
  exportedAt: string = new Date().toISOString(),
): { nodes: Array<Pick<KbGraphNode, 'id' | 'title' | 'nodeType' | 'documentId'>>; edges: KbGraphEdge[]; exportedAt: string } {
  const visible = nodes.filter((n) => !isDimmed(n)).map((n) => ({
    id: n.id,
    title: n.title,
    nodeType: n.nodeType,
    documentId: n.documentId ?? null,
  }))
  const idSet = new Set(visible.map((n) => n.id))
  const visEdges = edges.filter((e) => idSet.has(e.source) && idSet.has(e.target))
  return { nodes: visible, edges: visEdges, exportedAt }
}

/** 选中节点 → 写入检索关键字（图谱 → 检索闭环）。 */
export function graphSelectionSearchTitle(
  nodes: KbGraphNode[],
  selectedId: string | null | undefined,
): string | undefined {
  if (!selectedId) return undefined
  const hit = nodes.find((n) => n.id === selectedId)
  const title = hit?.title?.trim()
  return title || undefined
}
