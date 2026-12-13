import type { DocComment } from '../api/knowledge'

/** 批注列表筛选：全部 / 未解决 / 未读 / 失效归档。 */
export type CommentFilter = 'all' | 'open' | 'unread' | 'detached'

/** 锚点已失效（引用原文被删除，批注保留归档）。 */
export function isDetachedComment(comment: Pick<DocComment, 'anchorState'>): boolean {
  return comment.anchorState === 'detached'
}

/** 失效原因文案。 */
export function detachedReasonText(removedBy?: string): string {
  if (removedBy === 'command') return '所在段落已删除'
  if (removedBy === 'edit') return '引用原文已被删除'
  return '引用原文已不在正文中'
}

/**
 * 按筛选条件挑出要渲染的批注。
 * 「全部 / 未解决 / 未读」只看有效锚点；失效批注只出现在「失效」分组里，避免与正文混淆。
 */
export function filterComments(comments: DocComment[], filter: CommentFilter): DocComment[] {
  const detached = comments.filter(isDetachedComment)
  if (filter === 'detached') return detached
  const live = comments.filter((c) => !isDetachedComment(c))
  if (filter === 'open') return live.filter((c) => !c.resolved)
  if (filter === 'unread') return live.filter((c) => c.unread)
  return live
}
