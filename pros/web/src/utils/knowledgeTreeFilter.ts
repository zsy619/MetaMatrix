import type { KnowledgeNodeType } from '../api/knowledge'

/**
 * 目录树类型过滤器（清单 #42）。
 *
 * 过滤只影响「显示」，不改动数据：命中的节点保留，父级文件夹只要还有命中后代就保留，
 * 保证目录路径不断裂。
 */
export type KnowledgeTreeTypeFilter = 'all' | 'doc' | 'canvas' | 'sheet' | 'mindmap'

export type KnowledgeTreeTypeFilterOption = {
  value: KnowledgeTreeTypeFilter
  label: string
  /** 命中该过滤器的节点类型。 */
  types: KnowledgeNodeType[]
}

const ALL_TYPES: KnowledgeNodeType[] = [
  'folder',
  'doc',
  'note',
  'canvas',
  'sheet',
  'mindmap',
  'attachment',
]

/** 段控选项：顺序即展示顺序。 */
export const TREE_TYPE_FILTERS: KnowledgeTreeTypeFilterOption[] = [
  { value: 'all', label: '全部', types: ALL_TYPES },
  { value: 'doc', label: '文档', types: ['doc', 'note'] },
  { value: 'canvas', label: '画布', types: ['canvas'] },
  { value: 'sheet', label: '表格', types: ['sheet'] },
  { value: 'mindmap', label: '脑图', types: ['mindmap'] },
]

export function isTreeTypeFilter(value: unknown): value is KnowledgeTreeTypeFilter {
  return TREE_TYPE_FILTERS.some((option) => option.value === value)
}

export function treeTypeFilterOption(
  value: KnowledgeTreeTypeFilter,
): KnowledgeTreeTypeFilterOption {
  return TREE_TYPE_FILTERS.find((option) => option.value === value) ?? TREE_TYPE_FILTERS[0]
}

/** 节点类型是否命中过滤器。 */
export function matchesTypeFilter(
  nodeType: KnowledgeNodeType | string,
  filter: KnowledgeTreeTypeFilter,
): boolean {
  if (filter === 'all') return true
  return treeTypeFilterOption(filter).types.includes(nodeType as KnowledgeNodeType)
}

export type FilterableTreeNode = {
  node: { nodeType: KnowledgeNodeType }
  children?: FilterableTreeNode[]
}

/**
 * 按类型过滤树。返回新数组，不改原树。
 *
 * 规则：
 * - 自身命中 → 保留（连同过滤后的子节点）；
 * - 自身不命中但有命中后代 → 作为容器保留；
 * - 自身不命中且无命中后代 → 丢弃。
 */
/**
 * 只留下没有摘要的内容节点，以及通往它们的文件夹。
 * 文件夹自己的摘要不算，避免空文件夹把整棵树留住。
 */
export function keepMissingSummary<T extends {
  id: string
  parentId?: string | null
  summary?: string | null
  nodeType: string
}>(nodes: T[]): T[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const wanted = new Set<string>()
  for (const node of nodes) {
    if (node.nodeType === 'folder') continue
    if ((node.summary || '').trim()) continue
    wanted.add(node.id)
    let parentId = node.parentId
    const seen = new Set<string>([node.id])
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId)
      wanted.add(parentId)
      parentId = byId.get(parentId)?.parentId
    }
  }
  return nodes.filter((node) => wanted.has(node.id))
}

export function filterTreeByType<T extends FilterableTreeNode>(
  tree: T[],
  filter: KnowledgeTreeTypeFilter,
): T[] {
  if (filter === 'all') return tree
  const walk = (list: FilterableTreeNode[]): FilterableTreeNode[] => {
    const kept: FilterableTreeNode[] = []
    for (const item of list) {
      const children = item.children ? walk(item.children) : []
      const matched = matchesTypeFilter(item.node.nodeType, filter)
      if (!matched && !children.length) continue
      kept.push(item.children ? { ...item, children } : item)
    }
    return kept
  }
  return walk(tree) as unknown as T[]
}

export type HighlightSegment = {
  text: string
  hit: boolean
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 把标题按关键词切成片段，供行内高亮渲染（清单 #43）。
 *
 * 用分段而不是 v-html：避免把节点标题当 HTML 解析。
 */
export function splitHighlight(text: string, query: string): HighlightSegment[] {
  const keyword = query.trim()
  if (!keyword || !text) return [{ text, hit: false }]
  const re = new RegExp(escapeRegExp(keyword), 'gi')
  const segments: HighlightSegment[] = []
  let last = 0
  let matched = re.exec(text)
  while (matched) {
    if (matched.index > last) {
      segments.push({ text: text.slice(last, matched.index), hit: false })
    }
    segments.push({ text: matched[0], hit: true })
    last = matched.index + matched[0].length
    // 空匹配保护：关键词含零宽字符时避免死循环。
    if (matched[0].length === 0) re.lastIndex += 1
    matched = re.exec(text)
  }
  if (last < text.length) segments.push({ text: text.slice(last), hit: false })
  return segments.length ? segments : [{ text, hit: false }]
}

/** 标题里是否命中关键词。 */
export function titleHasMatch(text: string, query: string): boolean {
  const keyword = query.trim()
  if (!keyword || !text) return false
  return text.toLowerCase().includes(keyword.toLowerCase())
}
