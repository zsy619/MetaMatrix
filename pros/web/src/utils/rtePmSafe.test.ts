// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, Extension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Plugin } from '@tiptap/pm/state'
import { installTransactionFallback, nodeAtSafe, resolveSafe } from './rtePmSafe'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
  vi.restoreAllMocks()
})

function mount(content = '<p>甲</p><p>乙</p>') {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false })],
    content,
  })
  return editor
}

describe('rtePmSafe：位置越界不抛异常', () => {
  it('nodeAtSafe 对越界位置返回 null', () => {
    const ed = mount()
    expect(nodeAtSafe(ed.state.doc, 0)).toBeTruthy()
    expect(nodeAtSafe(ed.state.doc, ed.state.doc.content.size + 10)).toBeNull()
    expect(nodeAtSafe(ed.state.doc, -1)).toBeNull()
  })

  it('resolveSafe 对越界位置返回 null', () => {
    const ed = mount()
    expect(resolveSafe(ed.state.doc, 1)).toBeTruthy()
    expect(resolveSafe(ed.state.doc, ed.state.doc.content.size + 10)).toBeNull()
  })
})

describe('rtePmSafe：插件抛错也不能吞掉用户编辑', () => {
  it('appendTransaction 抛异常时，用户的删除仍然落地', () => {
    installTransactionFallback()
    vi.spyOn(console, 'error').mockImplementation(() => {})

    // 模拟坏插件：任何改动都抛异常（历史 bug：blockIdentity 位置越界抛 RangeError）。
    const Bad = Extension.create({
      name: 'badPlugin',
      addProseMirrorPlugins() {
        return [
          new Plugin({
            appendTransaction() {
              throw new Error('boom')
            },
          }),
        ]
      },
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    editor = new Editor({
      element: host,
      extensions: [StarterKit.configure({ dropcursor: false }), Bad],
      content: '<p>甲</p><p>乙</p>',
    })
    const ed = editor
    const tr = ed.state.tr.delete(0, ed.state.doc.content.size)
    expect(() => ed.view.dispatch(tr)).not.toThrow()
    expect(ed.state.doc.textContent).toBe('')
    // 内容真的没了：不是「插件异常后回滚」
    expect(ed.state.doc.childCount).toBe(1)
  })
})
