/**
 * 目录树多选（清单 #41）。
 *
 * Element Plus 2.14 的 el-tree 已经不再提供 `selection-change` / `multiple`
 * （老版 v1 才有），所以这里自己维护选中集合：
 * - ⌘ / Ctrl 点击 → 切换选中；
 * - Shift 点击 → 从锚点起范围选；
 * - 普通点击 → 保持「打开节点」的原有行为。
 */

export type SelectionMode = 'replace' | 'toggle' | 'range'

export type ModifierKeys = {
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
}

export function resolveSelectionMode(event?: ModifierKeys | null): SelectionMode {
  if (!event) return 'replace'
  if (event.shiftKey) return 'range'
  if (event.metaKey || event.ctrlKey) return 'toggle'
  return 'replace'
}

/** 切换单个 id 的选中态（⌘ / Ctrl 点击）。 */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

/**
 * 范围选：以 anchor 为起点选到 target（Shift 点击）。
 *
 * - anchor 或 target 不在可见顺序里 → 退化成只选 target；
 * - anchor 在 target 之后 → 反向也能选出同一段。
 */
export function selectRange(orderedIds: string[], anchor: string, target: string): string[] {
  const from = orderedIds.indexOf(anchor)
  const to = orderedIds.indexOf(target)
  if (from === -1 || to === -1) return orderedIds.includes(target) ? [target] : []
  const start = from <= to ? from : to
  const end = from <= to ? to : from
  return orderedIds.slice(start, end + 1)
}

/** 合并两个选中集合：去重且保持先来后到的顺序。 */
export function mergeSelection(base: string[], next: string[]): string[] {
  const seen = new Set(base)
  const out = [...base]
  for (const id of next) {
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/** 树的先序遍历 id 列表：范围选按「屏幕上从上到下」的顺序算。 */
export function flattenTreeIds<T extends { id: string; children?: T[] }>(tree: T[]): string[] {
  const out: string[] = []
  const walk = (list: T[]) => {
    for (const item of list) {
      out.push(item.id)
      if (item.children?.length) walk(item.children)
    }
  }
  walk(tree)
  return out
}

/** 计数胶囊文案。 */
export function selectionCountLabel(count: number): string {
  if (count <= 0) return '已选 0 项'
  return `已选 ${count} 项`
}
