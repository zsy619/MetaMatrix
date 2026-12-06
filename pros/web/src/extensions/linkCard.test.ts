// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))

vi.mock('../api/knowledge', () => ({
  fetchLinkPreview: fetchMock,
}))

import { readLinkCardPreview, safeLinkCardHref } from './linkCard'
import { LinkCard } from './linkCard'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'

const extensions = [Document, Paragraph, Text, LinkCard]

describe('链接卡片预览', () => {
  it('安全地址过滤掉 javascript: 等协议', () => {
    expect(safeLinkCardHref('javascript:alert(1)')).toBeNull()
    expect(safeLinkCardHref('https://example.com/a')).toBe('https://example.com/a')
  })

  it('预览走服务端接口，返回标题与封面图', async () => {
    fetchMock.mockResolvedValueOnce({
      url: 'https://example.com/a',
      title: '示例标题',
      image: '/media/asset-1.png',
    })
    const preview = await readLinkCardPreview('https://example.com/a')
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/a')
    expect(preview.title).toBe('示例标题')
    expect(preview.image).toBe('/media/asset-1.png')
  })

  it('抓不到标题时视为失败', async () => {
    fetchMock.mockResolvedValueOnce({ url: 'https://example.com/a', title: '', image: '' })
    const preview = await readLinkCardPreview('https://example.com/a')
    expect(preview.title).toBe('')
    expect(preview.image).toBe('')
  })

  it('iframe 模式用 embedSrc 作为播放器地址，并带上全屏权限', () => {
    const editor = new Editor({
      extensions,
      content:
        '<div data-type="link-card" data-href="https://www.bilibili.com/video/BV1xx411c7mD" ' +
        'data-embed-src="https://player.bilibili.com/player.html?bvid=BV1xx411c7mD" ' +
        'data-mode="iframe" data-title="测试视频"></div>',
    })
    const html = editor.getHTML()
    expect(html).toContain('data-embed-src="https://player.bilibili.com/player.html?bvid=BV1xx411c7mD"')
    expect(html).toContain('allowfullscreen')
    expect(html).toContain('fullscreen')
    editor.destroy()
  })

  it('播放器地址不在白名单时拒绝插入 iframe', () => {
    const editor = new Editor({ extensions, content: '<p></p>' })
    const ok = editor.commands.insertLinkCard({
      href: 'https://example.com/a',
      mode: 'iframe',
      embedSrc: 'https://evil.example/phish',
    })
    expect(ok).toBe(false)
    expect(editor.getHTML()).not.toContain('evil.example')
    editor.destroy()
  })

  it('白名单内的播放器地址可以插入', () => {
    const editor = new Editor({ extensions, content: '<p></p>' })
    const ok = editor.commands.insertLinkCard({
      href: 'https://www.bilibili.com/video/BV1xx411c7mD',
      mode: 'iframe',
      embedSrc: 'https://player.bilibili.com/player.html?bvid=BV1xx411c7mD',
    })
    expect(ok).toBe(true)
    expect(editor.getHTML()).toContain('player.bilibili.com')
    editor.destroy()
  })
})
