// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown, withExternalLinkRel } from './rteExportMd'

describe('导出 Markdown 和 HTML 链接', () => {
  it('合并单元格导出成 HTML 表格，普通表仍是管道表', () => {
    const plain = htmlToMarkdown('<table><tr><td>甲</td><td>乙</td></tr></table>')
    expect(plain).toContain('| 甲 | 乙 |')
    expect(plain).not.toContain('<table>')
    const merged = htmlToMarkdown('<table><tr><td colspan="2">合</td></tr><tr><td rowspan="2">左</td><td>右</td></tr></table>')
    expect(merged).toContain('<td colspan="2">合</td>')
    expect(merged).toContain('<td rowspan="2">左</td>')
    expect(merged).not.toContain('| 合 |')
  })

  it('代码块带上语言，公式使用美元符', () => {
    const md = htmlToMarkdown(
      '<pre><code class="hljs language-ts">const n = 1</code></pre>' +
        '<p>行内<span data-type="math-inline" data-tex="a+b">a+b</span></p>' +
        '<div data-type="math-display" data-tex="x^2"></div>',
    )
    expect(md).toContain('```ts')
    expect(md).toContain('$a+b$')
    expect(md).toContain('$$\nx^2\n$$')
  })

  it('带链接的图片导出成可点的图片', () => {
    const md = htmlToMarkdown(
      '<img src="https://example.com/a.png" alt="说明" data-href="https://example.com/doc" data-caption="季度趋势">',
    )
    expect(md).toContain('[![说明](https://example.com/a.png)](https://example.com/doc)')
    expect(md).toContain('季度趋势')
  })

  it('替代文本和题注一样时只写一次', () => {
    const md = htmlToMarkdown('<img src="https://example.com/a.png" alt="季度趋势" data-caption="季度趋势">')
    expect(md).toContain('![季度趋势](https://example.com/a.png)')
    expect(md.match(/季度趋势/g)).toHaveLength(1)
  })

  it('没有替代文本时题注不重复写成说明', () => {
    const md = htmlToMarkdown('<img src="https://example.com/a.png" title="季度趋势" data-caption="季度趋势">')
    expect(md).toContain('![image](https://example.com/a.png)')
    expect(md).toContain('季度趋势')
    expect(md.match(/季度趋势/g)).toHaveLength(1)
  })

  it('单图题注跟在图片后面', () => {
    const md = htmlToMarkdown('<img src="https://example.com/a.png" alt="趋势" data-caption="季度趋势">')
    expect(md).toContain('![趋势](https://example.com/a.png)')
    expect(md).toContain('季度趋势')
  })

  it('外链补上 rel，已有 rel 的保持原样', () => {
    const html = withExternalLinkRel('<a href="https://example.com">甲</a><a href="https://b.test" rel="nofollow">乙</a><a href="/local">丙</a>')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('rel="nofollow"')
    expect(html.match(/noopener/g)).toHaveLength(1)
    expect(html).toContain('<a href="/local">丙</a>')
  })
})

describe('导出 Markdown：告示框、分栏、图表', () => {
  it('告示框按类型导出成提示块', () => {
    const md = htmlToMarkdown(
      '<div data-type="callout" data-variant="warn"><p>小心</p><p>第二段</p></div>',
    )
    expect(md).toContain('> [!WARNING]\n> 小心\n>\n> 第二段')
  })

  it('提示块再导入回到告示框', async () => {
    const { markdownToHtml } = await import('./rteMarkdown')
    const html = markdownToHtml('> [!TIP]\n> 成功了\n')
    expect(html).toContain('data-type="callout"')
    expect(html).toContain('data-variant="success"')
    expect(html).toContain('成功了')
    expect(markdownToHtml('> 普通引用')).toContain('<blockquote>')
  })

  it('分栏按列顺序导出并标出边界', () => {
    const md = htmlToMarkdown(
      '<div data-type="columns" data-cols="2"><div data-type="column"><p>甲</p></div><div data-type="column"><p>乙</p></div></div>',
    )
    expect(md).toContain('<!-- columns:2 -->')
    expect(md.indexOf('甲')).toBeLessThan(md.indexOf('<!-- column -->'))
    expect(md.indexOf('<!-- column -->')).toBeLessThan(md.indexOf('乙'))
    expect(md).toContain('<!-- /columns -->')
  })

  it('图表导出数据表和 echarts 配置', () => {
    const option = JSON.stringify({
      title: { text: '月度趋势' },
      xAxis: { type: 'category', data: ['一月', '二月'] },
      series: [{ type: 'line', name: '新增', data: [820, { value: 932 }] }],
    })
    const el = document.createElement('div')
    el.setAttribute('data-type', 'echarts-block')
    el.setAttribute('data-chart-type', 'line')
    el.setAttribute('data-option', option)
    const md = htmlToMarkdown(el.outerHTML)
    expect(md).toContain('**月度趋势**')
    expect(md).toContain('| 类别 | 新增 |')
    expect(md).toContain('| 一月 | 820 |')
    expect(md).toContain('| 二月 | 932 |')
    expect(md).toContain('```echarts')
    expect(md).toContain('<!-- chart:line -->')
  })

  it('图表配置损坏时不抛错也不输出代码块', () => {
    const md = htmlToMarkdown('<div data-type="echarts-block" data-option="{坏"></div>')
    expect(md).not.toContain('```echarts')
  })
})
