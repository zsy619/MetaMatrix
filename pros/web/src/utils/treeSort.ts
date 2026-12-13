/**
 * 目录树的排序规则（清单 007）。
 *
 * 背景：
 *   之前只有 `tree | updated` 两档，且排序偏好只存在浏览器 localStorage，
 *   换设备就没了。清单建议「补按标题 / 创建时间 / 字数」「排序偏好写进 tree-prefs」。
 *
 * 排序档位：
 *   tree     —— 树结构（按手工 sort_order，保留父子层级）
 *   updated  —— 最近更新（拉平成一列）
 *   title    —— 按标题
 *   created  —— 按创建时间
 *   words    —— 按正文字数
 *
 * 混排（mixedOrder）：
 *   false —— 文件夹与文档按各自的手工顺序混在一起（默认，跟飞书一致）
 *   true  —— 文件夹排在前面，文档排在后面
 */

import type { KnowledgeNode } from '../api/knowledge'

export type TreeSortMode = 'tree' | 'updated' | 'title' | 'created' | 'words'

export const TREE_SORT_MODES: { value: TreeSortMode; label: string }[] = [
  { value: 'tree', label: '树结构' },
  { value: 'updated', label: '最近更新' },
  { value: 'title', label: '标题' },
  { value: 'created', label: '创建时间' },
  { value: 'words', label: '字数' },
]

export function isTreeSortMode(value: unknown): value is TreeSortMode {
  return TREE_SORT_MODES.some((mode) => mode.value === value)
}

/** 拉平排序（updated / title / created / words）时的比较器。 */
export type NodeSorter = (a: KnowledgeNode, b: KnowledgeNode) => number

/**
 * 各档位的比较器。
 *
 * 全部用「降序为主、稳定的二级键」：同值时按 sortOrder 再按 id，
 * 保证同一批数据每次渲染顺序一致（否则拖拽会随机跳动）。
 */
export const TREE_SORTERS: Record<Exclude<TreeSortMode, 'tree'>, NodeSorter> = {
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt) || tieBreak(a, b),
  title: (a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN') || tieBreak(a, b),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt) || tieBreak(a, b),
  words: (a, b) => (b.wordCount ?? 0) - (a.wordCount ?? 0) || tieBreak(a, b),
}

function tieBreak(a: KnowledgeNode, b: KnowledgeNode): number {
  return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)
}

/**
 * 同级排序：手工顺序（sort_order）还是文件夹优先。
 *
 * mixedOrder = true 时文件夹排前面，其余保持手工顺序。
 */
export function sortSiblings(
  nodes: KnowledgeNode[],
  mixedOrder: boolean,
): KnowledgeNode[] {
  const list = [...nodes].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
  if (!mixedOrder) return list
  const folders = list.filter((n) => n.nodeType === 'folder')
  const rest = list.filter((n) => n.nodeType !== 'folder')
  return [...folders, ...rest]
}
