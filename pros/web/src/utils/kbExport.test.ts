import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  advanceExportJob,
  epubFiles,
  escapeXml,
  folderPathOf,
  libraryFiles,
  safeFileName,
  staticSiteFiles,
  startExportJob,
  zipFiles,
} from './kbExport'
import { emptyKbState, type KbState } from './kbHundred'

const state: KbState = {
  ...emptyKbState(),
  folders: [
    { id: 'f1', name: '产品', parentId: null },
    { id: 'f2', name: 'PRD/v2', parentId: 'f1' },
  ],
  placement: { d1: 'f2', d2: 'f1' },
}

describe('名字与路径', () => {
  it('非法字符被替换，空名回退', () => {
    expect(safeFileName('a/b:c*?')).toBe('a_b_c__')
    expect(safeFileName('  ')).toBe('未命名')
    expect(safeFileName('..hidden')).toBe('_hidden')
  })
  it('文件夹路径从根到叶', () => {
    expect(folderPathOf(state, 'd1')).toEqual(['产品', 'PRD_v2'])
    expect(folderPathOf(state, 'nope')).toEqual([])
  })
  it('环形父级不会死循环', () => {
    const loop: KbState = {
      ...state,
      folders: [
        { id: 'a', name: 'A', parentId: 'b' },
        { id: 'b', name: 'B', parentId: 'a' },
      ],
      placement: { d: 'a' },
    }
    expect(folderPathOf(loop, 'd').length).toBeLessThanOrEqual(2)
  })
})

describe('目录包', () => {
  it('按文件夹落盘，同名加序号并带清单', () => {
    const files = libraryFiles(
      [
        { id: 'd1', title: '设计', html: '<p>x</p>', markdown: '# 设计' },
        { id: 'd2', title: '概览', html: '<p>y</p>' },
        { id: 'd3', title: '设计', html: '', markdown: '# 另一篇' },
      ],
      state,
    )
    expect(Object.keys(files).sort()).toEqual(['manifest.json', '产品/PRD_v2/设计.md', '产品/概览.html', '设计.md'])
    expect(JSON.parse(files['manifest.json']!).count).toBe(3)
  })
  it('同目录同名不覆盖', () => {
    const files = libraryFiles(
      [
        { id: 'a', title: 'x', html: '1', markdown: '1' },
        { id: 'b', title: 'x', html: '2', markdown: '2' },
      ],
      emptyKbState(),
    )
    expect(files['x.md']).toBe('1')
    expect(files['x (2).md']).toBe('2')
  })
})

describe('静态站点', () => {
  it('首页按文件夹分组，子页面用正确的相对路径回到根', () => {
    const files = staticSiteFiles([{ id: 'd1', title: 'A<b>', html: '<p>hi</p>' }], state, '站点')
    expect(files['index.html']).toContain('产品 / PRD_v2')
    expect(files['index.html']).toContain('A&lt;b&gt;')
    const sub = files['产品/PRD_v2/A_b_.html']!
    expect(sub).toContain('href="../../style.css"')
    expect(sub).toContain('<p>hi</p>')
    expect(sub).not.toContain('<h1>A<b>')
  })
})

describe('EPUB', () => {
  it('结构完整，标题转义，spine 与章节一一对应', () => {
    const files = epubFiles('书 & 记', [
      { title: '第<一>章', html: '<p>a</p>' },
      { title: '第二章', html: '<p>b</p>' },
    ])
    expect(files['OEBPS/content.opf']).toContain('<dc:title>书 &amp; 记</dc:title>')
    expect(files['OEBPS/content.opf']!.match(/<itemref /g)).toHaveLength(2)
    expect(files['OEBPS/nav.xhtml']).toContain('第&lt;一&gt;章')
    expect(files['OEBPS/chapter2.xhtml']).toContain('<p>b</p>')
  })
  it('打包后 mimetype 是第一个条目且不压缩', async () => {
    const blob = await zipFiles(epubFiles('t', [{ title: 'c', html: '<p/>' }]))
    const buf = new Uint8Array(await blob.arrayBuffer())
    const head = new TextDecoder().decode(buf.slice(30, 30 + 8 + 20))
    expect(head.startsWith('mimetype')).toBe(true)
    expect(head).toContain('application/epub+zip')
    const zip = await JSZip.loadAsync(buf)
    expect(Object.keys(zip.files)[0]).toBe('mimetype')
  })
  it('escapeXml 覆盖五个字符', () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})

describe('导出任务进度', () => {
  it('推进到完成、失败保留原因、空任务直接完成', () => {
    let job = startExportJob('j', '整库', 2)
    job = advanceExportJob(job)
    expect(job.status).toBe('running')
    job = advanceExportJob(job, 5)
    expect(job).toMatchObject({ done: 2, status: 'done' })
    expect(advanceExportJob(startExportJob('j', 'x', 2), 1, '磁盘满')).toMatchObject({ status: 'failed', error: '磁盘满' })
    expect(startExportJob('k', 'x', 0).status).toBe('done')
  })
})
