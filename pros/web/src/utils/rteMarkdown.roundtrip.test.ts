// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './rteExportMd'
import { markdownToHtml } from './rteMarkdown'

/**
 * 自建导入导出边界补齐。本轮不引入仍为 Beta 的官方 @tiptap/markdown：
 * 现有管线已覆盖块级/行内解析与导出，加入官方扩展会换一套解析器，和既有单测、自定义节点（任务列表、公式、内嵌表）对不齐。
 */

function roundtrip(md: string): { html: string; back: string } {
  const html = markdownToHtml(md)
  return { html, back: htmlToMarkdown(html) }
}

describe('Markdown 导入导出往返与边界', () => {
  it('空输入与只有空白时导入得到空段落，导出为空', () => {
    expect(markdownToHtml('')).toBe('<p></p>')
    expect(markdownToHtml('   \n\t  ')).toBe('<p></p>')
    expect(htmlToMarkdown('').trim()).toBe('')
    expect(htmlToMarkdown('   \n\t  ').trim()).toBe('')
  })

  it('多级标题、段落、分隔线往返后仍在', () => {
    const md = '# 一级\n\n## 二级\n\n### 三级\n\n正文一段。\n\n---\n'
    const { html, back } = roundtrip(md)
    expect(html).toMatch(/<h1[^>]*>一级<\/h1>/)
    expect(html).toMatch(/<h2[^>]*>二级<\/h2>/)
    expect(html).toMatch(/<h3[^>]*>三级<\/h3>/)
    expect(html).toContain('正文一段。')
    expect(html).toMatch(/<hr\b/i)
    expect(back).toContain('# 一级')
    expect(back).toContain('## 二级')
    expect(back).toContain('### 三级')
    expect(back).toContain('正文一段。')
    expect(back).toMatch(/^---$/m)
  })

  it('有序/无序/嵌套列表与任务列表往返后结构仍在', () => {
    const md = [
      '- 甲',
      '  - 甲子',
      '- 乙',
      '',
      '1. 第一',
      '2. 第二',
      '',
      '- [x] 已做',
      '- [ ] 待做',
    ].join('\n')
    const { html, back } = roundtrip(md)
    expect(html).toContain('<ul')
    expect(html).toContain('<ol')
    expect(html).toMatch(/甲子/)
    expect(html).toContain('data-type="taskList"')
    expect(html).toContain('data-type="taskItem"')
    expect(html).toContain('已做')
    expect(html).toContain('待做')
    expect(back).toContain('甲')
    expect(back).toContain('甲子')
    expect(back).toContain('第一')
    expect(back).toMatch(/\[x\]|\[X\]/)
    expect(back).toMatch(/\[ \]/)
  })

  it('GFM 表格导入后再导出仍是表格', () => {
    const md = '| 列甲 | 列乙 |\n| --- | --- |\n| 一 | 二 |\n| 三 | 四 |'
    const { html, back } = roundtrip(md)
    expect(html).toContain('<table')
    expect(html).toContain('<th')
    expect(html).toContain('列甲')
    expect(html).toContain('四')
    expect(back).toContain('|')
    expect(back).toContain('列甲')
    expect(back).toContain('四')
    expect(back).not.toMatch(/^列甲\s+列乙$/m)
  })

  it('引用块与带语言的代码块往返保留', () => {
    const md = '> 引用句\n\n```ts\nconst n = 1\n```\n'
    const { html, back } = roundtrip(md)
    expect(html).toContain('<blockquote')
    expect(html).toContain('引用句')
    expect(html).toMatch(/<pre|<code/)
    expect(html).toContain('const n = 1')
    expect(back).toMatch(/^>/m)
    expect(back).toContain('```ts')
    expect(back).toContain('const n = 1')
  })

  it('行内强调、删除线、行内代码与安全链接往返', () => {
    const md = '这是 **粗体**、*斜体*、~~删除~~ 和 `code`，以及 [说明](https://example.com/path)。'
    const { html, back } = roundtrip(md)
    expect(html).toMatch(/<strong>|<b>/)
    expect(html).toMatch(/<em>|<i>/)
    expect(html).toMatch(/<del>|<s>|<strike>/)
    expect(html).toContain('<code>')
    expect(html).toContain('href="https://example.com/path"')
    expect(back).toContain('**粗体**')
    expect(back).toMatch(/\*斜体\*|\_斜体\_/)
    expect(back).toContain('`code`')
    expect(back).toContain('https://example.com/path')
  })

  it('javascript / data 协议不生成可点击链接', () => {
    const md = '坏链 [点我](javascript:alert(1)) 和 [数据](data:text/html,hi)'
    const { html } = roundtrip(md)
    // 自建导入把危险协议留作正文，不生成 <a>；协议字符串可能仍出现在纯文本里。
    expect(html).not.toMatch(/<a\b/i)
    expect(html).toContain('点我')
    expect(html).toContain('数据')
  })

  it('导出时丢弃 HTML 里已有的危险协议链接，只保留锚文本', () => {
    const md = htmlToMarkdown('<p><a href="javascript:alert(1)">点我</a>与<a href="data:text/html,hi">数据</a></p>')
    expect(md).toContain('点我')
    expect(md).toContain('数据')
    expect(md).not.toMatch(/\]\((javascript|data|vbscript):/i)
  })

  it('原始 HTML 与 script 不会变成可执行内容', () => {
    const md = '前文 <script>alert(1)</script> 后文\n\n<div onclick="alert(1)">块</div>'
    const html = markdownToHtml(md)
    expect(html.toLowerCase()).not.toContain('<script')
    expect(html).not.toMatch(/<[a-z][^>]*\sonclick=/i)
    // 转义后的标签会作为正文再导出，不应重新变成 HTML 标签节点。
    const back = htmlToMarkdown(html)
    const again = markdownToHtml(back)
    expect(again.toLowerCase()).not.toContain('<script')
    expect(again).not.toMatch(/<[a-z][^>]*\sonclick=/i)
  })

  it('图片与安全外链导出后再导入地址仍在', () => {
    const html = '<p><img src="https://example.com/a.png" alt="说明"><a href="https://example.com/doc">文档</a></p>'
    const md = htmlToMarkdown(html)
    expect(md).toContain('![说明](https://example.com/a.png)')
    expect(md).toContain('[文档](https://example.com/doc)')
    const again = markdownToHtml(md)
    expect(again).toContain('src="https://example.com/a.png"')
    expect(again).toContain('href="https://example.com/doc"')
  })

  it('四级到六级标题与 Setext 标题往返后仍在', () => {
    const md = '#### 四级\n\n##### 五级\n\n###### 六级\n\nSetext 一级\n=======\n\nSetext 二级\n-------\n'
    const { html, back } = roundtrip(md)
    expect(html).toMatch(/<h4[^>]*>四级<\/h4>/)
    expect(html).toMatch(/<h5[^>]*>五级<\/h5>/)
    expect(html).toMatch(/<h6[^>]*>六级<\/h6>/)
    expect(html).toMatch(/<h1[^>]*>Setext 一级<\/h1>/)
    expect(html).toMatch(/<h2[^>]*>Setext 二级<\/h2>/)
    expect(back).toContain('#### 四级')
    expect(back).toContain('###### 六级')
    expect(back).toMatch(/Setext 一级/)
    expect(back).toMatch(/Setext 二级/)
  })

  it('反斜杠转义、行尾硬换行与自动链接往返', () => {
    const md = '这是 \\*不是斜体\\*，上一行  \n下一行，见 <https://example.com>。'
    const { html, back } = roundtrip(md)
    expect(html).not.toMatch(/<em>不是斜体<\/em>|<i>不是斜体<\/i>/)
    expect(html).toContain('不是斜体')
    expect(html).toMatch(/<br\s*\/?>/i)
    expect(html).toContain('href="https://example.com"')
    expect(back).toContain('https://example.com')
    expect(back).toContain('不是斜体')
  })

  it('嵌套引用往返后仍是引用', () => {
    const md = '> 外层\n> > 内层'
    const { html, back } = roundtrip(md)
    expect(html).toContain('<blockquote')
    expect(html).toContain('外层')
    expect(html).toContain('内层')
    expect(back).toMatch(/^>/m)
    expect(back).toContain('外层')
    expect(back).toContain('内层')
  })

  it('表格对齐标记导入后单元格内容仍在，导出仍是表格', () => {
    const md = '| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| a | b | c |'
    const { html, back } = roundtrip(md)
    expect(html).toContain('<table')
    expect(html).toContain('左')
    expect(html).toContain('c')
    expect(back).toContain('|')
    expect(back).toContain('左')
    expect(back).toContain('c')
  })

  it('粗斜体组合与图片/链接标题往返', () => {
    const md = '这是 ***又粗又斜***，图 ![说明](https://example.com/a.png "题")，链 [文档](https://example.com/doc "悬停")。'
    const { html, back } = roundtrip(md)
    expect(html).toMatch(/<strong>|<b>/)
    expect(html).toMatch(/<em>|<i>/)
    expect(html).toContain('又粗又斜')
    expect(html).toContain('src="https://example.com/a.png"')
    expect(html).toContain('href="https://example.com/doc"')
    expect(back).toContain('https://example.com/a.png')
    expect(back).toContain('https://example.com/doc')
    expect(back).toContain('又粗又斜')
  })

  it('高亮 ==文字== 往返为 mark，转义的等号不当高亮', () => {
    const md = '这是 ==高亮== 与 **粗** 的组合，还有 ==**粗亮**==。字面 \\== 不是高亮。'
    const { html, back } = roundtrip(md)
    expect(html).toMatch(/<mark>高亮<\/mark>/)
    expect(html).toMatch(/<mark>.*粗亮.*<\/mark>/)
    expect(html).not.toMatch(/<mark>不是高亮<\/mark>/)
    expect(back).toContain('==高亮==')
    expect(back).toContain('==')
    expect(back).toContain('粗亮')
  })

  it('脚注定义不落正文，引用往返后仍指向同一注文', () => {
    const md = [
      '参见[^a]与再次引用[^a]，另见[^b]。',
      '',
      '[^a]: 出处甲',
      '[^b]: 出处乙',
      '    续行说明',
    ].join('\n')
    const { html, back } = roundtrip(md)
    expect(html).toContain('data-type="footnote"')
    expect(html).toContain('data-fn-id="fn-a"')
    expect(html).toContain('data-fn-text="出处甲"')
    expect(html).toContain('data-fn-text="出处乙')
    expect(html).toContain('续行说明')
    expect(html).not.toContain('[^a]:')
    expect((html.match(/data-fn-id="fn-a"/g) || []).length).toBe(2)
    expect((html.match(/data-fn-id="fn-b"/g) || []).length).toBe(1)
    expect(back).toContain('[^a]')
    expect(back).toContain('[^b]')
    expect(back).toMatch(/\[\^a\]:\s*出处甲/)
    expect(back).toMatch(/\[\^b\]:\s*出处乙/)
    expect(back).toContain('续行说明')
    expect(back).not.toMatch(/\[出处甲\]/)
  })

  it('编辑器形态的脚注标记导出为 Markdown 脚注', () => {
    const html = '<p>结论<sup class="rte-footnote" data-type="footnote" data-fn-id="fn-x9k2-ab12" data-fn-text="原始出处" title="原始出处" data-fn-n="1">1</sup></p>'
    const md = htmlToMarkdown(html)
    expect(md).toContain('[^')
    expect(md).toContain(']: 原始出处')
    expect(md).toContain('结论')
    const again = markdownToHtml(md)
    expect(again).toContain('data-type="footnote"')
    expect(again).toContain('原始出处')
  })

  it('字符样式（字号 / 颜色 / 下划线）往返后不丢', () => {
    const html =
      '<p><span style="font-size: 18px; color: #ff0000">大字红字</span>' +
      '<span style="font-family: KaiTi">楷体</span>' +
      '<u>下划线</u><sub>下标</sub><sup>上标</sup></p>'
    const md = htmlToMarkdown(html)
    expect(md).toContain('font-size: 18px')
    expect(md).toContain('color: #ff0000')
    expect(md).toContain('font-family: KaiTi')
    expect(md).toContain('<u>下划线</u>')
    expect(md).toContain('<sub>下标</sub>')
    expect(md).toContain('<sup>上标</sup>')
    const again = markdownToHtml(md)
    expect(again).toContain('font-size: 18px')
    expect(again).toContain('color: #ff0000')
    expect(again).toContain('font-family: KaiTi')
    expect(again).toContain('<u>下划线</u>')
    expect(again).toContain('<sub>下标</sub>')
    expect(again).toContain('<sup>上标</sup>')
  })

  it('白名单之外的行内标签仍然按文本转义（安全回归）', () => {
    const html = markdownToHtml('<img src=x onerror=alert(1)> 与 <script>alert(1)</script>')
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/<img/i)
    expect(html).toContain('&lt;script')
  })

  it('流程图围栏与编辑器里的流程图块往返都还在', () => {
    const md = ['```mermaid', 'flowchart TD', '  A[开始] --> B[结束]', '```'].join('\n')
    const html = markdownToHtml(md)
    expect(html).toContain('data-type="mermaid-block"')
    expect(html).toContain('flowchart TD')
    const back = htmlToMarkdown(html)
    expect(back).toContain('```mermaid')
    expect(back).toContain('flowchart TD')
    expect(back).toContain('A[开始] --> B[结束]')
  })

  it('编辑器里的流程图块导出成围栏，导回来仍是流程图块', () => {
    const html =
      '<div data-type="mermaid-block" class="rte-mermaid-block" data-code="flowchart LR&#10;  C --&gt; D">' +
      '<pre class="rte-mermaid-code">flowchart LR\n  C --&gt; D</pre></div>'
    const md = htmlToMarkdown(html)
    expect(md).toContain('```mermaid')
    expect(md).toContain('flowchart LR')
    const again = markdownToHtml(md)
    expect(again).toContain('data-type="mermaid-block"')
    expect(again).toContain('flowchart LR')
  })
})
