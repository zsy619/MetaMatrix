
// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
vi.mock('../api/knowledge', () => ({ fetchLinkPreview: fetchMock }))

import { isLinkCardRetrying, linkCardPosFromDom, refreshLinkCard, LinkCard } from './linkCard'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'

const extensions = [Document, Paragraph, Text, LinkCard]
const HREF = 'https://bcne3indwwhi.feishu.cn/docx/abc'
const tick = () => new Promise((r) => setTimeout(r, 0))

function card(status: string, title = '飞书文档') {
  return (
    '<div data-type="link-card" data-href="' + HREF + '" data-title="' + title + '"' +
    (status ? ' data-status="' + status + '"' : '') + '></div>'
  )
}

function positions(editor: Editor) {
  const out: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'linkCard') out.push(pos)
  })
  return out
}

describe('链接卡片「重新获取」按钮', () => {
  it('失败卡片渲染重试按钮，且按钮不在链接内', () => {
    const editor = new Editor({ extensions, content: card('failed') })
    const el = editor.view.dom.querySelector('[data-type="link-card"]')!
    const btn = el.querySelector('[data-link-retry]')
    expect(btn).toBeTruthy()
    expect(btn!.textContent).toBe('重新获取')
    expect(btn!.closest('a')).toBeNull()
    expect(el.querySelector('a.rte-link-card-anchor button')).toBeNull()
    editor.destroy()
  })

  it('成功的卡片不渲染按钮', async () => {
    fetchMock.mockResolvedValueOnce({ url: HREF, title: '第三课', image: '' })
    const editor = new Editor({ extensions, content: card('failed') })
    const status = await refreshLinkCard(editor, HREF, positions(editor)[0])
    expect(status).toBe('ok')
    expect(editor.view.dom.querySelector('[data-link-retry]')).toBeNull()
    expect(editor.getHTML()).not.toContain('retrying')
    editor.destroy()
  })

  it('刷新指定卡片：同一链接的两张卡片只改点中的那张', async () => {
    fetchMock.mockResolvedValueOnce({ url: HREF, title: '新标题', image: '' })
    const editor = new Editor({ extensions, content: card('failed') + card('failed') })
    const [first, second] = positions(editor)
    const status = await refreshLinkCard(editor, HREF, second)
    expect(status).toBe('ok')
    expect(editor.state.doc.nodeAt(first)?.attrs.status).toBe('failed')
    expect(editor.state.doc.nodeAt(first)?.attrs.title).toBe('飞书文档')
    expect(editor.state.doc.nodeAt(second)?.attrs.status).toBe('ok')
    expect(editor.state.doc.nodeAt(second)?.attrs.title).toBe('新标题')
    editor.destroy()
  })

  it('获取中：按钮显示「获取中」并禁用，状态不写进文档；失败后保留按钮和兜底标题', async () => {
    let reject!: (e: Error) => void
    fetchMock.mockImplementationOnce(() => new Promise((_, rej) => (reject = rej)))
    const editor = new Editor({ extensions, content: '<p>前文</p>' + card('failed') })
    const pos = positions(editor)[0]
    const pending = refreshLinkCard(editor, HREF, pos)
    await tick()
    let btn = editor.view.dom.querySelector('[data-link-retry]') as HTMLButtonElement
    expect(btn.textContent).toBe('获取中')
    expect(btn.disabled).toBe(true)
    expect(editor.view.dom.querySelector('.rte-link-card--retrying')).toBeTruthy()
    expect(isLinkCardRetrying(editor, pos)).toBe(true)
    const json = JSON.stringify(editor.getJSON())
    expect(json).not.toContain('retrying')
    expect(editor.getHTML()).not.toContain('获取中')

    // 抓取期间前面插入内容，卡片位置后移，重绘后仍显示获取中
    editor.view.dispatch(editor.state.tr.insert(0, editor.schema.text('新增')))
    await tick()
    const moved = positions(editor)[0]
    expect(moved).toBeGreaterThan(pos)
    expect(isLinkCardRetrying(editor, moved)).toBe(true)
    btn = editor.view.dom.querySelector('[data-link-retry]') as HTMLButtonElement
    expect(btn.textContent).toBe('获取中')

    reject(new Error('login redirect'))
    expect(await pending).toBe('failed')
    await tick()
    const node = editor.state.doc.nodeAt(moved)!
    expect(node.attrs.status).toBe('failed')
    expect(node.attrs.title).toBe('飞书文档')
    btn = editor.view.dom.querySelector('[data-link-retry]') as HTMLButtonElement
    expect(btn).toBeTruthy()
    expect(btn.textContent).toBe('重新获取')
    expect(btn.disabled).toBe(false)
    expect(editor.view.dom.querySelector('.rte-link-card--retrying')).toBeNull()
    editor.destroy()
  })

  it('由卡片 DOM 能找到它的文档位置', () => {
    const editor = new Editor({ extensions, content: '<p>x</p>' + card('failed') + card('failed') })
    const els = editor.view.dom.querySelectorAll('[data-type="link-card"]')
    const pos = positions(editor)
    expect(linkCardPosFromDom(editor.view, els[0] as HTMLElement)).toBe(pos[0])
    expect(linkCardPosFromDom(editor.view, els[1] as HTMLElement)).toBe(pos[1])
    const btn = els[1].querySelector('[data-link-retry]') as HTMLElement
    expect(linkCardPosFromDom(editor.view, btn.closest('[data-type="link-card"]') as HTMLElement)).toBe(pos[1])
    editor.destroy()
  })
})

