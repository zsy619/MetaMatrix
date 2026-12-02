// @vitest-environment happy-dom
/**
 * PDF 书签大纲：标题收集、页码映射、层级嵌套。
 */
import { describe, expect, it, vi } from 'vitest'
import { applyPdfOutline, collectPdfOutline, type PdfOutlineEntry } from './rteExportPdf'

function makeBody(): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = '<h1>第一章</h1><p>正文</p><h2>1.1 小节</h2><p>正文</p><h3>1.1.1 条目</h3>'
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 300 })
  const tops: Record<string, number> = { H1: 10, H2: 150, H3: 250 }
  el.querySelectorAll('h1,h2,h3').forEach((node) => {
    const top = tops[node.tagName] ?? 0
    node.getBoundingClientRect = () =>
      ({ top, left: 0, width: 100, height: 20, right: 100, bottom: top + 20, x: 0, y: top, toJSON() { return {} } }) as DOMRect
  })
  el.getBoundingClientRect = () =>
    ({ top: 0, left: 0, width: 100, height: 300, right: 100, bottom: 300, x: 0, y: 0, toJSON() { return {} } }) as DOMRect
  return el
}

describe('PDF 书签大纲', () => {
  it('标题按纵向位置映射到页码', () => {
    const entries = collectPdfOutline(makeBody(), [100, 100, 100], 300)
    expect(entries).toHaveLength(3)
    expect(entries[0]).toMatchObject({ level: 1, title: '第一章', page: 1 })
    expect(entries[1]).toMatchObject({ level: 2, title: '1.1 小节', page: 2 })
    expect(entries[2]).toMatchObject({ level: 3, title: '1.1.1 条目', page: 3 })
  })

  it('没有正文时不产生书签', () => {
    expect(collectPdfOutline(makeBody(), [], 300)).toHaveLength(0)
  })

  it('按层级嵌套写入 PDF 大纲，目录页会让页码后移', () => {
    const entries: PdfOutlineEntry[] = [
      { level: 1, title: '第一章', page: 1 },
      { level: 2, title: '1.1 小节', page: 2 },
      { level: 1, title: '第二章', page: 3 },
    ]
    const add = vi.fn((_parent: unknown, title: string, options: { pageNumber: number }) => ({
      title,
      options,
      children: [] as unknown[],
    }))
    const pdf = { outline: { add } } as unknown as Parameters<typeof applyPdfOutline>[0]
    applyPdfOutline(pdf, entries, 1)
    expect(add).toHaveBeenCalledTimes(3)
    // 第一个是根节点下的，后面按层级挂到前一个标题下
    expect(add.mock.calls[0]![1]).toBe('第一章')
    expect(add.mock.calls[0]![2]).toEqual({ pageNumber: 2 })
    expect(add.mock.calls[1]![1]).toBe('1.1 小节')
    expect(add.mock.calls[1]![0]).not.toBeNull()
    // 同级标题回到根节点
    expect(add.mock.calls[2]![0]).toBeNull()
    expect(add.mock.calls[2]![2]).toEqual({ pageNumber: 4 })
  })
})
