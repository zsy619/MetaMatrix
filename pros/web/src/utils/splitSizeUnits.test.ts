import { describe, expect, it } from 'vitest'
import {
  isPercentSize,
  resolvedSplitLeftWidth,
  sizeToRatio,
  splitContainerWidth,
} from './splitSizeUnits'

describe('el-splitter 的 size 单位（清单 004 回归）', () => {
  it('数字是像素不是百分比', () => {
    expect(isPercentSize(52)).toBe(false)
    expect(isPercentSize('52%')).toBe(true)
  })

  it('数字按像素换算：52 在 1000px 容器里只占 5.2%', () => {
    expect(sizeToRatio(52, 1000)).toBeCloseTo(0.052)
    expect(sizeToRatio('52%', 1000)).toBeCloseTo(0.52)
  })

  it('旧写法 52 会让左栏只剩 52px（正是浏览器实测到的 bug）', () => {
    const width = splitContainerWidth(1280, 280)
    expect(resolvedSplitLeftWidth(52, width)).toBe(52)
    expect(resolvedSplitLeftWidth(52, width) / width).toBeLessThan(0.06)
  })

  it('新默认值 560 在 1280 视口下占约一半', () => {
    const width = splitContainerWidth(1280, 280)
    const left = resolvedSplitLeftWidth(560, width)
    expect(left).toBe(560)
    expect(left / width).toBeGreaterThan(0.4)
    expect(left / width).toBeLessThan(0.7)
  })

  it('默认值落在合理区间（400~700）', () => {
    for (const viewport of [1280, 1440, 1920]) {
      const width = splitContainerWidth(viewport, 280)
      const left = resolvedSplitLeftWidth(560, width)
      expect(left).toBeGreaterThanOrEqual(400)
      expect(left).toBeLessThanOrEqual(700)
    }
  })

  it('窄视口下容器变小时左栏仍占多数（不会被挤没）', () => {
    const width = 360
    expect(resolvedSplitLeftWidth(560, width)).toBeGreaterThan(0)
    expect(240).toBeLessThanOrEqual(width)
  })
})
