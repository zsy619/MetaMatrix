/**
 * 选区浮动工具条（气泡）定位。
 *
 * 纯函数，便于单测：
 * - 选区上方空间不够（被吸顶工具栏挡住）时翻到选区下方；
 * - 横向夹在正文可视区（.rte-canvas）内，避免被右侧大纲面板压住；
 * - 纵向夹在工具栏下沿与正文区底边之间，任何情况下都不被吸顶栏遮挡。
 *
 * 坐标系统一为视口坐标（client rect）。
 */

export interface BubbleRect {
  top: number
  bottom: number
  left: number
  right: number
}

export interface BubbleSize {
  width: number
  height: number
}

export interface BubblePlacementInput {
  /** 选区在视口中的矩形 */
  selection: BubbleRect
  /** 浮条自身尺寸 */
  bubble: BubbleSize
  /** 正文可视区（.rte-canvas）在视口中的矩形 */
  bounds: BubbleRect
  /** 吸顶工具栏下沿（视口坐标）；没有则传 0 */
  ceiling: number
  /** 浮条与选区的间距 */
  gap?: number
  /** 与区域边缘的最小间距 */
  margin?: number
}

export interface BubblePlacement {
  /** 视口坐标 */
  top: number
  left: number
  /** 浮条相对选区的位置 */
  side: 'above' | 'below'
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

/**
 * 计算浮条位置。
 *
 * 规则：
 * 1. 可用上沿 = max(工具栏下沿, 正文区上沿)，保证浮条不压在吸顶工具栏下；
 * 2. 上方放得下就放上方，否则放下方；两侧都放不下时取空间更大的一侧；
 * 3. 纵向始终夹在可用区域内，横向以选区中心对齐并夹在正文区内；
 * 4. 浮条比正文区还宽时左对齐正文区，不再溢出到大纲面板下方。
 */
export function computeBubblePlacement(input: BubblePlacementInput): BubblePlacement {
  const gap = input.gap ?? 10
  const margin = input.margin ?? 8
  const { selection, bubble, bounds } = input

  const regionTop = Math.max(input.ceiling, bounds.top, margin)
  const regionBottom = Math.max(regionTop, bounds.bottom)

  const spaceAbove = selection.top - regionTop - gap
  const spaceBelow = regionBottom - selection.bottom - gap

  const side: 'above' | 'below' =
    spaceAbove >= bubble.height
      ? 'above'
      : spaceBelow >= bubble.height
        ? 'below'
        : spaceAbove >= spaceBelow
          ? 'above'
          : 'below'

  let top = side === 'above' ? selection.top - gap - bubble.height : selection.bottom + gap
  top = clamp(top, regionTop, Math.max(regionTop, regionBottom - bubble.height))

  const selectionCenter = (selection.left + selection.right) / 2
  const maxLeft = bounds.right - bubble.width - margin
  const minLeft = bounds.left + margin
  let left = selectionCenter - bubble.width / 2
  left = maxLeft >= minLeft ? clamp(left, minLeft, maxLeft) : minLeft

  return { top, left, side }
}
