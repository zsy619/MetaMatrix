/**
 * 条 91：目录树重命名冲突提示（可测）。
 * 后端 expectedUpdatedAt / ErrNodeVersionConflict → 409 node_version_conflict；
 * 同级同名 → node_title_conflict。不做树 CRDT，只给可操作的冲突文案。
 */
export type KbTreeRenameConflictKind = 'version' | 'title' | 'other'

export function classifyKbTreeRenameConflict(message: string): KbTreeRenameConflictKind {
  const msg = String(message || '')
  if (/version conflict|node_version_conflict|其他人刚改/i.test(msg)) return 'version'
  if (/sibling title|node_title_conflict|同名/i.test(msg)) return 'title'
  return 'other'
}

export function kbTreeRenameConflictMessage(message: string): string {
  switch (classifyKbTreeRenameConflict(message)) {
    case 'version':
      return '重命名冲突：其他人刚改过这个节点，请刷新后重试'
    case 'title':
      return '同级已有同名节点'
    default:
      return '重命名失败'
  }
}
