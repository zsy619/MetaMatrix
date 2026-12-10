// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
vi.mock('../api/knowledge', () => ({ fetchLinkPreview: fetchMock }))

import {
  detectPlatformLinkCard,
  pastedPlatformLinkCard,
  solePastedUrl,
} from './rtePlatformLinkCard'
import { detectVideoEmbed } from './rteVideoEmbed'
import { refreshLinkCard } from '../extensions/linkCard'
import { LinkCard } from '../extensions/linkCard'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'

const SPH = 'https://weixin.qq.com/sph/ANJQP0lIWM'
const MP = 'https://mp.weixin.qq.com/s/IaqUS1KLGKBz4Lwd9N9CNQ'
const FEISHU =
  'https://bcne3indwwhi.feishu.cn/docx/Sg67dwAifoAxCGxWJ8pcVOdznVb?from=from_copylink'
const BILI = 'https://www.bilibili.com/video/BV1xx411c7mD'

describe('大厂内容链接 → 链接卡片识别', () => {
  it('视频号 / 公众号文章 / 飞书文档都识别为链接卡片', () => {
    expect(detectPlatformLinkCard(SPH)?.platform).toBe('wechat-channels')
    expect(detectPlatformLinkCard(MP)?.platform).toBe('wechat-article')
    expect(detectPlatformLinkCard('https://mp.weixin.qq.com/s?__biz=MzkyMzg3NDc0MQ==&mid=1')?.platform).toBe(
      'wechat-article',
    )
    const feishu = detectPlatformLinkCard(FEISHU)
    expect(feishu?.platform).toBe('feishu')
    expect(feishu?.pageUrl).toBe(FEISHU)
    expect(feishu?.fallbackTitle).toBe('飞书文档')
  })

  it('视频号跳转后的 channels.weixin.qq.com 预览页也认', () => {
    expect(
      detectPlatformLinkCard('https://channels.weixin.qq.com/finder-preview/pages/sph?id=ANJQP0lIWM')?.platform,
    ).toBe('wechat-channels')
  })

  it('其它常见大厂文档链接', () => {
    expect(detectPlatformLinkCard('https://xxx.feishu.cn/wiki/Abc123')?.platform).toBe('feishu')
    expect(detectPlatformLinkCard('https://sample.larksuite.com/docx/Abc123')?.platform).toBe('feishu')
    expect(detectPlatformLinkCard('https://alidocs.dingtalk.com/i/nodes/abc')?.platform).toBe('dingtalk')
    expect(detectPlatformLinkCard('https://www.yuque.com/yuque/help/about')?.platform).toBe('yuque')
    expect(detectPlatformLinkCard('https://docs.qq.com/doc/DABCDEFG')?.platform).toBe('tencent-docs')
    expect(detectPlatformLinkCard('https://www.kdocs.cn/l/abc')?.platform).toBe('kdocs')
  })

  it('哔哩哔哩等视频站不识别为卡片，仍走播放器', () => {
    for (const url of [
      BILI,
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://vimeo.com/123456789',
      'https://v.qq.com/x/cover/mzc00200mp8vo9b/y0046x3abcd.html',
      'https://www.iqiyi.com/v_19rr7depxo.html',
      'https://v.youku.com/v_show/id_XNTg4NzQwNzg0.html',
    ]) {
      expect(detectPlatformLinkCard(url)).toBeNull()
      expect(detectVideoEmbed(url)).not.toBeNull()
    }
  })

  it('无关链接与非法协议返回 null', () => {
    expect(detectPlatformLinkCard('https://example.com/a')).toBeNull()
    expect(detectPlatformLinkCard('https://weixin.qq.com/')).toBeNull()
    expect(detectPlatformLinkCard('https://www.feishu.cn/')).toBeNull()
    expect(detectPlatformLinkCard('javascript:alert(1)')).toBeNull()
    expect(detectPlatformLinkCard('两段 文字')).toBeNull()
    expect(detectPlatformLinkCard('')).toBeNull()
  })
})

describe('粘贴单独一个网址', () => {
  it('纯文本裸网址', () => {
    expect(solePastedUrl(`  ${SPH}\n`, '')).toBe(SPH)
  })

  it('浏览器复制链接：HTML 只是一个 <a>，可见文字就是网址', () => {
    const html = `<meta charset='utf-8'><a href="${FEISHU.replace(/&/g, '&amp;')}">${FEISHU.replace(/&/g, '&amp;')}</a>`
    expect(solePastedUrl(FEISHU, html)).toBe(FEISHU)
    expect(pastedPlatformLinkCard(FEISHU, html)?.platform).toBe('feishu')
  })

  it('带别的文字或图片的富文本不算裸网址', () => {
    expect(solePastedUrl(MP, `<p>看这篇 <a href="${MP}">文章</a></p>`)).toBeNull()
    expect(solePastedUrl(MP, `<a href="${MP}"><img src="x.png"></a>`)).toBeNull()
    expect(solePastedUrl('一段文字', '')).toBeNull()
  })

  it('粘贴哔哩哔哩裸网址不会被当成卡片', () => {
    expect(pastedPlatformLinkCard(BILI, '')).toBeNull()
  })
})

describe('链接卡片节点', () => {
  const extensions = [Document, Paragraph, Text, LinkCard]

  function cardOf(editor: Editor) {
    let attrs: Record<string, unknown> | null = null
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'linkCard') attrs = node.attrs
    })
    return attrs as Record<string, unknown> | null
  }

  it('三类链接都能插成卡片，卡片链接指向原站', () => {
    for (const url of [SPH, MP, FEISHU]) {
      const info = detectPlatformLinkCard(url)!
      const editor = new Editor({ extensions, content: '<p></p>' })
      const ok = editor.commands.insertLinkCard({ href: info.pageUrl, mode: 'card', title: info.fallbackTitle })
      expect(ok).toBe(true)
      const html = editor.getHTML()
      expect(html).toContain('data-type="link-card"')
      expect(html).toContain('data-mode="card"')
      expect(html).not.toContain('<iframe')
      expect(html).toContain(`href="${info.pageUrl.replace(/&/g, '&amp;')}"`)
      expect(html).toContain(info.fallbackTitle)
      editor.destroy()
    }
  })

  it('抓不到标题时保留兜底标题，不退化成网址', async () => {
    fetchMock.mockRejectedValueOnce(new Error('login redirect'))
    const editor = new Editor({ extensions, content: '<p></p>' })
    editor.commands.insertLinkCard({ href: FEISHU, mode: 'card', title: '飞书文档' })
    const status = await refreshLinkCard(editor, FEISHU)
    expect(status).toBe('failed')
    expect(cardOf(editor)?.title).toBe('飞书文档')
    editor.destroy()
  })

  it('抓到标题与封面时写进卡片', async () => {
    fetchMock.mockResolvedValueOnce({ url: FEISHU, title: '第三课 进阶思维', image: '/media/cover-1' })
    const editor = new Editor({ extensions, content: '<p></p>' })
    editor.commands.insertLinkCard({ href: FEISHU, mode: 'card', title: '飞书文档' })
    const status = await refreshLinkCard(editor, FEISHU)
    expect(status).toBe('ok')
    expect(cardOf(editor)?.title).toBe('第三课 进阶思维')
    expect(cardOf(editor)?.image).toBe('/media/cover-1')
    expect(editor.getHTML()).toContain('rte-link-card-cover')
    editor.destroy()
  })
})
