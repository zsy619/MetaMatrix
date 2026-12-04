/** 从节点走到根，拼成「父 / 子」路径。环和缺失父级会停住。 */
export function nodePathLabel(
  nodes: { id: string; parentId?: string | null; title: string }[],
  id: string,
): string {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const chain: string[] = []
  const seen = new Set<string>()
  let cursor = byId.get(id)
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    chain.unshift(cursor.title.trim() || '未命名')
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  return chain.join(' / ')
}

/** 快速创建面板的 9 张卡片，顺序与界面一致。 */
export const QUICK_CREATE_KEYS = [
  'doc',
  'file',
  'image',
  'sheet',
  'mindmap',
  'folder',
  'canvas',
  'feishu',
  'advanced',
] as const

export type QuickCreateKey = (typeof QUICK_CREATE_KEYS)[number]

/** 1–9 对应卡片下标。标题框里打字时不要调用。 */
export function quickCreateIndexFromDigit(key: string): number | null {
  if (!/^[1-9]$/.test(key)) return null
  const index = Number(key) - 1
  return index < QUICK_CREATE_KEYS.length ? index : null
}

/**
 * 语义结果里，只有归档节点、没有仍在目录里的节点的文档要丢掉。
 * 没有目录节点的文档保留（还没挂进树）。
 */
export function omitArchivedOnlyDocuments<T extends { documentId?: string }>(
  hits: T[],
  liveDocumentIds: ReadonlySet<string>,
  archivedDocumentIds: ReadonlySet<string>,
  includeArchived: boolean,
): T[] {
  if (includeArchived) return hits
  return hits.filter((hit) => {
    const id = hit.documentId || ''
    if (!id || !archivedDocumentIds.has(id)) return true
    return liveDocumentIds.has(id)
  })
}
