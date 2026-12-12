/**
 * 条 96：多维表作为知识节点的编辑 / 分享权限判断（可测）。
 * 与空间成员角色对齐：owner / admin / editor 可编辑与发起分享；viewer 只读。
 */
export type KbSheetSpaceMemberLike = {
  isOwner?: boolean
  role?: string
}

export function canEditSheetBySpaceMember(
  mine: KbSheetSpaceMemberLike | null | undefined,
): boolean {
  if (!mine) return false
  if (mine.isOwner) return true
  const role = String(mine.role || '').toLowerCase()
  return role === 'admin' || role === 'editor'
}

/** ShareDialog 挂多维表节点时的最小 props 合同。 */
export function sheetShareDialogProps(projectId: string, nodeId: string) {
  return {
    projectId,
    nodeId,
    kind: 'sheet' as const,
  }
}
