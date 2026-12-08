import { describe, expect, it } from 'vitest'
import {
  isSafeInlineCloseTag,
  matchInlineHtml,
  sanitizeInlineStyle,
  sanitizeInlineTag,
} from './rteInlineHtml'

describe('行内 HTML 白名单', () => {
  it('只保留字符样式相关的 style 属性', () => {
    const css = sanitizeInlineStyle(
      'font-size: 18px; color: #ff0000; background-color: rgb(255, 240, 0); position: fixed; z-index: 9',
    )
    expect(css).toContain('font-size: 18px')
    expect(css).toContain('color: #ff0000')
    // background-color 不放行：会被 TipTap 的 Color 扩展误当成文字颜色
    expect(css).not.toContain('background-color')
    expect(css).not.toContain('position')
    expect(css).not.toContain('z-index')
  })

  it('危险值一律丢弃', () => {
    expect(sanitizeInlineStyle('background-color: url(javascript:alert(1))')).toBe('')
    expect(sanitizeInlineStyle('color: expression(alert(1))')).toBe('')
    // 注释混在声明里时，这条声明整体不合法，只有前面的 font-family 留下
    expect(sanitizeInlineStyle('font-family: "x"; /* c */ color: red')).toBe('font-family: "x"')
  })

  it('span 只放行 style，其余属性被丢弃', () => {
    const html = sanitizeInlineTag('span', ' class="x" onclick="evil()" style="font-size: 20px"')
    expect(html).toBe('<span style="font-size: 20px">')
  })

  it('危险标签不放行', () => {
    expect(sanitizeInlineTag('script', '')).toBeNull()
    expect(sanitizeInlineTag('img', ' src="x" onerror="y"')).toBeNull()
    expect(sanitizeInlineTag('a', ' href="javascript:alert(1)"')).toBeNull()
    expect(isSafeInlineCloseTag('script')).toBe(false)
    expect(isSafeInlineCloseTag('span')).toBe(true)
  })

  it('匹配行内标签并给出消费位置', () => {
    const text = '普通<span style="color: red">红</span>文字'
    const hit = matchInlineHtml(text, 2)
    expect(hit?.html).toBe('<span style="color: red">')
    expect(hit?.end).toBe(text.indexOf('>') + 1)
    expect(matchInlineHtml(text, 0)).toBeNull()
  })

  it('闭合标签只在白名单内放行', () => {
    expect(matchInlineHtml('</span>', 0)?.html).toBe('</span>')
    expect(matchInlineHtml('</script>', 0)).toBeNull()
  })
})
