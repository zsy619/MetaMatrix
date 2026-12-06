/**
 * 目录树筛选器组合状态的持久化。
 *
 * 为什么单独一个模块：
 *   折叠状态已经按「项目 + 知识库」分桶（见 treeCollapse.ts），
 *   但筛选器（类型 / 排序 / 无摘要 / 钉住）每次进知识库都回到默认值，
 *   用户在「默认知识库」筛出「无摘要」清单后切走再回来，筛选条件就没了。
 *   这里用同一套分桶口径存一份筛选状态，折叠与筛选一起恢复。
 */

import type { KnowledgeTreeTypeFilter } from '../../utils/knowledgeTreeFilter'

export interface TreeFilterState {
  /** 类型过滤：树上的类型单选。 */
  typeFilter: KnowledgeTreeTypeFilter
  /** 排序视图：树结构 / 最近更新。 */
  sortMode: 'tree' | 'updated'
  /** 只看没有摘要的节点。 */
  onlyMissingSummary: boolean
  /** 只看钉住的节点。 */
  onlyPinned: boolean
}

export const DEFAULT_TREE_FILTERS: TreeFilterState = {
  typeFilter: 'all',
  sortMode: 'tree',
  onlyMissingSummary: false,
  onlyPinned: false,
}

const TYPE_FILTERS: KnowledgeTreeTypeFilter[] = ['all', 'doc', 'canvas', 'sheet', 'mindmap']

/** 存储 key：与折叠状态同一口径，按「项目 + 知识库」隔离。 */
export const treeFilterStorageKey = (projectId: string, spaceId?: string | null) =>
  spaceId ? `mm-kb-tree-filters-${projectId}-${spaceId}` : `mm-kb-tree-filters-${projectId}`

/** 解析存储内容：非法 JSON 或非法取值一律回落到默认值，不让脏数据卡住树。 */
export function parseTreeFilters(raw: string | null): TreeFilterState {
  if (!raw) return { ...DEFAULT_TREE_FILTERS }
  try {
    const parsed = JSON.parse(raw) as Partial<TreeFilterState> | null
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_TREE_FILTERS }
    const typeFilter = TYPE_FILTERS.includes(parsed.typeFilter as KnowledgeTreeTypeFilter)
      ? (parsed.typeFilter as KnowledgeTreeTypeFilter)
      : DEFAULT_TREE_FILTERS.typeFilter
    const sortMode =
      parsed.sortMode === 'updated' || parsed.sortMode === 'tree'
        ? parsed.sortMode
        : DEFAULT_TREE_FILTERS.sortMode
    return {
      typeFilter,
      sortMode,
      onlyMissingSummary: parsed.onlyMissingSummary === true,
      onlyPinned: parsed.onlyPinned === true,
    }
  } catch {
    return { ...DEFAULT_TREE_FILTERS }
  }
}

export function serializeTreeFilters(state: TreeFilterState): string {
  return JSON.stringify({
    typeFilter: state.typeFilter,
    sortMode: state.sortMode,
    onlyMissingSummary: state.onlyMissingSummary,
    onlyPinned: state.onlyPinned,
  })
}
