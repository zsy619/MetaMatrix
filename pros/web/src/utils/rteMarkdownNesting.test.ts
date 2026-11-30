// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './rteExportMd'
import { markdownToHtml } from './rteMarkdown'

/**
 * 清单体笔记的层级还原。
 *
 * 真实文档（小说拆解清单、技术方案清单）常用 1 个空格做子项缩进：
 *   "- [x] 父项"
 *   " - 子项"
 * 严格按 CommonMark（要求缩进 ≥ 标记宽度）会把子项拍平成同级，
 * 粘进编辑器后层级就没了。这里锁定两件事：
 * 1) md → html 时更深的缩进还原成子列表；
 * 2) html → md 时嵌套任务项（含勾选框）不被丢弃，往返结构稳定。
 */

describe('Markdown 清单层级', () => {
  it('一个空格缩进的子项解析为子列表，不再拍平成同级', () => {
    const md = [
      '- [x] **核心关系与制度承担者**：',
      ' - **宁姚**：先以拒绝不属于自己的剑道立独立欲望。',
      ' - **齐静春**：温和教育者。',
      '- [x] **伙伴**：',
      ' - **刘羡阳**：粗野伙伴。',
    ].join('\n')
    const html = markdownToHtml(md)
    // 两个父项、各带一个子列表
    expect((html.match(/data-type="taskItem"/g) || []).length).toBe(2)
    expect((html.match(/data-type="taskList"/g) || []).length).toBe(1)
    // 外层任务列表 + 两个父项各自的子列表
    expect((html.match(/<ul[\s>]/g) || []).length).toBe(3)
    // 子列表确实嵌在父项内部
    expect(html).toMatch(/<div><p>.*<\/p>\s*<ul>/)
    expect(html).toContain('宁姚')
    expect(html).toContain('齐静春')
    expect(html).toContain('刘羡阳')
  })

  it('嵌套任务项往返后勾选框与层级都不丢', () => {
    const md = [
      '- [x] 父项',
      '  - [ ] 子项一',
      '  - [x] 子项二',
      '- [ ] 另一个父项',
    ].join('\n')
    const html = markdownToHtml(md)
    const back = htmlToMarkdown(html)
    expect(back).toMatch(/^- \[x\] 父项$/m)
    expect(back).toMatch(/^\s+- \[ \] 子项一$/m)
    expect(back).toMatch(/^\s+- \[x\] 子项二$/m)
    expect(back).toMatch(/^- \[ \] 另一个父项$/m)
    // 再解析一次，任务项数量不变
    const again = markdownToHtml(back)
    expect((again.match(/data-type="taskItem"/g) || []).length).toBe(4)
  })

  it('普通无序列表的嵌套子项往返后仍是子项', () => {
    const md = ['- 甲', '  - 甲子', '- 乙'].join('\n')
    const html = markdownToHtml(md)
    const back = htmlToMarkdown(html)
    expect(back).toMatch(/^- 甲$/m)
    expect(back).toMatch(/^\s+- 甲子$/m)
    expect(back).toMatch(/^- 乙$/m)
  })

  it('有序列表的嵌套子项与起始序号都能保留', () => {
    const md = ['1. 甲', '   1. 甲一', '2. 乙'].join('\n')
    const html = markdownToHtml(md)
    expect(html).toContain('甲一')
    const back = htmlToMarkdown(html)
    expect(back).toMatch(/^1\. 甲$/m)
    expect(back).toMatch(/^\s+1\. 甲一$/m)
    expect(back).toMatch(/^2\. 乙$/m)
  })
})
