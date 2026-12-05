import type { PanelRevision } from './rteRevisions'

/**
 * 面板正文版本的存放位置。
 *
 * - `document`：写进画布文档 JSON 的 `editorRevisionsByPanelId`，随文档一起保存、同步给协作者。
 * - `session`：只留在本次打开的内存里，刷新即失。
 *
 * 知识库文档页（DocView）不托管画布文档 JSON，若仍按 `document` 写，
 * 版本会被写进「最后一次打开的画布文档」的内存状态 —— 既不落库，又污染别的文档。
 */
export type RevisionHostMode = 'document' | 'session'

/**
 * 判定正文版本应该写到哪里。
 *
 * 规则（任一命中即为 `session`）：
 * 1. 宿主显式声明 `scope: 'session'`；
 * 2. 编辑器所属文档 id 与 store 当前托管的文档 id 不一致（store 里是别的文档）。
 */
export function resolveRevisionHostMode(opts: {
  scope?: RevisionHostMode
  editorDocumentId?: string | null
  storeDocumentId?: string | null
}): RevisionHostMode {
  if (opts.scope === 'session') return 'session'
  const editorId = opts.editorDocumentId || ''
  const storeId = opts.storeDocumentId || ''
  if (editorId && storeId && editorId !== storeId) return 'session'
  return 'document'
}

/** 会话内版本表：按面板 id 存，刷新页面即失效。 */
const sessionRevisions = new Map<string, PanelRevision[]>()

export function readSessionRevisions(panelId: string): PanelRevision[] | undefined {
  if (!panelId) return undefined
  return sessionRevisions.get(panelId)
}

export function writeSessionRevisions(panelId: string, revisions: PanelRevision[]): void {
  if (!panelId) return
  if (!revisions.length) {
    sessionRevisions.delete(panelId)
    return
  }
  sessionRevisions.set(panelId, revisions)
}

export function clearSessionRevisions(panelId: string): void {
  if (!panelId) return
  sessionRevisions.delete(panelId)
}

/** 测试用：清空整张会话版本表。 */
export function resetSessionRevisions(): void {
  sessionRevisions.clear()
}

/** 版本侧栏的说明文案，跟实际存放位置保持一致，不说做不到的话。 */
export function revisionHostNote(mode: RevisionHostMode): string {
  if (mode === 'session') {
    return '版本只存在本次打开的页面里，刷新即失效，也不会写进别的文档。自动记录保留最近 15 次，命名版本保留 8 个。不是多人协作的历史。'
  }
  return '记在这篇画布里，刷新后还在。自动记录保留最近 15 次，命名版本保留 8 个。不是多人协作的历史。'
}
