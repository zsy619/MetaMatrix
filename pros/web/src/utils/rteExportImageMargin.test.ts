// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EXPORT_IMAGE_MARGIN,
  EXPORT_IMAGE_MARGIN_PRESETS,
  exportImageMarginLabel,
  exportImageMarginPx,
  fitMarginToBudget,
  padCanvasWithMargin,
  paddedCanvasSize,
  paddedPixelCount,
} from './rteExportImageMargin'

describe('导出图片边距', () => {
  it('四档边距依次是 0 / 16 / 32 / 64', () => {
    expect(EXPORT_IMAGE_MARGIN_PRESETS.map((item) => item.px)).toEqual([0, 16, 32, 64])
    expect(exportImageMarginPx('none')).toBe(0)
    expect(exportImageMarginPx('narrow')).toBe(16)
    expect(exportImageMarginPx('standard')).toBe(32)
    expect(exportImageMarginPx('wide')).toBe(64)
  })

  it('未知档位退回默认档', () => {
    expect(exportImageMarginPx('nope')).toBe(exportImageMarginPx(DEFAULT_EXPORT_IMAGE_MARGIN))
    expect(exportImageMarginLabel('nope')).toBe('标准')
    expect(exportImageMarginLabel('wide')).toBe('宽')
  })

  it('补边距后的画布四周各留出边距', () => {
    expect(paddedCanvasSize(100, 200, 32)).toEqual({ width: 164, height: 264 })
    expect(paddedCanvasSize(100, 200, 0)).toEqual({ width: 100, height: 200 })
    expect(paddedPixelCount(100, 200, 32, 2)).toBe(328 * 528)
  })

  it('预算不够时逐档收窄边距，实在放不下就无边距', () => {
    // 1000×1000 加 64px 边距 → 1128×1128 = 1272384 像素，超出 1000000 预算。
    expect(fitMarginToBudget(1000, 1000, 64, 1_000_000)).toBeLessThan(64)
    expect(paddedPixelCount(1000, 1000, fitMarginToBudget(1000, 1000, 64, 1_000_000), 1)).toBeLessThanOrEqual(
      1_000_000,
    )
    expect(fitMarginToBudget(10_000, 10_000, 64, 1_000_000)).toBe(0)
  })

  it('无边距时直接返回原画布', () => {
    const canvas = document.createElement('canvas')
    canvas.width = 10
    canvas.height = 20
    expect(padCanvasWithMargin(canvas, 0)).toBe(canvas)
  })
})
