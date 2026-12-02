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
})
