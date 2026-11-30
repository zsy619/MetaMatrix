// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { decidePasteFormat, looksLikeMarkdown, markdownHits } from './rtePasteMarkdown'

/**
 * 粘贴判定。
 *
 * 回归点：剪贴板同时带 text/plain 与 text/html 时（从网页 / 飞书 / Notion 复制即是），
 * 以前一律走富文本，Markdown 源码被原样贴成行文本。
 */

const MD_DOC = [
  '# 拆解情况',
  '',
  '> 只综合知识库已有结论。',
  '',
  '- [x] 第一项',
  '- [ ] 第二项',
].join('\n')

describe('Markdown 粘贴判定', () => {
  it('纯文本没有 Markdown 特征 → 不按 Markdown 解析', () => {
    expect(looksLikeMarkdown('这是一段普通文字。')).toBe(false)
    expect(decidePasteFormat('这是一段普通文字。', '').asMarkdown).toBe(false)
    expect(decidePasteFormat('这是一段普通文字。', '<p>这是一段普通文字。</p>').asMarkdown).toBe(false)
  })

  it('剪贴板只有纯文本 Markdown → 按 Markdown 解析', () => {
    const d = decidePasteFormat(MD_DOC, '')
    expect(d.asMarkdown).toBe(true)
    expect(d.reason).toBe('plain-only')
  })

  it('剪贴板带 HTML 但只是纯文本的包装 → 仍按 Markdown 解析', () => {
    const html = `<div>${MD_DOC.split('\n').map((l) => `<p>${l}</p>`).join('')}</div>`
    const d = decidePasteFormat(MD_DOC, html)
    expect(d.asMarkdown).toBe(true)
  })

  it('剪贴板带 HTML 且带强 Markdown 特征 → 按 Markdown 解析', () => {
    const html = '<div><p># 拆解情况</p><p>- 第一项</p><p>- 第二项</p></div>'
    const d = decidePasteFormat(MD_DOC, html)
    expect(d.asMarkdown).toBe(true)
    expect(d.reason).toBe('strong-markdown')
  })

  it('剪贴板带图片 / 表格等富结构，但 Markdown 特征很强 → 仍按 Markdown 解析', () => {
    const html = '<p>正文</p><table><tr><td>单元格</td></tr></table>'
    const d = decidePasteFormat(MD_DOC, html)
    expect(d.asMarkdown).toBe(true)
    expect(d.reason).toBe('strong-markdown')
  })

  it('Markdown 特征弱、剪贴板带图片等富结构 → 保留富文本粘贴', () => {
    const weak = '- 一项\n- 两项'
    const html = '<p>带图富文本</p><p>- 一项</p><p>- 两项</p><p><img src="data:image/gif;base64,R0lGOD" /></p>'
    const d = decidePasteFormat(weak, html)
    expect(d.asMarkdown).toBe(false)
    expect(d.reason).toBe('rich-only-structures')
  })

  it('空剪贴板不解析', () => {
    expect(decidePasteFormat('', '').asMarkdown).toBe(false)
    expect(decidePasteFormat('   \n ', '').asMarkdown).toBe(false)
  })

  it('打分：标题 / 引用 / 任务项权重高于普通列表项', () => {
    expect(markdownHits('# 标题')).toBeGreaterThan(markdownHits('- 列表项'))
    expect(markdownHits('- [x] 任务')).toBeGreaterThanOrEqual(2)
    expect(markdownHits('普通文字')).toBe(0)
  })
})
