/** 与后端 defaultNodeIcon / cleanNodeIcon 对齐（条 98）。 */
export type KbNodeType =
  | 'folder'
  | 'doc'
  | 'canvas'
  | 'note'
  | 'sheet'
  | 'mindmap'
  | 'attachment'
  | 'shortcut'
  | string

export function defaultNodeIcon(nodeType: KbNodeType): string {
  switch (nodeType) {
    case 'folder':
      return '📁'
    case 'canvas':
      return '🖼️'
    case 'note':
      return '📌'
    case 'sheet':
      return '📊'
    case 'mindmap':
      return '🧠'
    case 'attachment':
      return '📎'
    case 'shortcut':
      return '🔗'
    default:
      return '📄'
  }
}

export function iconForNode(node: { icon?: string | null; nodeType: string }): string {
  const raw = (node.icon || '').trim()
  if (raw) return raw
  return defaultNodeIcon(node.nodeType)
}
