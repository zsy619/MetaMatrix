/**
 * 检索评测指标（纯函数，无依赖）。
 *
 * 结果集统一形状：
 *   hits: [{ nodeId, documentId, title, degraded? }, ...]   // 按引擎返回顺序
 *   expected: [{ nodeId?, documentId?, title? }, ...]        // 命中任意一条即算对
 *
 * 判定命中：nodeId 相同，或 documentId 相同；两者都没有时才退回标题完全相等。
 */

export function normalizeHits(hits) {
  if (!Array.isArray(hits)) return []
  return hits.map((hit) => ({
    nodeId: String(hit?.nodeId ?? ''),
    documentId: String(hit?.documentId ?? ''),
    title: String(hit?.title ?? ''),
    degraded: hit?.degraded === true,
  }))
}

function matches(hit, target) {
  const nodeId = String(target?.nodeId ?? '')
  const documentId = String(target?.documentId ?? '')
  if (nodeId && hit.nodeId && hit.nodeId === nodeId) return true
  if (documentId && hit.documentId && hit.documentId === documentId) return true
  // 期望项没有 ID 时（手工标注的夹具）才退回标题完全相等，避免同名文档互相冒充。
  if (!nodeId && !documentId) {
    const title = String(target?.title ?? '')
    return Boolean(title) && hit.title === title
  }
  return false
}

/** 第一个命中期望项的名次（1 起）；没有命中返回 Infinity。 */
export function firstHitRank(hits, expected) {
  const list = normalizeHits(hits)
  const targets = Array.isArray(expected) ? expected : []
  for (let i = 0; i < list.length; i += 1) {
    if (targets.some((target) => matches(list[i], target))) return i + 1
  }
  return Infinity
}

/** 命中期望项的总条数（同一期望项被多条命中只算一次）。 */
export function matchedCount(hits, expected) {
  const list = normalizeHits(hits)
  const targets = Array.isArray(expected) ? expected : []
  return targets.filter((target) => list.some((hit) => matches(hit, target))).length
}

export function hitAtK(hits, expected, k = 5) {
  return firstHitRank(hits.slice(0, k), expected) <= k
}

export function mrr(hits, expected) {
  const rank = firstHitRank(hits, expected)
  return Number.isFinite(rank) ? 1 / rank : 0
}

/** 前 k 条里命中期望项的条数 / 返回条数；没有返回记 0。 */
export function precisionAtK(hits, expected, k = 5) {
  const list = normalizeHits(hits).slice(0, k)
  if (list.length === 0) return 0
  const targets = Array.isArray(expected) ? expected : []
  const hitCount = list.filter((hit) => targets.some((target) => matches(hit, target))).length
  return hitCount / list.length
}

/** 前 k 条覆盖了期望项的多少比例。 */
export function recallAtK(hits, expected, k = 5) {
  const targets = Array.isArray(expected) ? expected : []
  if (targets.length === 0) return 1
  return matchedCount(hits.slice(0, k), targets) / targets.length
}

export function degradedRate(hits) {
  const list = normalizeHits(hits)
  if (list.length === 0) return 0
  return list.filter((hit) => hit.degraded).length / list.length
}

export function evaluateCase(testCase, k = 5) {
  const hits = normalizeHits(testCase?.hits)
  const expected = Array.isArray(testCase?.expected) ? testCase.expected : []
  return {
    id: String(testCase?.id ?? ''),
    query: String(testCase?.query ?? ''),
    hit: hitAtK(hits, expected, k),
    rank: firstHitRank(hits, expected),
    mrr: mrr(hits, expected),
    precision: precisionAtK(hits, expected, k),
    recall: recallAtK(hits, expected, k),
    degraded: degradedRate(hits),
    returned: hits.length,
  }
}

export function summarize(cases, k = 5) {
  const rows = (Array.isArray(cases) ? cases : []).map((testCase) => evaluateCase(testCase, k))
  const total = rows.length
  const ratio = (predicate) => (total === 0 ? 0 : rows.filter(predicate).length / total)
  const mean = (pick) => (total === 0 ? 0 : rows.reduce((sum, row) => sum + pick(row), 0) / total)
  return {
    total,
    hitRate: ratio((row) => row.hit),
    mrr: mean((row) => row.mrr),
    precision: mean((row) => row.precision),
    recall: mean((row) => row.recall),
    degradedRate: mean((row) => row.degraded),
    missed: rows.filter((row) => !row.hit).map((row) => ({ id: row.id, query: row.query, rank: row.rank })),
    rows,
  }
}

/**
 * 阈值判定：thresholds 里出现的键都必须达标，degradedRate 是「越小越好」，其余「越大越好」。
 * 返回 { ok, failures: [{ metric, actual, expected, direction }] }。
 */
export function checkThresholds(summary, thresholds = {}) {
  const failures = []
  for (const [metric, expected] of Object.entries(thresholds)) {
    const actual = summary?.[metric]
    if (typeof actual !== 'number' || Number.isNaN(actual)) {
      failures.push({ metric, actual, expected, direction: 'missing' })
      continue
    }
    const worse = metric === 'degradedRate' ? actual > expected : actual < expected
    if (worse) {
      failures.push({ metric, actual, expected, direction: metric === 'degradedRate' ? '<=' : '>=' })
    }
  }
  return { ok: failures.length === 0, failures }
}
