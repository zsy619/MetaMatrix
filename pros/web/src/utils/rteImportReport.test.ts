// @vitest-environment happy-dom
/**
 * 导入溯源与缺损分析。
 */
import { describe, expect, it } from 'vitest'
import {
  analyzeImportLoss,
  buildImportProvenance,
  countImportFeatures,
  countMarkdownFeatures,
  formatImportLossSummary,
  formatImportProvenance,
  IMPORT_PARSER_VERSION,
  readImportProvenance,
  saveImportProvenance,
} from './rteImportReport'

describe('导入溯源', () => {
  it('记录来源文件名、解析器版本与导入时间', () => {
    const provenance = buildImportProvenance({
      nodeId: 'node-1',
      fileName: '报告.docx',
      fileSize: 2048,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      importedAt: new Date('2026-12-02T10:00:00.000Z'),
    })
    expect(provenance.sourceFileName).toBe('报告.docx')
    expect(provenance.sourceFileSize).toBe(2048)
    expect(provenance.parserVersion).toBe(IMPORT_PARSER_VERSION)
    expect(provenance.importedAt).toContain('2026-12-02')
  })

  it('溯源可以按节点 id 读回', () => {
    const provenance = buildImportProvenance({ nodeId: 'node-2', fileName: 'a.md' })
    saveImportProvenance(provenance)
    const found = readImportProvenance('node-2')
    expect(found?.sourceFileName).toBe('a.md')
    expect(formatImportProvenance(found)).toContain('a.md')
  })
})

describe('导入缺损分析', () => {
  it('文本来源能和原文逐项对照，算出少了什么', () => {
    const source =
      '<h1>标题</h1><table><tr><td>甲</td></tr></table><table><tr><td>乙</td></tr></table>' +
      '<img src="https://a.test/1.png" /><img src="https://a.test/2.png" />'
    const preview = '<h1>标题</h1><table><tr><td>甲</td></tr></table>'
    const report = analyzeImportLoss({ filename: 'a.html', sourceText: source, previewHtml: preview })
    expect(report.comparable).toBe(true)
    expect(report.kept.tables).toBe(1)
    const tableLoss = report.losses.find((item) => item.kind === 'table')
    expect(tableLoss?.expected).toBe(2)
    expect(tableLoss?.actual).toBe(1)
    expect(tableLoss?.missing).toBe(1)
    const imageLoss = report.losses.find((item) => item.kind === 'image')
    expect(imageLoss?.missing).toBe(2)
    expect(report.summary).toContain('表格少了 1 个')
    expect(formatImportLossSummary(report)).toContain('表格 2→1')
  })

  it('二进制格式不谎报数量，只给提示', () => {
    const report = analyzeImportLoss({ filename: 'a.docx', previewHtml: '<p>甲</p>' })
    expect(report.comparable).toBe(false)
    expect(report.losses).toHaveLength(0)
    expect(report.notes.join('')).toContain('分栏')
    expect(report.summary).toContain('无法逐项核对缺损')
  })

  it('预览被服务端截断时给出说明', () => {
    const report = analyzeImportLoss({
      filename: 'a.md',
      sourceText: '# 标题',
      previewHtml: '<h1>标题</h1>…',
    })
    expect(report.truncated).toBe(true)
    expect(report.notes.join('')).toContain('截断')
  })

  it('结构统计能数出表格、图片与标题', () => {
    const counts = countImportFeatures(
      '<h2>标题</h2><table><tr><td>甲</td></tr></table><img src="https://a.test/1.png" />',
    )
    expect(counts.tables).toBe(1)
    expect(counts.images).toBe(1)
    expect(counts.headings).toBe(1)
  })

  it('Markdown 源也能统计表格与图片', () => {
    const counts = countMarkdownFeatures(
      [
        '# 标题',
        '',
        '| a | b |',
        '| --- | --- |',
        '',
        '![图](https://a.test/1.png)',
      ].join(String.fromCharCode(10)),
    )
    expect(counts.tables).toBe(1)
    expect(counts.images).toBe(1)
    expect(counts.headings).toBe(1)
  })
})
