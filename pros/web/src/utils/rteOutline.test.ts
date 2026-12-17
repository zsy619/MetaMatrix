// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { BlockIdentity } from '../extensions/blockIdentity'
import {
  activeOutlineIndex,
  outlineHasChildren,
  outlineAncestorIndexes,
  visibleOutlineIndexes,
  findOutlineElement,
  outlineFromHTML,
  outlineFromPmDoc,
  sameOutline,
  selectOutlineHeading,
} from './rteOutline'

const editors: Editor[] = []
afterEach(() => {
  while (editors.length) editors.pop()?.destroy()
})

describe('outlineFromHTML', () => {
  it('抽出 h1–h6 与 data-block-id，跳过空标题', () => {
    const html =
      '<h1 data-block-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">一级</h1>' +
      '<h2 id="sec">二级</h2><h5 data-block-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb">五级</h5>' +
      '<h3>   </h3>'
    const items = outlineFromHTML(html)
    expect(items).toEqual([
      { level: 1, text: '一级', blockId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { level: 2, text: '二级', htmlId: 'sec' },
      { level: 5, text: '五级', blockId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
    ])
  })
})

describe('大纲跳转', () => {
  it('优先按块身份定位，重名标题不会跳错', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    host.innerHTML =
      '<h2 data-block-id="id-a">相同</h2><h2 data-block-id="id-b">相同</h2>'
    const el = findOutlineElement(host, { level: 2, text: '相同', blockId: 'id-b' })
    expect(el).not.toBeNull()
    expect(el?.getAttribute('data-block-id')).toBe('id-b')
  })

  it('在编辑器里把光标移到对应标题', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const editor = new Editor({
      element: host,
      extensions: [StarterKit.configure({ dropcursor: false, undoRedo: false }), BlockIdentity],
      content:
        '<h2 data-block-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">甲</h2><p>段</p><h2 data-block-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb">乙</h2>',
    })
    editors.push(editor)
    const items = outlineFromPmDoc(editor.state.doc)
    const target = items.find((item) => item.text === '乙')
    expect(target?.blockId).toBeTruthy()
    expect(selectOutlineHeading(editor, target!)).toBe(true)
    const $pos = editor.state.doc.resolve(editor.state.selection.from)
    let heading = ''
    for (let d = $pos.depth; d > 0; d -= 1) {
      if ($pos.node(d).type.name === 'heading') heading = $pos.node(d).textContent
    }
    expect(heading).toBe('乙')
  })

  it('块身份失效时按标题文本回退，同名时仍可用 DOM 上的 id', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    host.innerHTML = '<h2 id="sec.2">相同</h2><h2 id="sec.3">相同</h2>'
    const el = findOutlineElement(host, { level: 2, text: '相同', blockId: 'stale', htmlId: 'sec.3' })
    expect(el?.id).toBe('sec.3')

    const editor = new Editor({
      element: host,
      extensions: [StarterKit.configure({ dropcursor: false, undoRedo: false }), BlockIdentity],
      content:
        '<h2 data-block-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">甲</h2><p>段</p><h2 data-block-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb">乙</h2>',
    })
    editors.push(editor)
    expect(selectOutlineHeading(editor, { level: 2, text: '乙', blockId: 'missing-id' })).toBe(true)
    const $pos = editor.state.doc.resolve(editor.state.selection.from)
    let heading = ''
    for (let d = $pos.depth; d > 0; d -= 1) {
      if ($pos.node(d).type.name === 'heading') heading = $pos.node(d).textContent
    }
    expect(heading).toBe('乙')
  })
})

describe('sameOutline', () => {
  it('比较 htmlId，避免只改锚点时目录不刷新', () => {
    expect(sameOutline([{ level: 1, text: 'A', htmlId: 'a' }], [{ level: 1, text: 'A', htmlId: 'a' }])).toBe(true)
    expect(sameOutline([{ level: 1, text: 'A', htmlId: 'a' }], [{ level: 1, text: 'A', htmlId: 'b' }])).toBe(false)
  })
})

describe('activeOutlineIndex', () => {
  it('光标在某个标题之后的块 → 高亮该标题', () => {
    expect(activeOutlineIndex([2, 10, 20], 15)).toBe(1)
  })

  it('光标正好在标题块上 → 高亮该标题', () => {
    expect(activeOutlineIndex([2, 10, 20], 10)).toBe(1)
  })

  it('光标在最后一个标题之后 → 高亮最后一个标题', () => {
    expect(activeOutlineIndex([2, 10, 20], 99)).toBe(2)
  })

  it('光标在第一个标题之前 → 无激活标题', () => {
    expect(activeOutlineIndex([2, 10, 20], 0)).toBe(-1)
    expect(activeOutlineIndex([2, 10, 20], -1)).toBe(-1)
  })

  it('没有标题 → 无激活标题', () => {
    expect(activeOutlineIndex([], 5)).toBe(-1)
  })

  it('按位置比较而不是下标顺序', () => {
    expect(activeOutlineIndex([5, 30], 10)).toBe(0)
    expect(activeOutlineIndex([5, 30], 40)).toBe(1)
  })
})

describe('大纲折叠', () => {
  const headings = [{ level: 1 }, { level: 2 }, { level: 3 }, { level: 2 }, { level: 1 }]
  const keyOf = (index: number) => String(index)

  it('没有折叠时全部可见', () => {
    expect(visibleOutlineIndexes(headings, new Set(), keyOf)).toEqual([0, 1, 2, 3, 4])
  })

  it('折叠一级标题会藏起它下面更深的标题，同级之后的标题仍显示', () => {
    expect(visibleOutlineIndexes(headings, new Set(['0']), keyOf)).toEqual([0, 4])
  })

  it('只折叠二级标题时，更深的三级隐藏，后面的二级仍显示', () => {
    expect(visibleOutlineIndexes(headings, new Set(['1']), keyOf)).toEqual([0, 1, 3, 4])
  })

  it('只有后面还有更深标题时才算有下级', () => {
    expect(outlineHasChildren(headings, 0)).toBe(true)
    expect(outlineHasChildren(headings, 2)).toBe(false)
    expect(outlineHasChildren(headings, 4)).toBe(false)
  })

  it('祖先是前面层级更浅的标题', () => {
    expect(outlineAncestorIndexes(headings, 2)).toEqual([1, 0])
    expect(outlineAncestorIndexes(headings, 4)).toEqual([])
  })
})

