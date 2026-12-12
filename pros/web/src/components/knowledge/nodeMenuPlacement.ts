/**
 * 知识树节点右键菜单的视口内定位。
 * 菜单项增多后高度可能超过旧的固定预留值，这里按实测尺寸把菜单收回视口，
 * 放不下时给出可用高度，由菜单自身滚动。
 */
export interface NodeMenuPlacementInput {
  x: number
  y: number
  menuWidth: number
  menuHeight: number
  viewportWidth: number
  viewportHeight: number
  margin?: number
}

export interface NodeMenuPlacement {
  left: number
  top: number
  maxHeight: number
}

export function placeNodeMenu(input: NodeMenuPlacementInput): NodeMenuPlacement {
  const m = input.margin ?? 8
  const vw = input.viewportWidth
  const vh = input.viewportHeight
  const viewportMax = Math.max(0, vh - m * 2)
  const height = Math.min(Math.max(0, input.menuHeight), viewportMax)

  let left = input.x
  if (left + input.menuWidth > vw - m) left = vw - m - input.menuWidth
  if (left < m) left = m

  let top = input.y
  if (top + height > vh - m) top = vh - m - height
  if (top < m) top = m

  return { left, top, maxHeight: Math.max(0, Math.min(viewportMax, vh - m - top)) }
}
