// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, type AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { DOMParser as PmDOMParser } from '@tiptap/pm/model'
import { BlockIdentity, readBlockId, regenerateIdentitiesInSlice } from './blockIdentity'
import { CrossRef } from './crossRef'

/**
 * 块 id 换新时，指向它的引用必须跟着换（清单 v2 #3）。
 */

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function mount(content: string, extra: AnyExtension[] = []) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [StarterKit.configure({ dropcursor: false }), BlockIdentity, CrossRef, ...extra],
    content,
  })
  return editor
}

function parseSlice(ed: Editor, html: string) {
  const el = document.createElement('div')
  el.innerHTML = html
  return PmDOMParser.fromSchema(ed.schema).parseSlice(el)
}

function collectRefTarget(content: { forEach: (fn: (node: any) => void) => void }): string {
  let refTarget = ''
  content.forEach((node: any) => {
    node.descendants((child: any) => {
      if (child.type.name === 'crossRef') refTarget = String(child.attrs.targetId || '')
      return true
    })
  })
  return refTarget
}

describe('块引用重映射', () => {
  it('切片内块换新 id 后，指向它的交叉引用跟着换', () => {
    const ed = mount('<p data-block-id="b-target">目标</p>')
    const slice = parseSlice(
      ed,
      '<p data-block-id="b-target">目标</p>' +
        '<p><span data-type="cross-ref" data-target="b-target" data-label="引用"></span></p>',
    )
    const next = regenerateIdentitiesInSlice(slice)

    const ids: Array<{ id: string | null; text: string }> = []
    next.content.forEach((node) => {
      ids.push({ id: readBlockId(node), text: node.textContent })
    })

    const target = ids.find((item) => item.text.includes('目标'))
    expect(target?.id).toBeTruthy()
    expect(target?.id).not.toBe('b-target')
    expect(collectRefTarget(next.content)).toBe(target?.id)
  })

  it('指向切片外部块的引用保持原样', () => {
    const ed = mount('<p data-block-id="b-target">目标</p>')
    const slice = parseSlice(
      ed,
      '<p data-block-id="b-other">别的块</p>' +
        '<p><span data-type="cross-ref" data-target="b-target" data-label="引用"></span></p>',
    )
    const next = regenerateIdentitiesInSlice(slice)

    expect(collectRefTarget(next.content)).toBe('b-target')
  })
})
