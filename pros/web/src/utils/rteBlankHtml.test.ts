import { describe, expect, it } from 'vitest'
import { isBlankHtml } from './rteBlankHtml'

describe('空文档判断（撤销起点重置的判据）', () => {
  it('空字符串 / null / 空段落都算空', () => {
    expect(isBlankHtml('')).toBe(true)
    expect(isBlankHtml(null)).toBe(true)
    expect(isBlankHtml('<p></p>')).toBe(true)
    expect(isBlankHtml('<p> </p><p>&nbsp;</p>')).toBe(true)
    expect(isBlankHtml('<p><br></p>')).toBe(true)
  })

  it('有任何实际内容都不算空', () => {
    expect(isBlankHtml('<p>正文</p>')).toBe(false)
    expect(isBlankHtml('<p></p><p>a</p>')).toBe(false)
    // 图片块没有文字，但它不是空文档
    expect(isBlankHtml('<p><img src="x"></p>')).toBe(false)
  })
})
