/**
 * 块身份重映射：块被复制 / 粘贴后 id 变了，指向它的引用也要跟着变。
 *
 * 复制一个含交叉引用的章节时，粘贴出来的块会拿到新的 data-block-id，
 * 但引用（crossRef 的 targetId）还指着源文档的旧 id——
 * 结果就是「复制过来的引用点不动 / 提示目标已丢失」。
 *
 * 这里提供纯函数：
 *   - collectReferenceTargets：扫出节点 / 标记里指向块 id 的位置；
 *   - remapReferenceTargets：按 old→new 映射改写引用。
 */

/** 引用目标可能出现的属性名。 */
export const REFERENCE_ATTRS = [
  'targetId',
  'targetBlockId',
  'xrefId',
  'data-xref-id',
  'data-bookmark-id',
] as const

export type RemapNode = {
  type: { name: string }
  attrs: Record<string, unknown>
  marks?: ReadonlyArray<{ type: { name: string }; attrs: Record<string, unknown> }>
}

export type IdMap = Map<string, string>

/**
 * 按映射改写一份属性表。
 *
 * 返回新属性表；没有命中映射时返回 null（调用方可以省掉重建节点）。
 */
export function remapAttrs(
  attrs: Record<string, unknown>,
  idMap: IdMap,
): Record<string, unknown> | null {
  let next: Record<string, unknown> | null = null
  for (const name of REFERENCE_ATTRS) {
    const value = attrs?.[name]
    if (typeof value !== 'string' || !value.trim()) continue
    const replaced = idMap.get(value.trim())
    if (!replaced || replaced === value) continue
    if (!next) next = { ...attrs }
    next[name] = replaced
  }
  return next
}

/**
 * 找出节点与标记里所有「指向块 id 的属性」。
 *
 * 返回的是「属性名 → 当前值」的列表，便于调用方决定怎么改写。
 */
export function collectReferenceTargets(node: RemapNode): { scope: 'node' | 'mark'; name: string; value: string }[] {
  const out: { scope: 'node' | 'mark'; name: string; value: string }[] = []
  for (const name of REFERENCE_ATTRS) {
    const value = node.attrs?.[name]
    if (typeof value === 'string' && value.trim()) {
      out.push({ scope: 'node', name, value: value.trim() })
    }
  }
  for (const mark of node.marks ?? []) {
    for (const name of REFERENCE_ATTRS) {
      const value = mark.attrs?.[name]
      if (typeof value === 'string' && value.trim()) {
        out.push({ scope: 'mark', name, value: value.trim() })
      }
    }
  }
  return out
}

/**
 * 按映射改写节点 / 标记里的引用目标。
 *
 * 返回是否发生了改写。idMap 里没有的目标保持原样（可能指向别的文档）。
 */
export function remapReferenceTargets(node: RemapNode, idMap: IdMap): boolean {
  let changed = false
  for (const name of REFERENCE_ATTRS) {
    const value = node.attrs?.[name]
    if (typeof value !== 'string' || !value.trim()) continue
    const next = idMap.get(value.trim())
    if (next && next !== value) {
      node.attrs = { ...node.attrs, [name]: next }
      changed = true
    }
  }
  for (const mark of node.marks ?? []) {
    for (const name of REFERENCE_ATTRS) {
      const value = mark.attrs?.[name]
      if (typeof value !== 'string' || !value.trim()) continue
      const next = idMap.get(value.trim())
      if (next && next !== value) {
        mark.attrs = { ...mark.attrs, [name]: next }
        changed = true
      }
    }
  }
  return changed
}

/** 从 HTML 文本里取出所有 data-block-id（用于粗粒度建表）。 */
export function collectBlockIdsFromHtml(html: string): string[] {
  const out: string[] = []
  const re = /data-block-id="([^"]+)"/g
  let match: RegExpExecArray | null
  while ((match = re.exec(html)) !== null) {
    const id = match[1].trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}
