// 条 056：混合检索的 RRF 融合（关键词 + 向量）。
//
// ── 问题 ──────────────────────────────────────────────────────────
//
// 检索目前是两条链路各自排序：
//   - 关键词链路：标题命中 8.0 / 别名 5.0 / 摘要 3.0 / 正文 1.0（条 053 的加权分）
//   - 语义链路：余弦相似度 0~1
//
// 前端把语义结果**直接追加**在关键词结果后面（`merged.push`）。
// 于是语义命中的文档永远排在所有关键词命中之后 —— 哪怕它的余弦相似度
// 高到 0.95、而关键词命中只是正文里偶然出现一次。
//
// ── 为什么不能用「分数相加」 ────────────────────────────────────────
//
// 两路分数量纲完全不同：8.0 和 0.95 相加，关键词那一路会压倒性胜出，
// 融合等于没做。
//
// ── RRF（Reciprocal Rank Fusion）────────────────────────────────────
//
//   score(d) = Σ_i  1 / (k + rank_i(d))
//
// 只用**排名**不用原始分数，因此天然免疫量纲差异。
// k 取 60 是原论文（Cormack et al., 2009）的经验值：k 越大，
// 排名靠前与靠后的差距越平滑。
//
// 好处：两路都排第 1 的文档分数最高（1/61 + 1/61），
// 只有一路排第 1 也能与另一路排前几的并列竞争，
// 而不会像「追加」那样被整条链路压死。

/** 融合默认的 k 值（RRF 原论文经验值）。 */
export const RRF_K = 60

export type FusedItem = {
  /** 条目 key（同一文档在两路里必须用同一个 key 才能融合）。 */
  key: string
  /** 融合分。 */
  score: number
  /** 在各路里的排名（0 起），用于调试与展示。 */
  ranks: number[]
}

/**
 * 把多路「已排序的 key 列表」融合成一个排序结果。
 *
 * @param lists 每路的 key 列表，**必须按相关性降序**
 * @param k     RRF 的平滑常数
 * @returns 按融合分降序的条目；同分时按「首次出现顺序」保持稳定
 */
export function rrfFuse(lists: string[][], k: number = RRF_K): FusedItem[] {
  const safeK = Number.isFinite(k) && k > 0 ? k : RRF_K
  const score = new Map<string, number>()
  const ranks = new Map<string, number[]>()
  const firstSeen = new Map<string, number>()
  let seq = 0

  lists.forEach((list, listIndex) => {
    if (!Array.isArray(list)) return
    const seenInList = new Set<string>()
    list.forEach((rawKey, rank) => {
      const key = String(rawKey ?? '')
      if (!key) return
      // 同一路里重复出现的 key 只按最好名次计一次，否则会被人为加权。
      if (seenInList.has(key)) return
      seenInList.add(key)

      score.set(key, (score.get(key) ?? 0) + 1 / (safeK + rank + 1))
      const list_ = ranks.get(key) ?? new Array(lists.length).fill(-1)
      list_[listIndex] = rank
      ranks.set(key, list_)
      if (!firstSeen.has(key)) firstSeen.set(key, seq++)
    })
  })

  const out: FusedItem[] = Array.from(score.entries()).map(([key, value]) => ({
    key,
    score: value,
    ranks: ranks.get(key) ?? [],
  }))

  out.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    // 融合分相同：先出现的排前面，保证结果稳定（不是随机序）。
    return (firstSeen.get(a.key) ?? 0) - (firstSeen.get(b.key) ?? 0)
  })
  return out
}

/**
 * 取一条检索结果的融合 key。
 *
 * 统一用 documentId：同一篇文档被关键词与向量同时命中时才谈得上「融合加分」。
 * 没有 documentId 的节点（目录等）用 `node:` 前缀自成一组。
 */
export function hybridKey(item: { documentId?: string | null; nodeId?: string | null }): string {
  const docId = String(item.documentId ?? '').trim()
  if (docId) return `doc:${docId}`
  const nodeId = String(item.nodeId ?? '').trim()
  return nodeId ? `node:${nodeId}` : ''
}

/**
 * 按融合顺序重排一批条目。
 *
 * 融合结果里没出现的条目（理论上不该有）保留在末尾，维持原相对顺序。
 */
export function reorderByFusion<T>(
  items: T[],
  fused: FusedItem[],
  keyOf: (item: T) => string,
): T[] {
  const byKey = new Map<string, T>()
  for (const item of items) {
    const key = keyOf(item)
    if (key && !byKey.has(key)) byKey.set(key, item)
  }
  const out: T[] = []
  const used = new Set<string>()
  for (const fusedItem of fused) {
    const item = byKey.get(fusedItem.key)
    if (item === undefined || used.has(fusedItem.key)) continue
    used.add(fusedItem.key)
    out.push(item)
  }
  for (const item of items) {
    const key = keyOf(item)
    if (key && used.has(key)) continue
    out.push(item)
  }
  return out
}