/**
 * 装饰增量重建的公共工具（清单 018）。
 *
 * 背景：搜索/敏感词/修订/链接卡等高亮此前在每次 `docChanged`（甚至只看选区变化）时
 * 对整篇文档 `descendants` 重扫一遍，大文档（>500 块）每次按键都付全量代价。
 * 这里提供两件小事：
 *   1. `topBlockRangeOf`：把事务里的变更区间扩到「顶层块」边界——装饰以块为单位，块内任意位置
 *      变化都要整块重算，块外不动；
 *   2. `intersectsAny` / `memoByDoc`：过滤旧装饰、复用上一次结果。
 */

export type PosRange = { from: number; to: number }

/** 类似 prosemirror 的 doc 结构（只用到这两个能力，便于单测）。 */
export type DocLike = {
  content: { size: number }
  resolve: (pos: number) => {
    depth: number
    before: (depth: number) => number
    after: (depth: number) => number
  }
}

/** 把某个文档位置扩到所在顶层块的 [from, to)。 */
export function topBlockRangeOf(doc: DocLike, pos: number): PosRange {
  const size = doc.content.size
  const clamped = Math.max(0, Math.min(pos, size))
  let range: PosRange
  try {
    const $pos = doc.resolve(clamped)
    // depth 1 就是顶层块（depth 0 是 doc 本身）
    if ($pos.depth < 1) {
      range = { from: 0, to: size }
    } else {
      range = { from: $pos.before(1), to: $pos.after(1) }
    }
  } catch {
    range = { from: 0, to: size }
  }
  // resolve 落在块边界上时 before/after 可能反向，兜底成整篇，宁可多算不可漏算。
  if (range.to <= range.from) return { from: 0, to: size }
  return range
}

/** 把事务里的若干变更区间扩成顶层块区间，合并重叠部分。 */
export function blockRangesFromChanged(doc: DocLike, changed: Array<{ from: number; to: number }>): PosRange[] {
  if (!changed.length) return []
  const ranges = changed
    .map((c) => {
      const a = topBlockRangeOf(doc, c.from)
      const b = topBlockRangeOf(doc, c.to === c.from ? c.from : Math.max(c.from, c.to - 1))
      return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) }
    })
    .sort((x, y) => x.from - y.from)
  const merged: PosRange[] = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r.from <= last.to) {
      last.to = Math.max(last.to, r.to)
    } else {
      merged.push({ ...r })
    }
  }
  return merged
}

/** 区间是否与任意一个给定区间相交。 */
export function intersectsAny(from: number, to: number, ranges: PosRange[]): boolean {
  for (const r of ranges) {
    if (from < r.to && to > r.from) return true
  }
  return false
}

/**
 * 按文档对象引用缓存：同一个 doc 实例（只改选区、加 meta 等不换 doc 的事务）
 * 直接复用上次结果，避免 `props.decorations` 每次 state 都全量重建。
 */
export function memoByDoc<T>(compute: () => T): (doc: unknown) => T {
  let lastDoc: unknown = null
  let lastValue: T
  let has = false
  return (doc: unknown) => {
    if (has && doc === lastDoc) return lastValue
    lastValue = compute()
    lastDoc = doc
    has = true
    return lastValue
  }
}
