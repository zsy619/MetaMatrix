import { describe, expect, it } from 'vitest'
import { sanitizeShareHtml } from './rteHtmlSanitize'

describe('sanitizeShareHtml', () => {
  it('丢掉 script 标签及其内容', () => {
    const out = sanitizeShareHtml('<p>正文</p><script>alert(1)</script><p>尾</p>')
    expect(out).not.toContain('script')
    expect(out).not.toContain('alert(1)')
    expect(out).toContain('<p>正文</p>')
    expect(out).toContain('<p>尾</p>')
  })

  it('丢掉 iframe / object / embed / svg 等会引入新文档的标签', () => {
    const out = sanitizeShareHtml(
      '<iframe src="https://evil.test"></iframe><object data="x"></object><embed src="y"><svg onload="alert(1)"></svg>',
    )
    expect(out).not.toContain('iframe')
    expect(out).not.toContain('object')
    expect(out).not.toContain('embed')
    expect(out).not.toContain('svg')
  })

  it('丢掉 on* 事件属性', () => {
    const out = sanitizeShareHtml('<img src="/a.png" onerror="alert(1)" onload="x()">')
    expect(out).not.toContain('onerror')
    expect(out).not.toContain('onload')
    expect(out).toContain('src="/a.png"')
  })

  it('丢掉危险 URL 协议', () => {
    const out = sanitizeShareHtml(
      '<a href="javascript:alert(1)">点</a><a href="JaVaScRiPt:alert(2)">点</a><a href="https://ok.test">正常</a>',
    )
    expect(out).not.toContain('javascript')
    expect(out).not.toContain('JaVaScRiPt')
    expect(out).toContain('https://ok.test')
  })

  it('丢掉 data:text/html 这类可执行载荷', () => {
    const out = sanitizeShareHtml('<a href="data:text/html;base64,PHNjcmlwdD4=">点</a>')
    expect(out).not.toContain('data:text/html')
  })

  it('丢掉注释（条件注释可能藏脚本）', () => {
    const out = sanitizeShareHtml('<p>a</p><!--[if IE]><script>x</script><![endif]-->')
    expect(out).not.toContain('script')
    expect(out).toContain('<p>a</p>')
  })

  it('正常正文结构原样保留', () => {
    const html =
      '<h1 data-block-id="b1">标题</h1><p><strong>粗</strong>与<em>斜</em></p><ul><li>甲</li></ul><blockquote>引</blockquote><table><tbody><tr><td>格</td></tr></tbody></table>'
    expect(sanitizeShareHtml(html)).toBe(html)
  })

  it('保留内嵌表格的「行数据已剥离」标记', () => {
    const out = sanitizeShareHtml(
      '<div data-type="database-block" data-rows-hidden="1" data-sheet="{&quot;sheet&quot;:{}}"></div>',
    )
    expect(out).toContain('data-rows-hidden="1"')
  })

  it('空值安全', () => {
    expect(sanitizeShareHtml('')).toBe('')
    expect(sanitizeShareHtml(null)).toBe('')
    expect(sanitizeShareHtml(undefined)).toBe('')
  })
})
