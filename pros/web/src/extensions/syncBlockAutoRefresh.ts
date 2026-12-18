/**
 * 同步块的自动刷新插件。
 *
 * 同步块原本只有手动「刷新」：来源改了要人去点。
 * 这里在编辑器打开后按固定间隔检查一遍文档里的同步块，
 * 过期（太久没同步）的自动重新抓一次来源正文。
 *
 * 失败的块不动：失效态（来源被删 / 没权限）和网络抖动都不该被自动刷新改写，
 * 那种情况留给用户点「重试」。
 */
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { fetchDocumentTextSnapshot, getDocumentBlock } from '../api/documents'
import { refreshSyncBlock } from '../utils/rteSyncBlock'
import {
  SYNC_AUTO_REFRESH_INTERVAL_MS,
  staleSyncBlockPositions,
} from '../utils/rteSyncBlockAutoRefresh'

export const syncBlockAutoRefreshKey = new PluginKey('syncBlockAutoRefresh')

export function createSyncBlockAutoRefreshPlugin(options?: {
  intervalMs?: number
  initialDelayMs?: number
}) {
  const interval = options?.intervalMs ?? SYNC_AUTO_REFRESH_INTERVAL_MS
  return new Plugin({
    key: syncBlockAutoRefreshKey,
    view: (view) => {
      let running = false

      const run = async () => {
        if (running || view.isDestroyed) return
        // 页面不可见（切到别的标签页 / 窗口最小化）时不检查：
        // 回来时 visibilitychange 会立刻补一次，不算漏。
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        running = true
        try {
          const positions = staleSyncBlockPositions(view.state.doc, Date.now(), interval)
          for (const pos of positions) {
            if (view.isDestroyed) return
            const node = view.state.doc.nodeAt(pos)
            if (!node || node.type.name !== 'syncBlock') continue
            const documentId = String(node.attrs.documentId || '')
            if (!documentId) continue
            const panelId = String(node.attrs.panelId || '') || undefined
            const blockId = String(node.attrs.blockId || '') || undefined
            const result = await refreshSyncBlock({
              documentId,
              panelId,
              blockId,
              blockFetcher: async (sourceId, sourceBlockId) => {
                const row = await getDocumentBlock(sourceId, sourceBlockId)
                return { text: row.contentText || '' }
              },
              fetcher: fetchDocumentTextSnapshot,
            })
            if (view.isDestroyed) return
            // 抓取失败：保持原状（快照还在），不把块刷成错误态。
            if (!result.ok) continue
            const target = view.state.doc.nodeAt(pos)
            if (!target || target.type.name !== 'syncBlock') continue
            view.dispatch(
              view.state.tr.setNodeMarkup(pos, undefined, {
                ...target.attrs,
                status: 'synced',
                text: result.text,
                panelId: result.panelId || panelId || '',
                syncedAt: result.syncedAt,
                errorMessage: '',
              }),
            )
          }
        } finally {
          running = false
        }
      }

      const timer = setInterval(() => {
        void run()
      }, interval)
      const initial = setTimeout(() => {
        void run()
      }, options?.initialDelayMs ?? 2000)
      // 从别的标签页或窗口回到本文时，立刻检查过期同步块，不必再等下一轮间隔。
      const onVisible = () => {
        if (document.visibilityState === 'visible') void run()
      }
      document.addEventListener('visibilitychange', onVisible)

      return {
        destroy() {
          clearInterval(timer)
          clearTimeout(initial)
          document.removeEventListener('visibilitychange', onVisible)
        },
      }
    },
  })
}
