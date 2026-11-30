/**
 * 知识库左侧目录树：新建 / 导入的挂载位置。
 * 有选中节点时挂到它下面；没有选中则挂到根节点。
 * explicitParentId 有传入时优先（例如在文件夹面板里点「新建」）。
 *
 * validIds 是当前树上真实存在的节点 id 集合：选中节点被删掉 / 移入回收站后，
 * 继续拿它当父级会让后端返回「节点不存在」，这里直接回退到根。
 */
export function resolveCreateParent(
  explicitParentId: string | null | undefined,
  selectedId: string | null | undefined,
  validIds?: Iterable<string> | null,
): string | null {
  if (explicitParentId !== undefined) {
    const id = explicitParentId?.trim()
    return id && isValid(id, validIds) ? id : null
  }
  const id = selectedId?.trim()
  return id && isValid(id, validIds) ? id : null
}

/** 父级是否还能用：给了有效集合时，集合外的 id 一律视为已失效。 */
function isValid(id: string, validIds?: Iterable<string> | null): boolean {
  if (!validIds) return true
  for (const item of validIds) {
    if (item === id) return true
  }
  return false
}
