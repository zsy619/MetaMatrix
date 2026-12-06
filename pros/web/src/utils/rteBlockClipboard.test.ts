import { describe, expect, it, vi } from 'vitest'
import {
  BLOCK_CLIPBOARD_MIME,
  buildBlockPayload,
  extractBlockPayload,
  parseBlockPayload,
  payloadToFallbackHtml,
  payloadToPlainText,
  serializeBlockPayload,
  stripHtml,
  writeBlockClipboard,
  collectBlocksFromSelection,
} from './rteBlockClipboard'

describe('rteBlockClipboard', () => {
  it('构造载荷；空块返回 null', () => {
    expect(buildBlockPayload([])).toBeNull()
    expect(buildBlockPayload([{ sourceId: '', html: '', text: '' }])).toBeNull()
    const payload = buildBlockPayload([{ sourceId: 'b1', html: '<p>hi</p>', text: 'hi' }], 'doc-1')
    expect(payload?.blocks).toHaveLength(1)
    expect(payload?.source).toBe('doc-1')
  })

  it('序列化后可原样解析', () => {
    const payload = buildBlockPayload([{ sourceId: 'b1', html: '<p>hi</p>', text: 'hi' }])!
    const parsed = parseBlockPayload(serializeBlockPayload(payload))
    expect(parsed?.blocks[0].html).toBe('<p>hi</p>')
  })

  it('非法内容一律返回 null', () => {
    expect(parseBlockPayload(null)).toBeNull()
    expect(parseBlockPayload('')).toBeNull()
    expect(parseBlockPayload('{bad json')).toBeNull()
    expect(parseBlockPayload('{"version":99,"blocks":[]}')).toBeNull()
    expect(parseBlockPayload('{"version":1,"blocks":[]}')).toBeNull()
  })

  it('版本不匹配时拒绝（防止旧结构误读）', () => {
    expect(parseBlockPayload('{"version":0,"blocks":[{"html":"<p>x</p>"}]}')).toBeNull()
  })

  it('降级为纯文本与 HTML', () => {
    const payload = buildBlockPayload([
      { sourceId: '', html: '<p>第一段</p>', text: '第一段' },
      { sourceId: '', html: '<p>第二段</p>', text: '第二段' },
    ])!
    expect(payloadToPlainText(payload)).toBe('第一段\n第二段')
    expect(payloadToFallbackHtml(payload)).toBe('<p>第一段</p><p>第二段</p>')
  })

  it('降级 HTML 会转义尖括号', () => {
    const payload = buildBlockPayload([{ sourceId: '', html: '', text: '<script>' }])!
    expect(payloadToFallbackHtml(payload)).toContain('&lt;script&gt;')
  })

  it('stripHtml 去掉标签并还原实体', () => {
    expect(stripHtml('<p>a&nbsp;b</p>')).toBe('a b')
    expect(stripHtml('<p>&amp;&lt;&gt;</p>')).toBe('&<>')
  })

  it('从 getData 取载荷', () => {
    const payload = buildBlockPayload([{ sourceId: '', html: '<p>x</p>', text: 'x' }])!
    const raw = serializeBlockPayload(payload)
    const found = extractBlockPayload({
      getData: (type) => (type === BLOCK_CLIPBOARD_MIME ? raw : ''),
    })
    expect(found?.blocks[0].text).toBe('x')
  })

  it('从 items 形状取载荷', () => {
    const payload = buildBlockPayload([{ sourceId: '', html: '<p>x</p>', text: 'x' }])!
    const raw = serializeBlockPayload(payload)
    const item = {
      type: BLOCK_CLIPBOARD_MIME,
      getAsString: (cb: (s: string) => void) => cb(raw),
    }
    const found = extractBlockPayload({ items: [item] })
    expect(found?.blocks[0].text).toBe('x')
  })

  it('没有自定义 MIME 时返回 null（走普通粘贴）', () => {
    expect(extractBlockPayload(null)).toBeNull()
    expect(extractBlockPayload({ getData: () => 'plain text' })).toBeNull()
  })

  it('写剪贴板：环境不支持时返回 false', async () => {
    const payload = buildBlockPayload([{ sourceId: '', html: 'x', text: 'x' }])!
    expect(await writeBlockClipboard(payload, {})).toBe(false)
  })

  it('写剪贴板：成功时写入三种 MIME', async () => {
    const payload = buildBlockPayload([{ sourceId: '', html: '<p>x</p>', text: 'x' }])!
    const write = vi.fn().mockResolvedValue(undefined)
    class FakeClipboardItem {
      items: Record<string, unknown>
      constructor(items: Record<string, unknown>) {
        this.items = items
      }
    }
    const ok = await writeBlockClipboard(payload, {
      write,
      ClipboardItem: FakeClipboardItem as never,
    })
    expect(ok).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
    const item = write.mock.calls[0][0][0] as FakeClipboardItem
    expect(String(item.items[BLOCK_CLIPBOARD_MIME])).toContain('"version":1')
    expect(item.items['text/plain']).toBe('x')
  })

  it('写剪贴板失败时返回 false，不抛错', async () => {
    const payload = buildBlockPayload([{ sourceId: '', html: '<p>x</p>', text: 'x' }])!
    class FakeClipboardItem {
      constructor(items: Record<string, unknown>) {
        void items
      }
    }
    const ok = await writeBlockClipboard(payload, {
      write: vi.fn().mockRejectedValue(new Error('denied')),
      ClipboardItem: FakeClipboardItem as never,
    })
    expect(ok).toBe(false)
  })

  it('从选区收集顶层块：只取完整落在选区内的块', () => {
    const makeDoc = (count: number) => ({
      childCount: count,
      child: (index: number) => ({
        toString: () => (index === 1 ? 'plain text' : `<p>node-${index}</p>`),
        textContent: `node-${index}`,
        attrs: { dataBlockId: `b${index}` },
      }),
      resolve: (index: number) => ({ before: () => index * 20, depth: 0, node: { type: { name: 'p' } } }),
    })
    const editor = (from: number, to: number) => ({
      state: {
        selection: { from, to, anchor: from, head: to },
        doc: makeDoc(3),
      },
    })
    // 全选：三个块都完整落在选区内
    const all = collectBlocksFromSelection(editor(0, 200))
    expect(all).toHaveLength(3)
    expect(all[0].sourceId).toBe('b0')
    expect(all[0].text).toBe('node-0')
    // 半个块不算：第一个块到 13 才结束，选到 5 时它不完整
    expect(collectBlocksFromSelection(editor(0, 5))).toHaveLength(0)
    // 刚好覆盖第一个块
    expect(collectBlocksFromSelection(editor(0, 13))).toHaveLength(1)
    // 空选区没有块
    expect(collectBlocksFromSelection(editor(10, 10))).toEqual([])
  })

  it('序列化块 HTML：非 HTML 文本包一层段落', () => {
    const editor = {
      state: {
        selection: { from: 0, to: 200, anchor: 0, head: 200 },
        doc: {
          childCount: 1,
          child: () => ({
            toString: () => 'plain text',
            textContent: 'plain text',
            attrs: {},
          }),
          resolve: () => ({ before: () => 0, depth: 0, node: { type: { name: 'p' } } }),
        },
      },
    }
    const blocks = collectBlocksFromSelection(editor)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].html).toBe('<p>plain text</p>')
  })
})
