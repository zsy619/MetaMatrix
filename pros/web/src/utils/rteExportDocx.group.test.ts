// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildDocxBlob } from './rteExportDocx'

const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('脚注导出到 Word', () => {
  it('脚注写进 footnotes.xml，正文留下引用', async () => {
    const html = '<p>甲<sup class="rte-footnote" data-fn-text="注文" data-fn-n="1">1</sup></p>'
    const blob = await buildDocxBlob({ title: '注', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const notes = await zip.file('word/footnotes.xml')?.async('string')
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(notes).toContain('注文')
    expect(doc).toContain('footnoteReference')
  })
})

describe('高亮和分栏导出到 Word', () => {
  it('高亮块保留文字，分栏排成一行', async () => {
    const html = '<div data-type="callout">注意</div><div data-type="columns"><div>左</div><div>右</div></div>'
    const blob = await buildDocxBlob({ title: '块', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('高亮')
    expect(doc).toContain('注意')
    expect(doc).toContain('<w:tbl>')
    expect(doc).toContain('左')
    expect(doc).toContain('右')
  })

  it('一栏里的多段分开写，宽度按比例分', async () => {
    const html =
      '<div data-type="columns" data-ratios="1:2">' +
      '<div data-type="column"><p>甲</p><p>乙</p></div>' +
      '<div data-type="column"><p>丙</p></div></div>'
    const blob = await buildDocxBlob({ title: '栏', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('甲')
    expect(doc).toContain('乙')
    expect(doc).toContain('丙')
    const paragraphs = doc?.match(/<w:p>/g) || []
    expect(paragraphs.length).toBeGreaterThanOrEqual(3)
    expect(doc).toContain('w:w="3000"')
    expect(doc).toContain('w:w="6000"')
  })
})

describe('标题、表头和题注导出到 Word', () => {
  it('六级标题、重复表头和题注各用自己的样式', async () => {
    const html =
      '<h6>细节</h6>' +
      '<table data-table-caption="表 1 销售">' +
      '<tr><th>月份</th><th>新增</th></tr>' +
      '<tr><td>一月</td><td>10</td></tr></table>' +
      `<img src="${pixel}" alt="趋势" data-caption="图 1 趋势">`
    const blob = await buildDocxBlob({ title: '样式', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    const styles = await zip.file('word/styles.xml')?.async('string')
    expect(doc).toContain('Heading6')
    expect(doc).toContain('w:tblHeader')
    expect(doc).toContain('Caption')
    expect(doc).toContain('表 1 销售')
    expect(doc).toContain('图 1 趋势')
    expect(styles).toContain('heading 6')
    expect(styles).toContain('caption')
  })

  it('合并单元格在 Word 里按跨列跨行对齐', async () => {
    const html =
      '<table>' +
      '<tr><td colspan="2">合</td><td>右</td></tr>' +
      '<tr><td rowspan="2">左</td><td>中</td><td>右2</td></tr>' +
      '<tr><td>下</td><td>末</td></tr>' +
      '</table>'
    const blob = await buildDocxBlob({ title: '合并', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('w:gridSpan w:val="2"')
    expect(doc).toContain('w:vMerge w:val="restart"')
    expect(doc).toContain('w:vMerge w:val="continue"')
    expect(doc).toContain('合')
    expect(doc).toContain('左')
    expect(doc).toContain('下')
    expect(doc).toContain('末')
    const lefts = doc?.match(/>左</g) || []
    expect(lefts).toHaveLength(1)
  })
})

describe('分页符导出到 Word', () => {
  it('分页符写成 Word 分页', async () => {
    const blob = await buildDocxBlob({ title: '页', bodyHtml: '<p>上</p><div class="rte-page-break" data-page-break="true"></div><p>下</p>' })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('w:type="page"')
    expect(doc).toContain('上')
    expect(doc).toContain('下')
  })
})

describe('图片组导出到 Word', () => {
  it('两张及以上并排进同一行表格', async () => {
    const html =
      `<div data-type="image-group" class="rte-image-group">` +
      `<div class="rte-image-group-row">` +
      `<img src="${pixel}" alt="甲"><img src="${pixel}" alt="乙">` +
      `</div></div>`
    const blob = await buildDocxBlob({ title: '拼图', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const xml = await zip.file('word/document.xml')?.async('string')
    expect(xml).toContain('<w:tbl>')
    expect(xml).toContain('descr="甲"')
    expect(xml).toContain('descr="乙"')
    expect(xml?.match(/<w:tr>/g)?.length).toBe(1)
  })
})

describe('超链接与荧光笔导出到 Word', () => {
  it('超链接写成可点击的 w:hyperlink 并登记外部关系', async () => {
    const html = '<p>看 <a href="https://www.bilibili.com/video/BV1xx">哔哩哔哩视频</a></p>'
    const blob = await buildDocxBlob({ title: '链', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')?.async('string')
    expect(doc).toContain('<w:hyperlink r:id="rIdL1">')
    expect(doc).toContain('哔哩哔哩视频')
    expect(rels).toContain('TargetMode="External"')
    expect(rels).toContain('https://www.bilibili.com/video/BV1xx')
  })

  it('mark 标签导出成荧光笔高亮', async () => {
    const html = '<p><mark>重点</mark>内容</p>'
    const blob = await buildDocxBlob({ title: '亮', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('<w:highlight w:val="yellow"/>')
    expect(doc).toContain('重点')
  })
  })