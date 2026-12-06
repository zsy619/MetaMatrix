import { describe, expect, it } from 'vitest'
import { computeScaledSize } from './rteImageCompress'

describe('图片压缩尺寸换算', () => {
  it('长边超限时等比缩放', () => {
    expect(computeScaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
  })

  it('小于上限时不放大', () => {
    expect(computeScaledSize(320, 240, 1600)).toEqual({ width: 320, height: 240 })
  })

  it('极端长宽比也不会出现 0 像素', () => {
    const size = computeScaledSize(10000, 1, 1600)
    expect(size.width).toBe(1600)
    expect(size.height).toBe(1)
  })
})
