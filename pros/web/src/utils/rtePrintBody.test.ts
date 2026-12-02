import { describe, expect, it } from 'vitest'
import { composePrintBody, stripCommentAnchors } from './rtePrintBody'

describe('打印正文', () => {
  it('去掉评论锚点但留下文字', () => {
    const html = '<p>前<span class="rte-comment-anchor" data-thread="t1">这句话</span>后</p>'
    expect(stripCommentAnchors(html)).toBe('<p>前这句话后</p>')
  })

  it('只打选区，并可以同时去掉评论', () => {
    const full = '<p><span class="rte-comment-anchor">全文</span></p>'
    const selection = '<p><span class="rte-comment-anchor">选中</span></p>'
    expect(composePrintBody(full, selection, { selectionOnly: true })).toBe(selection)
    expect(composePrintBody(full, '', { selectionOnly: true, hideComments: true })).toBe('<p>全文</p>')
    expect(composePrintBody(full, selection, { selectionOnly: true, hideComments: true })).toBe('<p>选中</p>')
  })
})