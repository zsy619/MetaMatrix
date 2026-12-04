// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { diffBlockPatches, extractBlocks, mergeDisjointBlockEdits, patchSizeRatio } from './rteBlockPatch'

const parse = (html: string) =>
  new DOMParser().parseFromString(`<div id="root">${html}</div>`, 'text/html')

describe('块级差分', () => {
  it('抽出顶层块的 id 与 outerHTML', () => {
    const blocks = extractBlocks('<p data-block-id="b1">一</p><p data-block-id="b2">二</p>', parse)
    expect(blocks?.map((b) => b.id)).toEqual(['b1', 'b2'])
    expect(blocks?.[0]?.html).toBe('<p data-block-id="b1">一</p>')
  })

  it('顶层出现没有 block id 的元素时返回 null（必须整篇保存）', () => {
    expect(extractBlocks('<p>裸段落</p>', parse)).toBeNull()
    expect(extractBlocks('<p data-block-id="b1">一</p>裸文本', parse)).toBeNull()
  })

  it('内容没变时返回空补丁', () => {
    const html = '<p data-block-id="b1">一</p>'
    expect(diffBlockPatches(html, html, parse)).toEqual([])
  })

  it('只改一个块时只产出这一个块的 replace', () => {
    const oldHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">二</p>'
    const newHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">改过</p>'
    expect(diffBlockPatches(oldHtml, newHtml, parse)).toEqual([
      { op: 'replace', blockId: 'b2', html: '<p data-block-id="b2">改过</p>' },
    ])
  })

  it('删除块产出 delete', () => {
    const oldHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">二</p>'
    const newHtml = '<p data-block-id="b1">一</p>'
    expect(diffBlockPatches(oldHtml, newHtml, parse)).toEqual([{ op: 'delete', blockId: 'b2' }])
  })

  it('新增块产出 insert，锚点是前面还存在的块', () => {
    const oldHtml = '<p data-block-id="b1">一</p>'
    const newHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">新</p>'
    expect(diffBlockPatches(oldHtml, newHtml, parse)).toEqual([
      { op: 'insert', anchorId: 'b1', html: '<p data-block-id="b2">新</p>' },
    ])
  })

  it('连续新增多个块时按文档顺序串链', () => {
    const oldHtml = '<p data-block-id="b1">一</p>'
    const newHtml =
      '<p data-block-id="b1">一</p><p data-block-id="b2">新1</p><p data-block-id="b3">新2</p>'
    expect(diffBlockPatches(oldHtml, newHtml, parse)).toEqual([
      { op: 'insert', anchorId: 'b1', html: '<p data-block-id="b2">新1</p>' },
      { op: 'insert', anchorId: 'b2', html: '<p data-block-id="b3">新2</p>' },
    ])
  })

  it('补丁体积远小于整篇时，相对体积也小', () => {
    const oldHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">二</p>'
    const newHtml = '<p data-block-id="b1">一</p><p data-block-id="b2">改过</p>'
    const patches = diffBlockPatches(oldHtml, newHtml, parse)!
    expect(patchSizeRatio(newHtml, patches)).toBeLessThan(1)
  })
})

describe('不相交的块可以合并', () => {
  it('两个标签各改一块时，两处修改都留下', () => {
    const base = '<p data-block-id="a">甲</p><p data-block-id="b">乙</p>'
    const mine = '<p data-block-id="a">甲改</p><p data-block-id="b">乙</p>'
    const theirs = '<p data-block-id="a">甲</p><p data-block-id="b">乙改</p>'
    expect(mergeDisjointBlockEdits(base, mine, theirs, parse)).toBe(
      '<p data-block-id="a">甲改</p><p data-block-id="b">乙改</p>',
    )
  })

  it('只有一边删掉的块不会被另一边的旧内容加回来', () => {
    const base = '<p data-block-id="a">甲</p><p data-block-id="b">乙</p>'
    const mine = '<p data-block-id="b">乙</p>'
    const theirs = '<p data-block-id="a">甲</p><p data-block-id="b">乙改</p>'
    expect(mergeDisjointBlockEdits(base, mine, theirs, parse)).toBe('<p data-block-id="b">乙改</p>')
  })

  it('同一块两边都改了就放弃自动合并', () => {
    const base = '<p data-block-id="a">甲</p>'
    const mine = '<p data-block-id="a">我的</p>'
    const theirs = '<p data-block-id="a">对方</p>'
    expect(mergeDisjointBlockEdits(base, mine, theirs, parse)).toBeNull()
  })
})
