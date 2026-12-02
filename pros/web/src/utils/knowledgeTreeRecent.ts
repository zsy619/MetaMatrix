/**
 * 节点「最近打开」记录（清单 #43）。
 *
 * 只存节点 id + 时间戳，不含任何鉴权信息，因此允许放 localStorage。
 * 上限 200 条，超出按时间倒序淘汰最旧的。
 */

export const RECENT_OPENED_KEY = 'metamatrix:kb:recent-opened'
export const RECENT_OPENED_LIMIT = 200

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type RecentOpenedMap = Record<string, number>

export function readRecentOpened(store?: StorageLike | null): RecentOpenedMap {
  if (!store) return {}
  try {
    const raw = store.getItem(RECENT_OPENED_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: RecentOpenedMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const ts = typeof value === 'number' && Number.isFinite(value) ? value : Number(value)
      if (Number.isFinite(ts) && ts > 0) out[key] = ts
    }
    return out
  } catch {
    return {}
  }
}

/** 记录一次打开，并裁剪到上限。返回写入后的新映射。 */
export function recordOpened(
  store: StorageLike | null | undefined,
  id: string,
  at: number = Date.now(),
): RecentOpenedMap {
  if (!id) return {}
  const current = readRecentOpened(store)
  current[id] = at
  const entries = Object.entries(current)
    .sort((a, b) => b[1] - a[1])
    .slice(0, RECENT_OPENED_LIMIT)
  const next: RecentOpenedMap = {}
  for (const [key, ts] of entries) next[key] = ts
  try {
    store?.setItem(RECENT_OPENED_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式 / 配额满：静默降级，不影响主流程。
  }
  return next
}

export function getRecentOpenedAt(
  map: RecentOpenedMap | null | undefined,
  id: string,
): number | null {
  if (!map || !id) return null
  const ts = map[id]
  return typeof ts === 'number' && Number.isFinite(ts) ? ts : null
}

/**
 * 「最近查看」展示文案。
 * - 1 分钟内 → 刚刚打开
 * - 1 小时内 → N 分钟前打开
 * - 24 小时内 → N 小时前打开
 * - 30 天内 → N 天前打开
 * - 更早 → M 月 D 日打开
 */
export function formatRecentOpened(at: number, now: number = Date.now()): string {
  if (!Number.isFinite(at) || at <= 0) return ''
  const diff = Math.max(0, now - at)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚打开'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前打开`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前打开`
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前打开`
  const date = new Date(at)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日打开`
}
