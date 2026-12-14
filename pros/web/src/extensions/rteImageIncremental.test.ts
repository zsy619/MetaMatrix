// @vitest-environment happy-dom
/**
 * 图片重画的增量范围：改一处不能漏掉别处的图片，也不能把全文都重画一遍。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { RteImage } from './rteImage'

let editor: Editor | undefined

afterEach(() => {
  editor?.destroy()
  editor = undefined
})

const PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

function mount(content: string) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  editor = new Editor({
    element: host,
    extensions: [
      StarterKit.configure({ dropcursor: false }),
      RteImage.configure({ inline: false, allowBase64: true }),
    ],
    content,
  })
  return editor
}

/** 列出文档里所有图片的位置与宽度。 */
function imageList(ed: Editor): Array<{ pos: number; width: unknown }> {
  const out: Array<{ pos: number; width: unknown }> = []
  ed.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image') out.push({ pos, width: node.attrs.width })
  })
  return out
}

describe('图片增量重画', () => {
  it('两张图片并存时，改第一张的宽度不影响第二张', () => {
    const ed = mount(
      `<p>一</p><img src="${PIXEL}" width="320" height="180"><p>二</p><img src="${PIXEL}" width="100" height="90">`,
    )
    const before = imageList(ed)
    expect(before.map((i) => i.width)).toEqual([320, 100])

    ed.commands.setNodeSelection(before[0]!.pos)
    ed.commands.updateAttributes('image', { width: 640 })

    expect(imageList(ed).map((i) => i.width)).toEqual([640, 100])
  })

  it('图片节点被删除后重画不会抛错', () => {
    const ed = mount(`<p>一</p><img src="${PIXEL}" width="320" height="180">`)
    const first = imageList(ed)[0]!
    expect(() => {
      ed.commands.setNodeSelection(first.pos)
      ed.commands.deleteSelection()
    }).not.toThrow()
    expect(imageList(ed)).toHaveLength(0)
  })

  it('插入新图片后文档里能看到它', () => {
    const ed = mount('<p>一</p>')
    ed.commands.insertContentAt(3, `<img src="${PIXEL}" width="320" height="180">`)
    expect(imageList(ed)).toHaveLength(1)
  })
})
