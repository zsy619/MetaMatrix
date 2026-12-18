/**
 * 正文右键菜单（飞书式）。
 *
 * 现状：正文里右键只有浏览器原生菜单，切/复制/加粗/评论都要重新去工具栏点一遍。
 * 目标：对齐飞书 —— 右键直接给出「剪切 / 复制 / 粘贴 + 行内格式 + 链接 / 评论 + 清格式 / 删除」。
 *
 * 这里只放纯函数（菜单项怎么排、什么状态可点），便于单测；
 * 真正的交互在 `components/rte/composables/useRteContextMenu.ts`。
 */

export type RteContextMenuAction =
  | 'cut'
  | 'copy'
  | 'paste'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'highlight'
  | 'link'
  | 'comment'
  | 'clearFormat'
  | 'delete'

export type RteContextMenuItem = {
  action: RteContextMenuAction
  label: string
  /** 快捷键提示（如 ⌘X）。 */
  hint?: string
  /** 与上一项之间插入分隔线。 */
  separatorBefore?: boolean
  /** 危险操作（删除）。 */
  danger?: boolean
  /** 当前状态（如已加粗）。 */
  active?: boolean
  disabled?: boolean
}

export type RteContextMenuState = {
  /** 是否有选区（没有选区时剪切/复制/清格式/删除都不可用）。 */
  hasSelection: boolean
  /** 编辑器是否可写。 */
  editable?: boolean
  /** 剪贴板里是否有可粘贴内容。 */
  canPaste?: boolean
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  highlight?: boolean
  /** 光标在链接里（菜单显示「编辑链接」而不是「插入链接」）。 */
  link?: boolean
  /** 宿主是否允许评论。 */
  canComment?: boolean
}

function item(
  action: RteContextMenuAction,
  label: string,
  extra: Partial<RteContextMenuItem> = {},
): RteContextMenuItem {
  return { action, label, ...extra }
}

/**
 * 按当前状态生成菜单项。
 *
 * 分组顺序与飞书一致：
 * 1. 剪贴板（剪切 / 复制 / 粘贴）
 * 2. 行内格式（加粗 / 斜体 / 下划线 / 删除线 / 行内代码 / 高亮）
 * 3. 插入类（链接 / 评论）
 * 4. 危险类（清除格式 / 删除）
 */
export function buildRteContextMenuItems(state: RteContextMenuState): RteContextMenuItem[] {
  const editable = state.editable !== false
  const hasSelection = !!state.hasSelection
  const formatDisabled = !editable
  const items: RteContextMenuItem[] = [
    item('cut', '剪切', { hint: '⌘X', disabled: !hasSelection || !editable }),
    item('copy', '复制', { hint: '⌘C', disabled: !hasSelection }),
    item('paste', '粘贴', { hint: '⌘V', disabled: !editable || state.canPaste === false }),
    item('bold', '加粗', {
      hint: '⌘B',
      active: !!state.bold,
      disabled: formatDisabled,
      separatorBefore: true,
    }),
    item('italic', '斜体', { hint: '⌘I', active: !!state.italic, disabled: formatDisabled }),
    item('underline', '下划线', { active: !!state.underline, disabled: formatDisabled }),
    item('strike', '删除线', { active: !!state.strike, disabled: formatDisabled }),
    item('code', '行内代码', { active: !!state.code, disabled: formatDisabled }),
    item('highlight', '高亮', { active: !!state.highlight, disabled: formatDisabled }),
    item('link', state.link ? '编辑链接' : '插入链接', {
      active: !!state.link,
      disabled: formatDisabled,
      separatorBefore: true,
    }),
  ]

  if (state.canComment !== false) {
    items.push(item('comment', '添加评论', { disabled: !editable }))
  }

  items.push(
    item('clearFormat', '清除格式', { disabled: !hasSelection || !editable, separatorBefore: true }),
    item('delete', '删除', { hint: 'Del', danger: true, disabled: !hasSelection || !editable }),
  )
  return items
}

/** 菜单在视口里的落点：优先贴着右键点，越界时收进来。 */
export function resolveContextMenuPosition(
  x: number,
  y: number,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  padding = 8,
): { x: number; y: number } {
  const maxX = Math.max(padding, viewport.width - size.width - padding)
  const maxY = Math.max(padding, viewport.height - size.height - padding)
  return {
    x: Math.min(Math.max(padding, x), maxX),
    y: Math.min(Math.max(padding, y), maxY),
  }
}

