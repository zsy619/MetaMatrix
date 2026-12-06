import { describe, expect, it } from 'vitest'
import { computeBubblePlacement } from './rteBubblePlacement'

const bounds = { top: 349, bottom: 899, left: 280, right: 1080 }

describe('computeBubblePlacement', () => {
  it('默认放在选区上方并水平居中', () => {
    const r = computeBubblePlacement({
      selection: { top: 500, bottom: 530, left: 500, right: 700 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.side).toBe('above')
    expect(r.top).toBe(500 - 10 - 36)
    expect(r.left).toBe(600 - 200)
  })

  it('上方被吸顶工具栏挡住时翻到选区下方', () => {
    const r = computeBubblePlacement({
      selection: { top: 360, bottom: 390, left: 500, right: 700 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.side).toBe('below')
    expect(r.top).toBe(390 + 10)
    expect(r.top).toBeGreaterThanOrEqual(349)
  })

  it('顶部永远不会压到工具栏下沿', () => {
    const r = computeBubblePlacement({
      selection: { top: 300, bottom: 320, left: 400, right: 500 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.top).toBeGreaterThanOrEqual(349)
  })

  it('横向夹在正文区内，不溢出到右侧大纲面板', () => {
    const r = computeBubblePlacement({
      selection: { top: 500, bottom: 530, left: 1000, right: 1060 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.left + 400).toBeLessThanOrEqual(1080)
    expect(r.left).toBeGreaterThanOrEqual(280)
  })

  it('浮条比正文区还宽时左对齐正文区（调用方需用 max-width 兜底）', () => {
    const r = computeBubblePlacement({
      selection: { top: 500, bottom: 530, left: 500, right: 700 },
      bubble: { width: 1200, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.left).toBe(288)
  })

  it('左边界也不会溢出正文区', () => {
    const r = computeBubblePlacement({
      selection: { top: 500, bottom: 530, left: 300, right: 340 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.left).toBeGreaterThanOrEqual(280)
  })

  it('底部空间不足时纵向夹在区域底部', () => {
    const r = computeBubblePlacement({
      selection: { top: 860, bottom: 895, left: 500, right: 700 },
      bubble: { width: 400, height: 36 },
      bounds,
      ceiling: 349,
    })
    expect(r.top).toBeLessThanOrEqual(899 - 36)
    expect(r.top).toBeGreaterThanOrEqual(349)
  })
})
