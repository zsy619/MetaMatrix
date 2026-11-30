/**
 * 知识库左侧目录树：新建 / 导入的挂载位置。
 * 有选中节点时挂到它下面；没有选中则挂到根节点。
 * explicitParentId 有传入时优先（例如在文件夹面板里点「新建」）。
 */
export function resolveCreateParent(
  explicitParentId: string | null | undefined,
  selectedId: string | null | undefined,
): string | null {
  if (explicitParentId !== undefined) {
    const id = explicitParentId?.trim()
    return id ? id : null
  }
  const id = selectedId?.trim()
  return id ? id : null
}
