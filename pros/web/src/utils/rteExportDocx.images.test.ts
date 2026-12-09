// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { buildDocxBlob } from './rteExportDocx'

describe('Word 导出内嵌素材库图片', () => {
  it('/media 路径的图片会被内嵌进 docx 的 media 目录', async () => {
    const html = '<p>正文</p><img src="/media/asset-1" alt="图">'
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('sig=')) {
        return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      return new Response(JSON.stringify({ previewUrl: '/media/asset-1?exp=1&sig=ab' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    const blob = await buildDocxBlob({ title: '带图', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    const media = Object.keys(zip.files).filter(name => name.startsWith('word/media/'))
    fetchSpy.mockRestore()

    expect(media.length).toBeGreaterThan(0)
    expect(doc).toContain('<w:drawing>')
    expect(doc).not.toContain('>图<')
  })

  it('图片取不到字节时退化成说明文字，不中断导出', async () => {
    const html = '<p>正文</p><img src="https://example.invalid/a.png" alt="外链图">'
    const blob = await buildDocxBlob({ title: '外链', bodyHtml: html })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const doc = await zip.file('word/document.xml')?.async('string')
    expect(doc).toContain('外链图')
  })
})
