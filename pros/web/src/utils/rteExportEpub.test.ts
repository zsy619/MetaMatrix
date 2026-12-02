// @vitest-environment happy-dom
/**
 * EPUB 导出：结构齐全（mimetype / container / opf / nav / ncx / 章节）。
 */
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { buildEpub } from './rteExportEpub'

describe('EPUB 导出', () => {
  it('产出可解压的 epub，包含目录与章节', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    const html =
      '<h1>第一章</h1><p>正文一</p><img src="https://cdn.test/a.png" />' +
      '<h1>第二章</h1><p>正文二</p>'
    const result = await buildEpub(html, { title: '测试书', author: '张三' })
    expect(result.chapters).toBe(2)
    const zip = await JSZip.loadAsync(result.blob)
    expect(await zip.file('mimetype')?.async('string')).toBe('application/epub+zip')
    expect(await zip.file('META-INF/container.xml')?.async('string')).toContain('content.opf')
    const opf = await zip.file('OEBPS/content.opf')?.async('string')
    expect(opf).toContain('测试书')
    const nav = await zip.file('OEBPS/nav.xhtml')?.async('string')
    expect(nav).toContain('epub:type="toc"')
    expect(nav).toContain('chapter-1.xhtml')
    expect(nav).toContain('第一章')
    const chapter = await zip.file('OEBPS/chapter-1.xhtml')?.async('string')
    expect(chapter).toContain('正文一')
    expect(await zip.file('OEBPS/toc.ncx')?.async('string')).toContain('第二章')
  })

  it('图片抓不到时不阻塞打包，章节里保留原地址', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    const result = await buildEpub('<p>甲</p><img src="https://cdn.test/a.png" />', { title: 'x' })
    expect(result.images).toBe(0)
    const zip = await JSZip.loadAsync(result.blob)
    const chapter = await zip.file('OEBPS/chapter-1.xhtml')?.async('string')
    expect(chapter).toContain('https://cdn.test/a.png')
  })

  it('没有标题时整篇作为一章', async () => {
    const result = await buildEpub('<p>只有正文</p>', { title: '无标题' })
    expect(result.chapters).toBe(1)
  })
})
