import { describe, expect, it } from 'vitest'
import {
  pickNearestByDistance,
  pickScoredBlock,
  scoreBlockCandidate,
  type NestedBlockCandidate,
} from './rteBlockHandleScore'

function c(over: Partial<NestedBlockCandidate>): NestedBlockCandidate {
  return {
    index: 0,
    depth: 0,
    containerType: 'paragraph',
    type: 'paragraph',
    top: 0,
    bottom: 40,
    left: 100,
    right: 600,
    ...over,
  }
}

describe('块手柄嵌套打分', () => {
  it('指针在列表项内 → 选内层列表项，不选外层列表', () => {
    const outer = c({ index: 0, depth: 0, containerType: 'bulletList', type: 'bulletList', top: 0, bottom: 120 })
    const item = c({ index: 1, depth: 1, containerType: 'bulletList', type: 'listItem', top: 20, bottom: 50, left: 140, right: 580 })
    const picked = pickScoredBlock([outer, item], { x: 300, y: 30 }, { allowedContainers: ['bulletList'] })
    expect(picked?.index).toBe(1)
  })

  it('容器不在白名单 → 嵌套候选不可选，回落到顶层块', () => {
    const outer = c({ index: 0, depth: 0, containerType: 'blockquote', type: 'blockquote', top: 0, bottom: 120 })
    const inner = c({ index: 1, depth: 1, containerType: 'blockquote', type: 'paragraph', top: 20, bottom: 50 })
    const picked = pickScoredBlock([outer, inner], { x: 300, y: 30 }, { allowedContainers: ['bulletList'] })
    expect(picked?.index).toBe(0)
  })

  it('没给白名单时只有顶层块可选', () => {
    const outer = c({ index: 0, depth: 0, top: 0, bottom: 120 })
    const inner = c({ index: 1, depth: 1, top: 20, bottom: 50 })
    expect(pickScoredBlock([outer, inner], { x: 300, y: 30 })?.index).toBe(0)
  })

  it('指针不在任何块内 → 打分阶段不选（交给缝隙兜底）', () => {
    const blocks = [c({ index: 0, top: 0, bottom: 40 }), c({ index: 1, top: 60, bottom: 100 })]
    expect(pickScoredBlock(blocks, { x: 300, y: 400 })).toBeNull()
    // 缝隙里（容差 8px）兜底能命中
    expect(pickNearestByDistance(blocks, { x: 300, y: 46 })?.index).toBe(0)
    expect(pickNearestByDistance(blocks, { x: 300, y: 52 })?.index).toBe(1)
    expect(pickNearestByDistance(blocks, { x: 300, y: 400 })).toBeNull()
  })

  it('深度与边缘距离都会加分：贴边的内层比居中的外层更该被选', () => {
    const outer = c({ index: 0, depth: 0, top: 0, bottom: 200, left: 100, right: 600 })
    const inner = c({ index: 1, depth: 1, containerType: 'bulletList', top: 100, bottom: 140, left: 100, right: 110 })
    // 指针贴 inner 左边缘 → inner 的边缘距离几乎为 0
    const picked = pickScoredBlock([outer, inner], { x: 102, y: 120 }, { allowedContainers: ['bulletList'] })
    expect(picked?.index).toBe(1)
  })

  it('白名单外的嵌套候选直接判 -1', () => {
    const inner = c({ depth: 1, containerType: 'codeBlock' })
    expect(scoreBlockCandidate(inner, { x: 300, y: 20 }, { allowedContainers: ['bulletList'] })).toBe(-1)
  })
})
