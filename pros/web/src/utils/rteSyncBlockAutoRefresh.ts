/**
 * 跨文档同步块的自动刷新。
 *
 * 同步块原本只有「手动点刷新」：来源改了以后，要人自己去点一次。
 * 这里补一条后台线路：编辑器打开后按固定间隔检查一遍，
 * 过期（超过间隔没同步过）的同步块自动重新抓一次来源正文。
 *
 * 只在「已同步」状态下自动刷新：
 * - 失效（来源被删 / 没权限）不该反复去请求，改状态由人点「重试」；
 * - 网络抖动造成的错误同样不自动重试，避免把正文刷成错误态。
 */
import type { Node as PmNode } from '@tiptap/pm/model'

/**
 * 自动刷新检查间隔（毫秒）。
 *
 * 飞书的跨文档引用是「近实时」的：来源改了，引用块很快跟上。
 * 这里把检查间隔从 5 分钟收紧到 60 秒；
 * 真正的请求只在块确实过期（syncedAt 超过间隔）时才发，
 * 页面不可见时也不检查，所以后台标签页不会空转。
 */
export const SYNC_AUTO_REFRESH_INTERVAL_MS = 60 * 1000

/** 同步时间戳（`2026-12-16 10:30`）→ 毫秒时间戳；解析不了返回 NaN。 */
export function parseSyncTime(raw: string | undefined): number {
  const text = (raw || '').trim()
  if (!text) return Number.NaN
  const parsed = Date.parse(text.replace(' ', 'T'))
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

/** 这个同步块是不是该自动刷新了。 */
export function isStaleSyncBlock(
  attrs: { syncedAt?: string; status?: string },
  now: number = Date.now(),
  interval: number = SYNC_AUTO_REFRESH_INTERVAL_MS,
): boolean {
  if ((attrs.status || 'synced') !== 'synced') return false
  const at = parseSyncTime(attrs.syncedAt)
  if (!Number.isFinite(at)) return true
  return now - at >= interval
}

/** 文档里所有该刷新没刷新的同步块位置。 */
export function staleSyncBlockPositions(
  doc: PmNode,
  now: number = Date.now(),
  interval: number = SYNC_AUTO_REFRESH_INTERVAL_MS,
): number[] {
  const positions: number[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'syncBlock') return true
    const attrs = node.attrs as { syncedAt?: string; status?: string }
    if (isStaleSyncBlock(attrs, now, interval)) positions.push(pos)
    return true
  })
  return positions
}
