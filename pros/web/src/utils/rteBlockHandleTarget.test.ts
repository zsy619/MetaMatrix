import { describe, expect, it } from 'vitest'
import { pickBlockHandleTarget, type BlockCandidate } from './rteBlockHandleTarget'

function block(index: number, top: number, bottom: number, left = 100, right = 600): BlockCandidate {
  return { index, top, bottom, left, right }
}

describe('块手柄目标判定', () => {
  const blocks = [block(0, 0, 40), block(1, 44, 84), block(2, 88, 128)]

  it('指针在块内 → 命中该块', () => {
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 20 })?.index).toBe(0)
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 60 })?.index).toBe(1)
  })

  it('指针落在块间缝隙（4px）→ 仍然命中最近块，不再闪断', () => {
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 42 })?.index).toBe(0)
    // 86 距上下两块都是 2px（平手取靠前的）；87 明确更靠近下一块
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 86 })?.index).toBe(1)
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 87 })?.index).toBe(2)
  })

  it('离所有块都超过容差 → 不显示手柄', () => {
    expect(pickBlockHandleTarget(blocks, { x: 300, y: 400 })).toBeNull()
    expect(pickBlockHandleTarget([], { x: 0, y: 0 })).toBeNull()
  })

  it('矩形重叠时取面积更小的（更内层）那个', () => {
    const outer = block(0, 0, 200, 100, 700)
    const inner = block(1, 50, 90, 120, 400)
    expect(pickBlockHandleTarget([outer, inner], { x: 200, y: 70 })?.index).toBe(1)
    // 指针在 outer 内、inner 外 → outer
    expect(pickBlockHandleTarget([outer, inner], { x: 600, y: 150 })?.index).toBe(0)
  })

  it('指针在块的横向范围之外不算包含（避免整行留白误判）', () => {
    // y 在块内但 x 在右边界外 → 走「最近」分支；仍在容差内(垂直距离 0) → 命中
    expect(pickBlockHandleTarget(blocks, { x: 900, y: 20 })?.index).toBe(0)
  })
})
