/**
 * 目录树 typeahead 定位（清单 v6 #42）。
 *
 * 场景：左侧目录树搜索框输入文字后，能在**树里**直接定位到匹配节点
 * （展开祖先链 + 滚动到该行 + 高亮），而不是只能在服务端检索结果里点开。
 *
 * 这里只放纯逻辑：匹配、祖先链推导、索引循环。
 * DOM 相关（滚动、展开回放）留在 KnowledgeTree.vue 里做。
 */

/** typeahead 需要的最小节点形状（与 KnowledgeNode 兼容，避免组件层耦合）。 */
export interface TypeaheadNode {
  id: string
  title: string
  parentId: string | null
  alias?: string
  pinyin?: string
  trashedAt?: string | null
}

/** 单条命中。 */
export interface TypeaheadMatch {
  id: string
  title: string
  parentId: string | null
  /** 命中的字段，调试用。 */
  field: 'title' | 'alias' | 'pinyin'
}

export const TYPEAHEAD_LIMIT = 50

function normalize(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase()
}

/**
 * 匹配节点：标题 / 别名 / 拼音任一包含关键词即命中（拼音支持首字母）。
 * 回收站里的节点不参与定位。
 */
export function matchTypeaheadNodes(
  nodes: TypeaheadNode[],
  query: string,
  limit = TYPEAHEAD_LIMIT,
): TypeaheadMatch[] {
  const q = normalize(query)
  if (!q) return []
  const out: TypeaheadMatch[] = []
  for (const node of nodes) {
    if (node.trashedAt) continue
    const title = normalize(node.title)
    const alias = normalize(node.alias)
    const pinyin = normalize(node.pinyin)
    let field: TypeaheadMatch['field'] | null = null
    if (title && title.includes(q)) field = 'title'
    else if (alias && alias.includes(q)) field = 'alias'
    else if (pinyin && pinyin.includes(q)) field = 'pinyin'
    if (!field) continue
    out.push({ id: node.id, title: node.title, parentId: node.parentId ?? null, field })
    if (out.length >= limit) break
  }
  return out
}

/**
 * 推导目标节点的祖先链（自根到父），用于展开折叠着的父级。
 * 找不到父级（跨空间 / 数据不全）时返回已知的部分，不抛错。
 */
export function ancestorIdsOf(nodes: TypeaheadNode[], targetId: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const chain: string[] = []
  const seen = new Set<string>([targetId])
  let current = byId.get(targetId)?.parentId ?? null
  while (current && byId.has(current)) {
    if (seen.has(current)) break
    seen.add(current)
    chain.unshift(current)
    current = byId.get(current)?.parentId ?? null
  }
  return chain
}

/** 循环移动当前命中下标（上下键）。 */
export function moveTypeaheadIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0
  return ((current + delta) % total + total) % total
}
