// @vitest-environment happy-dom
/**
 * 单文件 HTML 导出：CSS 与图片全部内联，产出一个可直接转发的 .html。
 */
import { describe, expect, it, vi } from 'vitest'
import { buildSingleFileHtml } from './rteExportHtmlSingle'

function stubFetch(impl: (url: string) => Promise<{ ok: boolean; blob: () => Promise<Blob> }>) {
  const spy = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const result = await impl(url)
    return {
      ok: result.ok,
      blob: () => result.blob(),
    } as Response
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

describe('单文件 HTML 导出', () => {
  it('把远程图片转成 data URI，并内联样式表', async () => {
    stubFetch(async () => ({
      ok: true,
      blob: async () => new Blob(['fake-png'], { type: 'image/png' }),
    }))
    const { html, stats } = await buildSingleFileHtml(
      '<p>正文</p><img src="https://cdn.test/a.png" alt="图" />',
      { title: '我的文档' },
    )
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('<title>我的文档</title>')
    expect(html).toContain('max-width: 780px')
    expect(html).toContain('src="data:image/png;base64,')
    expect(html).not.toContain('https://cdn.test/a.png')
    expect(stats.images).toBe(1)
    expect(stats.inlined).toBe(1)
    expect(stats.failed).toBe(0)
    expect(stats.bytes).toBeGreaterThan(0)
  })

  it('图片抓取失败时保留原地址并计入失败数', async () => {
    stubFetch(async () => {
      throw new Error('network down')
    })
    const { html, stats } = await buildSingleFileHtml('<img src="https://cdn.test/b.png" />', {
      title: 'x',
    })
    expect(html).toContain('https://cdn.test/b.png')
    expect(stats.failed).toBe(1)
    expect(stats.inlined).toBe(0)
  })

  it('默认剔除批注与在场人，正文文字保留', async () => {
    stubFetch(async () => ({
      ok: true,
      blob: async () => new Blob(['x'], { type: 'image/png' }),
    }))
    const { html } = await buildSingleFileHtml(
      '<p>甲<span data-comment-thread="t-9" class="rte-comment-anchor">乙</span></p>' +
        '<span class="collaboration-carets__label">李四</span>',
      { title: '干净版' },
    )
    expect(html).not.toContain('data-comment-thread')
    expect(html).not.toContain('collaboration-carets')
    expect(html).toContain('乙')
  })

  it('inlineImages 关闭时不抓图片，统计为失败并保留原地址', async () => {
    const spy = stubFetch(async () => ({
      ok: true,
      blob: async () => new Blob(['x'], { type: 'image/png' }),
    }))
    const { html, stats } = await buildSingleFileHtml('<img src="https://cdn.test/c.png" />', {
      title: 'x',
      inlineImages: false,
    })
    expect(spy).not.toHaveBeenCalled()
    expect(html).toContain('https://cdn.test/c.png')
    expect(stats.failed).toBe(1)
  })

  it('外链自动补 rel', async () => {
    stubFetch(async () => ({
      ok: true,
      blob: async () => new Blob(['x'], { type: 'image/png' }),
    }))
    const { html } = await buildSingleFileHtml('<a href="https://a.test">甲</a>', { title: 'x' })
    expect(html).toContain('rel="noopener noreferrer"')
  })
})
