// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './rteExportMd'
import { markdownToHtml } from './rteMarkdown'
import { exportPaperColor, isPendingMediaUrl, prepareExportHtml, videoPosterDataUrl } from './rteExportPrep'
import { shortcutBlockedByIme } from './rteIme'
import { extraWordParts } from './rteContent'
import { fillTemplatePlaceholders } from './templateFill'
import { collapseCrumbs, dropSearchHistory, omitKnownDocs, personFieldOptions } from './kbRound'
import { differingParagraphs } from '../components/knowledge/conflictParagraphs'

describe('导出整理', () => {
  it('临时图片地址换成说明，筛选掉的行不进表，分栏里的分页符提到栏外', () => {
    const html = prepareExportHtml(
      '<img src="blob:preview" alt="甲">' +
        '<table><tr><td>头</td></tr><tr data-rte-filter-hide="1"><td>藏</td></tr><tr><td>留</td></tr></table>' +
        '<div data-type="columns"><div data-type="column"><p>上</p><div data-page-break="true" class="rte-page-break"></div><p>下</p></div></div>' +
        '<span data-type="status-chip" data-tone="green" data-label="完成">完成</span>' +
        '<video src="https://example.com/a.mp4"></video>',
    )
    expect(html).not.toContain('blob:')
    expect(html).toContain('仍在上传')
    expect(html).toContain('筛选未显示 1 行')
    expect(html).not.toContain('>藏<')
    expect(html.indexOf('data-page-break')).toBeGreaterThan(html.indexOf('data-type="columns"'))
    expect(html).toContain('color:#00b42a')
    expect(html).toContain('poster="data:image/svg+xml')
  })

  it('暗色导出用编辑区纸色', () => {
    expect(exportPaperColor(true)).toBe('#1d2129')
    expect(exportPaperColor(false)).toBe('#ffffff')
    expect(isPendingMediaUrl('blob:abc')).toBe(true)
    expect(decodeURIComponent(videoPosterDataUrl('讲解'))).toContain('讲解')
  })
})

describe('Markdown 往返', () => {
  it('分栏、折叠、代码文件名、状态和进度能导回来', () => {
    const md = htmlToMarkdown(
      '<div data-type="columns" data-cols="2"><div data-type="column"><p>甲</p></div><div data-type="column"><p>乙</p></div></div>' +
        '<div data-type="toggle-block" data-summary="细节"><div class="rte-toggle-summary">细节</div><div class="rte-toggle-body"><p>正文</p></div></div>' +
        '<pre data-filename="main.ts" data-line-numbers="true"><code class="language-ts">const n = 1</code></pre>' +
        '<p><span data-type="status-chip" data-tone="red" data-label="阻塞">阻塞</span></p>' +
        '<div data-type="progress-bar" data-percent="40" data-label="完成度"></div>',
    )
    expect(md).toContain(':::toggle 细节')
    expect(md).toContain('```ts main.ts ln')
    expect(md).toContain('[[status:red:阻塞]]')
    expect(md).toContain('[[progress:40:完成度]]')
    const html = markdownToHtml(md)
    expect(html).toContain('data-type="columns"')
    expect(html).toContain('data-type="toggle-block"')
    expect(html).toContain('data-filename="main.ts"')
    expect(html).toContain('data-line-numbers="true"')
    expect(html).toContain('data-type="status-chip"')
    expect(html).toContain('data-percent="40"')
  })
})

describe('编辑辅助', () => {
  it('组字时不触发快捷键，题注计入字数', () => {
    expect(shortcutBlockedByIme({ isComposing: true })).toBe(true)
    expect(shortcutBlockedByIme({ keyCode: 229 })).toBe(true)
    expect(shortcutBlockedByIme({ keyCode: 13 })).toBe(false)
    expect(extraWordParts(['季度趋势', '完成'])).toEqual({ cn: 6, en: 0, total: 6 })
  })

  it('冲突按段落对照，模板占位符可以再填一次', () => {
    expect(differingParagraphs('<p>甲</p><p>乙</p>', '<p>甲</p><p>丙</p>')).toEqual([{ mine: '乙', theirs: '丙' }])
    expect(fillTemplatePlaceholders('日期{日期} 作者{作者}', { title: '周报', author: '林', date: '2026-12-02' })).toBe(
      '日期2026-12-02 作者林',
    )
    expect(fillTemplatePlaceholders('已经写好的日期', { date: '2026-12-02' })).toBe('已经写好的日期')
  })
})

describe('知识库清单', () => {
  it('面包屑会收起，检索历史能删一条，人员和反向链接不重复', () => {
    expect(collapseCrumbs([
      { id: 'a', title: '甲' },
      { id: 'b', title: '乙' },
      { id: 'c', title: '丙' },
      { id: 'd', title: '丁' },
      { id: 'e', title: '戊' },
    ]).map((item) => item.title)).toEqual(['甲', '…', '丁', '戊'])
    expect(dropSearchHistory(['预算', '周报'], '预算')).toEqual(['周报'])
    expect(personFieldOptions(['外人'], ['林', '外人'])).toEqual(['林', '外人'])
    expect(omitKnownDocs(
      [{ documentId: 'a', title: '甲' }, { documentId: 'b', title: '乙' }],
      ['a'],
    )).toEqual([{ documentId: 'b', title: '乙' }])
  })
})
