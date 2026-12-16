// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  LONG_PRESS_MS,
  MOVE_TOLERANCE_PX,
  blockIndexAtPoint,
  movedBeyond,
  pinchZoom,
  touchDistance,
} from './rteMobileGestures'

function fakeRect(left: number, top: number, width = 100, height = 40): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

describe('移动端手势判定', () => {
  it('两点距离算得对', () => {
    expect(touchDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })

  it('抖动在容差内不算移动', () => {
    expect(movedBeyond({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(false)
    expect(movedBeyond({ x: 0, y: 0 }, { x: MOVE_TOLERANCE_PX + 1, y: 0 })).toBe(true)
  })

  it('长按时长有明确下限', () => {
    expect(LONG_PRESS_MS).toBeGreaterThanOrEqual(300)
    expect(LONG_PRESS_MS).toBeLessThanOrEqual(800)
  })

  it('双指张开放大、捏合缩小，并落到最近档位', () => {
    const presets = [0.75, 0.9, 1, 1.25, 1.5]
    expect(pinchZoom(1, 100, 160, presets)).toBe(1.5)
    expect(pinchZoom(1, 100, 55, presets)).toBe(0.75)
    expect(pinchZoom(1, 100, 100, presets)).toBe(1)
  })

  it('起始距离异常时保持原倍率', () => {
    expect(pinchZoom(1.25, 0, 100, [1, 1.25])).toBe(1.25)
  })

  it('按坐标命中顶层块', () => {
    const a = document.createElement('p')
    const b = document.createElement('p')
    a.getBoundingClientRect = () => fakeRect(0, 0)
    b.getBoundingClientRect = () => fakeRect(0, 50)
    expect(blockIndexAtPoint([a, b], 10, 10)).toBe(0)
    expect(blockIndexAtPoint([a, b], 10, 60)).toBe(1)
    expect(blockIndexAtPoint([a, b], 10, 200)).toBe(-1)
  })
})
