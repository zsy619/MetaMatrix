/**
 * 空列表项按 Backspace 的判定（飞书式）。
 *
 * 规则很严格，避免抢走 ProseMirror 默认的合并行为：
 * - 光标必须在一个「空的」列表项（listItem / taskItem）里；
 * - 光标必须在这个列表项的最前面（在中间或末尾是删内容，不是提层级）；
 * - 选区必须为空。
 *
 * 返回该往哪提：
 * - 'taskItem' / 'listItem'：提升一级（先试 taskItem，再试 listItem）；
 * - 'paragraph'：已经是最外层，退出列表变成普通段落；
 * - null：不接管，交给默认行为。
 */
import type { EditorState } from '@tiptap/pm/state'

export type ListBackspaceTarget = 'taskItem' | 'listItem' | 'paragraph' | null

export function listBackspaceTarget(state: EditorState): ListBackspaceTarget {
  const { selection } = state
  if (!selection.empty) return null
  const $from = selection.$from
  const depth = $from.depth
  const node = $from.node(depth)
  const parent = depth > 0 ? $from.node(depth - 1) : null
  // 列表项里通常还包一层段落（listItem > paragraph），两种位置都算。
  let listDepth = -1
  if (node.type.name === 'listItem' || node.type.name === 'taskItem') listDepth = depth
  else if (parent && (parent.type.name === 'listItem' || parent.type.name === 'taskItem'))
    listDepth = depth - 1
  if (listDepth < 0) return null
  const listNode = $from.node(listDepth)
  // 列表项里还有内容 → 不接管。
  if (listNode.textContent.trim() !== '') return null
  // 光标不在列表项最前面 → 是往里删内容，不接管。
  // （列表项里通常还有一层段落，光标起点是段落的起点。）
  if (selection.from !== $from.start()) return null
  // 已经在最外层（父级不是列表）：退出去变成段落。
  const containerName = listDepth > 0 ? $from.node(listDepth - 1).type.name : ''
  const nested = containerName.endsWith('List')
  if (!nested) return 'paragraph'
  return listNode.type.name === 'taskItem' ? 'taskItem' : 'listItem'
}
